const Watch=(()=>{
  const pref="extensions.leafread.watch.v1";
  const migratedPref="extensions.leafread.watch.v2.migrated";
  const listeners=new Set();
  let active=null,timer=null,owner=null;
  let mem=null,lastRaw=null,filePath="",backupPath="",ioRef=null,writeChain=Promise.resolve(),storageError="";
  const keyIndex=new Map();

  function stripHTML(raw){
    const s=String(raw||"");
    if(!s)return "";
    if(!/[<&]/.test(s))return s.replace(/\s+/g," ").trim();
    return s
      .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi," ")
      .replace(/<[^>]+>/g,"")
      .replace(/&nbsp;/gi," ")
      .replace(/&amp;/gi,"&")
      .replace(/&lt;/gi,"<")
      .replace(/&gt;/gi,">")
      .replace(/&quot;/gi,'"')
      .replace(/&(apos|#39);/gi,"'")
      .replace(/&#x([0-9a-f]+);/gi,(_,h)=>{const n=parseInt(h,16);return Number.isFinite(n)?String.fromCodePoint(n):"";})
      .replace(/&#(\d+);/g,(_,d)=>{const n=Number(d);return Number.isFinite(n)?String.fromCodePoint(n):"";})
      .replace(/\s+/g," ").trim();
  }
  function canonURL(raw){
    const s=String(raw||"").trim();
    if(!/^https?:\/\//i.test(s))return "";
    try{
      const u=new URL(s);
      u.hash="";
      for(const k of [...u.searchParams.keys()]){
        if(/^(utm_|fbclid$|gclid$|mc_|source$|ref$|rss$)/i.test(k))u.searchParams.delete(k);
      }
      u.searchParams.sort();
      const path=u.pathname.replace(/\/+$/,"")||"/";
      return u.hostname.toLowerCase()+path+(u.search||"");
    }catch{return "";}
  }
  function extractDOI(raw){
    const s=String(raw||"").trim().replace(/[?#].*$/,"");
    if(!s)return "";
    const direct=Discover.doi(s.replace(/[.,;:)\]]+$/,""));
    if(Discover.valid(direct))return direct;
    const m=s.match(/\b(10\.\d{4,9}\/[^\s?#&"'<>]+)/i);
    if(!m)return "";
    const clean=Discover.doi(m[1].replace(/[.,;:)\]]+$/,""));
    return Discover.valid(clean)?clean:"";
  }
  function normTitle(s){
    return stripHTML(s).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
  }
  function itemKey(p){
    if(!p)return "";
    const d=extractDOI(p.doi);
    if(d)return "doi:"+d;
    const ld=extractDOI(p.recordURL||p.url)||extractDOI(p.guid);
    if(ld)return "doi:"+ld;
    const cu=canonURL(p.recordURL||p.url);
    if(cu)return "url:"+cu;
    const g=String(p.guid||"").trim();
    if(g){
      const gu=canonURL(g);
      if(gu)return "url:"+gu;
      if(g.length>=6)return "guid:"+g.toLowerCase();
    }
    if(/^W\d+$/.test(p.id||""))return "oa:"+p.id;
    if(p.id&&!/^feed-\d+-/.test(p.id))return "id:"+String(p.id);
    const t=normTitle(p.title);
    return t?"title:"+t+"|"+(p.year||""):String(p.id||"");
  }
  function parseUTC(raw){
    const s=String(raw||"").trim();
    if(!s)return NaN;
    if(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s))return Date.parse(s.replace(" ","T")+"Z");
    if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(s))return Date.parse(s+"Z");
    return Date.parse(s);
  }
  function localDay(ts){
    const d=new Date(ts);
    if(!Number.isFinite(d.getTime()))return "";
    return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
  }
  function localMidnight(ts=Date.now()){
    const d=new Date(ts);
    d.setHours(0,0,0,0);
    return d.getTime();
  }
  function rebuildIndex(items){
    keyIndex.clear();
    for(const it of items||[]){
      const k=itemKey(it);
      if(k&&!keyIndex.has(k))keyIndex.set(k,it);
      const id=Discover.identity(it);
      if(id&&!keyIndex.has("raw:"+id))keyIndex.set("raw:"+id,it);
    }
  }
  function readPrefs(){
    const raw=Services.prefs.getStringPref(pref,'{"rules":[],"items":[]}');
    const data=JSON.parse(raw);
    if(data.chunks){
      data.items=[];
      for(let i=0;i<data.chunks;i++){
        const rows=JSON.parse(Services.prefs.getStringPref(pref+"."+data.slot+"."+i,"null"));
        if(!Array.isArray(rows))throw Error("收件箱分片损坏，已停止更新");
        data.items.push(...rows);
      }
      delete data.chunks;delete data.slot;
    }
    if(!Array.isArray(data.rules)||!Array.isArray(data.items))throw Error("追踪数据格式异常");
    return {data,raw};
  }
  function savePrefs(data){
    const io=Services.prefs,old=JSON.parse(io.getStringPref(pref,"{}"));
    const slot=old.slot==="a"?"b":"a",chunks=[];
    let rows=[],length=0;
    for(const row of data.items){
      const n=JSON.stringify(row).length+1;
      if(length+n>180000){chunks.push(rows);rows=[];length=0;}
      rows.push(row);length+=n;
    }
    if(rows.length)chunks.push(rows);
    const split=chunks.length>1;
    const index=JSON.stringify(split?{rules:data.rules,slot,chunks:chunks.length}:data);
    if(index.length>240000||chunks.length>80)throw Error("追踪空间不足，请精简规则或清理收件箱");
    if(split)chunks.forEach((part,i)=>io.setStringPref(pref+"."+slot+"."+i,JSON.stringify(part)));
    io.setStringPref(pref,index);
    for(let i=0;i<(old.chunks||0);i++)try{io.clearUserPref(pref+"."+old.slot+"."+i);}catch{}
    lastRaw=io.getStringPref(pref,"");
  }
  async function init(win){
    if(!win?.IOUtils?.writeUTF8||!win?.PathUtils||!Zotero.DataDirectory?.dir)return;
    const io=win.IOUtils,dir=Zotero.DataDirectory.dir;
    const v2=win.PathUtils.join(dir,"scholarrill-watch-v2.json");
    const bak=win.PathUtils.join(dir,"scholarrill-watch-v1.backup.json");
    try{
      if(await io.exists(v2)){
        const parsed=JSON.parse(await io.readUTF8(v2));
        if(!Array.isArray(parsed?.rules)||!Array.isArray(parsed?.items))throw Error("收件箱存储文件格式异常，已保留原文件");
        mem={rules:parsed.rules,items:parsed.items};
        rebuildIndex(mem.items);
        ioRef=io;filePath=v2;backupPath=bak;storageError="";
        for(const fn of listeners)try{fn();}catch{}
        return;
      }
      const {data}=readPrefs();
      if(data.rules.length||data.items.length){
        const payload=JSON.stringify({rules:data.rules,items:data.items});
        await io.writeUTF8(bak,payload,{tmpPath:bak+".tmp"});
        await io.writeUTF8(v2,payload,{tmpPath:v2+".tmp"});
        const check=JSON.parse(await io.readUTF8(v2));
        if(!Array.isArray(check?.rules)||!Array.isArray(check?.items)||check.rules.length!==data.rules.length||check.items.length!==data.items.length){
          throw Error("收件箱迁移条数校验失败，已保留原偏好数据");
        }
        try{Services.prefs.setStringPref(migratedPref,String(Date.now()));}catch{}
      }
      mem={rules:data.rules,items:data.items};
      rebuildIndex(mem.items);
      ioRef=io;filePath=v2;backupPath=bak;storageError="";
    }catch(e){
      storageError=e?.message||"收件箱文件读取或迁移失败，已保留旧数据";
      try{if(!mem){const {data}=readPrefs();mem=data;rebuildIndex(mem.items);}}catch{}
    }
  }
  function flushFile(snapshot){
    if(!ioRef||!filePath)return;
    const payload=JSON.stringify(snapshot);
    writeChain=writeChain.then(async()=>{
      await ioRef.writeUTF8(filePath,payload,{tmpPath:filePath+".tmp"});
      if(storageError){storageError="";for(const fn of listeners)try{fn();}catch{};}
    }).catch(e=>{
      storageError="收件箱写入失败，已保留旧文件："+(e?.message||String(e));
      for(const fn of listeners)try{fn();}catch{}
    });
  }
  function read(){
    if(ioRef&&mem)return {rules:mem.rules,items:mem.items};
    const currentRaw=Services.prefs.getStringPref(pref,'{"rules":[],"items":[]}');
    if(!mem||currentRaw!==lastRaw){
      const {data,raw}=readPrefs();
      mem=data;lastRaw=raw;rebuildIndex(mem.items);
    }
    return {rules:mem.rules,items:mem.items};
  }
  function save(data){
    if(!data||!Array.isArray(data.rules)||!Array.isArray(data.items))throw Error("追踪数据格式异常");
    const snapshot={rules:data.rules,items:data.items};
    if(ioRef&&filePath){
      mem=snapshot;rebuildIndex(mem.items);
      flushFile(snapshot);
      try{
        // Mirror compact rules metadata to prefs when small so rule config survives even if file is moved, without failing on large item sets.
        if(JSON.stringify(snapshot).length<=180000)savePrefs(snapshot);
      }catch{}
      return;
    }
    savePrefs(snapshot);
    mem=snapshot;rebuildIndex(mem.items);
  }
  function next(r){
    if(r.error)return (r.attempt||0)+3600000;
    const anchor=r.scheduledAt||r.last;
    if(!anchor)return 0;
    const days=Number(r.days)||1;
    const time=new Date(anchor);
    const [hour,min]=r.clock&&/^([01]\d|2[0-3]):[0-5]\d$/.test(r.clock)?r.clock.split(":").map(Number):[null,null];
    if(days===7&&Number.isInteger(r.weekday)&&r.weekday>=0&&r.weekday<=6){
      if(hour!=null)time.setHours(hour,min,0,0);
      let diff=(r.weekday-time.getDay()+7)%7;
      if(diff===0&&time.getTime()<=anchor)diff=7;
      time.setDate(time.getDate()+diff);
      return time.getTime();
    }
    if(days===1&&hour!=null){
      const sameDay=new Date(anchor);
      sameDay.setHours(hour,min,0,0);
      if(anchor<sameDay.getTime())return sameDay.getTime();
    }
    time.setDate(time.getDate()+days);
    if(hour!=null)time.setHours(hour,min,0,0);
    return time.getTime();
  }
  function parseFilter(filter){
    const raw=String(filter||"").trim();
    if(!raw)return [];
    return raw.split(/[;；]/).map(g=>({terms:g.split(/[,，]/).map(v=>v.trim()).filter(Boolean)})).filter(g=>g.terms.length);
  }
  function make(kind,text,days,queries=[],groups=[],exclude=[]){
    const value=String(text||"").trim();
    if(!value||value.length>220)throw Error("请输入 1–220 字的主题或期刊 ISSN");
    if(kind==="journal"&&!/^\d{4}-?\d{3}[\dX]$/i.test(value))throw Error("请输入期刊 ISSN，例如 0024-9297");
    if(kind==="topic"&&!queries.length&&/[\u4e00-\u9fff]/.test(value))throw Error("请先在速搜生成 AI 计划，或直接填写英文关键词");
    if(kind==="topic"&&!groups.length)groups=(value.toLowerCase().match(/[a-z0-9]+/g)||[]).filter(t=>!["of","and","in","the","for","on","with"].includes(t)).map(t=>({terms:[t]}));
    return {kind,value,days:+days,queries:queries.length?queries:[value],groups,exclude,enabled:true,last:0,id:Date.now()+"-"+Math.random().toString(36).slice(2,9)};
  }
  function duplicateRule(rules,rule,ignoreID=""){
    return rules.some(r=>r.id!==ignoreID&&r.kind===rule.kind&&r.value.toLowerCase()===rule.value.toLowerCase()&&(rule.kind!=="feed"||String(r.feed)===String(rule.feed)));
  }
  function add(rule){
    const data=read();
    if(duplicateRule(data.rules,rule))throw Error("该规则已存在（同一来源与规则名不能重复）");
    if(data.rules.length>=20)throw Error("最多保存 20 条规则");
    data.rules.push(rule);save(data);
    return rule;
  }
  function update(id,patch){
    const data=read();
    const idx=data.rules.findIndex(r=>r.id===id);
    if(idx<0)throw Error("未找到要修改的规则");
    const old=data.rules[idx];
    const merged={...old,...patch,id:old.id,kind:patch.kind||old.kind};
    if(!String(merged.value||"").trim()||String(merged.value).trim().length>220)throw Error("请输入 1–220 字的规则名称或 ISSN");
    merged.value=String(merged.value).trim();
    if(merged.kind==="journal"&&!/^\d{4}-?\d{3}[\dX]$/i.test(merged.value))throw Error("请输入期刊 ISSN，例如 0024-9297");
    if(duplicateRule(data.rules,merged,old.id))throw Error("修改后的规则与现有规则重复");
    if(patch.days!==undefined||patch.clock!==undefined||patch.weekday!==undefined)merged.scheduledAt=old.last||0;
    merged.error="";
    data.rules[idx]=merged;
    if(old.value!==merged.value){
      for(const it of data.items){
        if(Array.isArray(it.ruleIds)&&it.ruleIds.includes(old.id)){
          if(it.ruleLabels)it.ruleLabels[old.id]=merged.value;
          if(Array.isArray(it.tags)){
            const ti=it.tags.indexOf(old.value);
            if(ti>=0)it.tags[ti]=merged.value;
            else if(!it.tags.includes(merged.value))it.tags.push(merged.value);
          }
        }
      }
    }
    save(data);
    return merged;
  }
  function compact(p){
    return {...p,title:stripHTML(p.title).slice(0,450),abstract:stripHTML(p.abstract||"").slice(0,1800),noAbstract:!stripHTML(p.abstract||""),
      authors:(p.authors||[]).slice(0,4).map(a=>String(a||"").slice(0,65)),refs:[],related:[],journal:stripHTML(p.journal||"").slice(0,160)};
  }
  function ruleLabel(rule,data){
    if(!rule)return "";
    return rule.value;
  }
  function itemRules(item,data){
    const out=[],seen=new Set();
    const rulesById=new Map((data?.rules||[]).map(r=>[r.id,r]));
    for(const rid of item.ruleIds||[]){
      const r=rulesById.get(rid);
      const label=r?r.value:(item.ruleLabels?.[rid]||"");
      if(!label||seen.has(rid))continue;
      seen.add(rid);
      out.push({id:rid,label,kind:r?.kind||(item.ruleKinds?.[rid]||"topic"),hits:item.ruleHits?.[rid]||[]});
    }
    for(const t of item.tags||[]){
      const r=(data?.rules||[]).find(x=>x.value===t);
      if(r&&seen.has(r.id))continue;
      if([...out].some(x=>x.label===t))continue;
      out.push({id:r?.id||t,label:t,kind:r?.kind||"topic",hits:[]});
    }
    return out;
  }
  function put(data,p,rule){
    const cleanTitle=stripHTML(p.title);
    if(!cleanTitle||p.retracted)return false;
    p={...p,title:cleanTitle};
    const k=itemKey(p),rawId=Discover.identity(p);
    if(!k&&!rawId)return false;
    let old=keyIndex.get(k)||(rawId?keyIndex.get("raw:"+rawId):null);
    if(!old)old=data.items.find(x=>itemKey(x)===k||(rawId&&Discover.identity(x)===rawId)||(p.id&&x.id===p.id));
    if(old){
      if(!old.doi&&p.doi)old.doi=p.doi;
      if(!old.abstract&&p.abstract){old.abstract=stripHTML(p.abstract).slice(0,1800);old.noAbstract=!old.abstract;}
      if(!old.recordURL&&p.recordURL)old.recordURL=p.recordURL;
      if(!old.pubDate&&p.pubDate)old.pubDate=p.pubDate;
      if(p.feedName){
        const names=new Set([...(old.feedNames||(old.feedName?[old.feedName]:[])),...(p.feedNames||[p.feedName])].filter(Boolean));
        old.feedNames=[...names];
        old.feedName=old.feedNames.join(" + ");
      }
      if(p.sources?.length)old.sources=[...new Set([...(old.sources||[]),...p.sources])];
      if(p.feedRefs?.length){
        const refs=old.feedRefs||[];
        for(const ref of p.feedRefs)if(!refs.some(x=>x.feedId===ref.feedId&&x.key===ref.key))refs.push(ref);
        old.feedRefs=refs;
      }
      if(p.matches?.length)old.matches=[...new Set([...(old.matches||[]),...p.matches])];
      old.ruleIds=[...new Set([...(old.ruleIds||[]),rule.id])];
      old.ruleLabels={...(old.ruleLabels||{}),[rule.id]:rule.value};
      old.ruleKinds={...(old.ruleKinds||{}),[rule.id]:rule.kind};
      if(p.matches?.length)old.ruleHits={...(old.ruleHits||{}),[rule.id]:[...new Set([...(old.ruleHits?.[rule.id]||[]),...p.matches])]};
      if(!old.tags)old.tags=[];
      if(!old.tags.includes(rule.value))old.tags.push(rule.value);
      if(k)keyIndex.set(k,old);
      return false;
    }
    const entry={
      ...compact(p),
      tags:[rule.value],
      ruleIds:[rule.id],
      ruleLabels:{[rule.id]:rule.value},
      ruleKinds:{[rule.id]:rule.kind},
      ...(p.matches?.length?{ruleHits:{[rule.id]:[...p.matches]}}:{}) ,
      ...(p.feedName?{feedNames:p.feedNames||[p.feedName],feedName:(p.feedNames||[p.feedName]).join(" + ")}:{}),
      ...(p.feedRefs?.length?{feedRefs:p.feedRefs}:{}),
      status:"new",
      seenAt:Date.now()
    };
    data.items.unshift(entry);
    if(k)keyIndex.set(k,entry);
    if(rawId)keyIndex.set("raw:"+rawId,entry);
    return true;
  }
  function feeds(){
    return (Zotero.Feeds?.getAll?.()||[]).map(f=>({id:String(f.id),name:stripHTML(f.name)||"未命名订阅",url:f.url||""}));
  }
  function matchTerms(p,groups=[],optional=[]){
    const req=[],opt=[];
    for(const g of groups){
      const hit=(g.terms||[]).find(t=>Smart.satisfies(p,[{terms:[t]}]));
      if(hit)req.push(hit);
    }
    for(const t of optional){
      if(Smart.satisfies(p,[{terms:[t]}]))opt.push(t);
    }
    return {req,opt};
  }
  function normalizeFeedItem(it,feed){
    const field=k=>{try{return String(it.getField?.(k)||"");}catch{return "";}};
    const rawTitle=stripHTML(field("title"));
    const rawAbstract=stripHTML(field("abstractNote"));
    const pubRaw=stripHTML(field("date"));
    const added=parseUTC(it.dateAdded);
    const creators=(it.getCreators?.()||[]).filter(a=>!a.creatorTypeID||a.creatorTypeID===1).map(a=>({name:[a.firstName,a.lastName,a.name].filter(Boolean).join(" ").trim()})).filter(a=>a.name);
    const link=field("url").trim();
    const guid=String(it.guid||"").trim();
    const p=Discover.normalize({
      paperId:"feed-"+feed.id+"-"+(it.key||it.id),
      title:rawTitle,
      abstract:rawAbstract,
      venue:stripHTML(field("publicationTitle"))||feed.name,
      year:pubRaw.match(/\b(?:19|20)\d{2}\b/)?.[0],
      doi:extractDOI(field("DOI"))||extractDOI(link)||extractDOI(guid)||extractDOI(field("extra")),
      authors:creators
    },"Zotero Feed");
    p.guid=guid;
    if(/^https?:\/\//i.test(link))p.recordURL=link;
    else if(/^https?:\/\//i.test(guid))p.recordURL=guid;
    p.pubDate=pubRaw||(p.year?String(p.year):"");
    if(Number.isFinite(added)){
      p.arrivedAt=added;
      p.arrivedDay=localDay(added);
      p.date=p.arrivedDay;
    }else{
      p.arrivedAt=Date.now();
      p.arrivedDay=localDay(p.arrivedAt);
      p.date=p.arrivedDay;
    }
    p.noAbstract=!p.abstract;
    p.feedName=feed.name;
    p.feedNames=[feed.name];
    p.feedRefs=[{feedId:String(feed.id),feedName:feed.name,itemID:it.id,key:it.key||""}];
    p.feedUnread=!it.isRead;
    return p;
  }
  function mergeCandidates(pool){
    const map=new Map();
    for(const p of pool){
      if(!p?.title)continue;
      const k=itemKey(p)||Discover.identity(p);
      if(!k)continue;
      if(!map.has(k)){map.set(k,{...p,sources:[...(p.sources||[p.source].filter(Boolean))],feedNames:[...(p.feedNames||(p.feedName?[p.feedName]:[]))],feedRefs:[...(p.feedRefs||[])],matches:[...(p.matches||[])],optionalHits:[...(p.optionalHits||[])]});continue;}
      const a=map.get(k);
      if(!a.doi&&p.doi)a.doi=p.doi;
      if(!a.abstract&&p.abstract){a.abstract=p.abstract;a.noAbstract=false;a.abstractSource=p.abstractSource||p.source;}
      for(const f of ["oaURL","recordURL","pubDate","year","journal","language"])if(!a[f]&&p[f])a[f]=p[f];
      if(!a.authors?.length&&p.authors?.length)a.authors=p.authors;
      if(p.arrivedAt&&(!a.arrivedAt||p.arrivedAt>a.arrivedAt)){a.arrivedAt=p.arrivedAt;a.arrivedDay=p.arrivedDay;a.date=p.date||a.date;}
      a.sources=[...new Set([...(a.sources||[]),...(p.sources||[p.source].filter(Boolean))])];
      a.feedNames=[...new Set([...(a.feedNames||[]),...(p.feedNames||(p.feedName?[p.feedName]:[]))])];
      if(a.feedNames.length)a.feedName=a.feedNames.join(" + ");
      for(const ref of p.feedRefs||[])if(!a.feedRefs.some(x=>x.feedId===ref.feedId&&x.key===ref.key))a.feedRefs.push(ref);
      a.matches=[...new Set([...(a.matches||[]),...(p.matches||[])])];
      a.optionalHits=[...new Set([...(a.optionalHits||[]),...(p.optionalHits||[])])];
      if(p.feedUnread!==undefined)a.feedUnread=!!(a.feedUnread||p.feedUnread);
      a.citations=Math.max(a.citations||0,p.citations||0);
      a.retracted||=!!p.retracted;
    }
    return [...map.values()];
  }
  async function fromFeeds(rule,signal){
    const allFeeds=feeds();
    const selected=allFeeds.filter(f=>rule.feed==="*"||rule.feed===f.id);
    if(!selected.length&&!rule.fallbackISSN)throw Error(rule.feed&&rule.feed!=="*"?"关联的 Zotero 订阅已移除，请编辑规则重新选择来源":"未找到 Zotero 订阅，请先添加期刊 RSS 订阅");
    if(rule.feed&&rule.feed!=="*"&&selected[0]&&selected[0].name!==rule.name)rule.name=selected[0].name;
    else if(rule.feed==="*")rule.name="全部订阅（"+allFeeds.length+"）";
    const now=Date.now();
    const since=rule.last?rule.last-86400000:localMidnight(now-(Math.max(1,Number(rule.days)||1)-1)*86400000);
    const pool=[];
    const optTerms=Array.isArray(rule.optional)?rule.optional:[];
    for(const f of selected){
      if(signal.aborted)throw Error("已取消");
      const items=(await Zotero.FeedItems.getAll(Number(f.id),true,false))||[];
      for(const it of items){
        if(!it||it.deleted||!it.isRegularItem?.()||(rule.onlyUnread&&it.isRead))continue;
        const added=parseUTC(it.dateAdded);
        if(!Number.isFinite(added)||added<since)continue;
        const p=normalizeFeedItem(it,f);
        if(!p.title||!Smart.satisfies(p,rule.groups,rule.exclude))continue;
        const {req,opt}=matchTerms(p,rule.groups,optTerms);
        p.matches=[...new Set([...req,...opt])];
        p.optionalHits=opt;
        pool.push(p);
      }
    }
    // Fallback to OpenAlex ONLY for explicitly configured missing ISSNs not already covered by native Feeds
    if(rule.fallbackISSN){
      const issns=String(rule.fallbackISSN).split(/[,，;；\s]+/).map(s=>s.trim()).filter(s=>/^\d{4}-?\d{3}[\dX]$/i.test(s));
      const feedNamesLower=new Set(selected.map(f=>f.name.toLowerCase()));
      for(const rawIssn of issns.slice(0,5)){
        const normIssn=rawIssn.replace("-","").toUpperCase().replace(/^(.{4})/,"$1-");
        const subRule={kind:"journal",value:normIssn,days:rule.days,last:rule.last,queries:[normIssn],groups:rule.groups,exclude:rule.exclude};
        const oaRows=await loadOpenAlex(subRule,signal);
        for(const p of oaRows){
          if(p.journal&&feedNamesLower.has(p.journal.toLowerCase()))continue;
          const {req,opt}=matchTerms(p,rule.groups,optTerms);
          p.matches=[...new Set([...req,...opt])];
          p.optionalHits=opt;
          p.arrivedAt=p.date?Date.parse(p.date+"T00:00:00"):now;
          p.arrivedDay=p.date||localDay(now);
          p.pubDate=p.date||String(p.year||"");
          p.noAbstract=!p.abstract;
          pool.push(p);
        }
      }
    }
    return mergeCandidates(pool).sort((a,b)=>(a.date||"").localeCompare(b.date||""));
  }
  async function loadOpenAlex(rule,signal){
    const since=new Date((rule.last||Date.now()-30*86400000)-86400000).toISOString().slice(0,10);
    const filter=["from_publication_date:"+since,"to_publication_date:"+new Date().toISOString().slice(0,10),"type:article|review"];
    if(rule.kind==="journal")filter.push("primary_location.source.issn:"+rule.value.replace("-","").toUpperCase().replace(/^(.{4})/,"$1-"));
    const warnings=new Set(),pool=[];
    for(const q of rule.queries){
      const params={filter:filter.join(","),sort:"publication_date:desc",per_page:100,cursor:"*"};
      if(rule.kind==="topic")params.search=q;
      const cursors=new Set();
      while(params.cursor){
        if(cursors.has(params.cursor)||cursors.size>=100)throw Error("分页异常或超过一万篇，未更新检查时间，请缩小范围");
        cursors.add(params.cursor);
        const res=await Discover.request({controller:()=>makeAC(winRef)},signal,warnings,"OpenAlex","https://api.openalex.org/works",params);
        if(!Array.isArray(res?.results))throw Error([...warnings].join("，")||"无法读取更新");
        for(const raw of res.results){
          const p=Discover.normalize(raw,"OpenAlex");
          if(!p.retracted&&Smart.satisfies(p,rule.groups,rule.exclude)){
            p.pubDate=p.date||String(p.year||"");
            p.noAbstract=!p.abstract;
            pool.push(p);
          }
        }
        params.cursor=res.results.length&&res.meta?.next_cursor;
      }
    }
    return mergeCandidates(pool).sort((a,b)=>(a.date||"").localeCompare(b.date||""));
  }
  let winRef=null;
  const makeAC=w=>new (w?.AbortController||winRef?.AbortController||globalThis.AbortController||Zotero.getMainWindow?.()?.AbortController)();
  async function load(rule,win,signal){
    if(win?.AbortController)winRef=win;
    if(rule.kind==="feed")return fromFeeds(rule,signal);
    return loadOpenAlex(rule,signal);
  }
  async function refresh(win,force=false,only=null){
    if(active)throw Error("追踪正在刷新");
    if(win?.IOUtils&&!ioRef)await init(win);
    if(win?.AbortController)winRef=win;
    const c=active=makeAC(win);
    try{
      const now=Date.now();
      const rules=read().rules.filter(r=>r.enabled&&(!only||only===r.id)&&(force||now>=next(r)));
      for(const r of rules){
        if(c.signal.aborted)break;
        const start=Date.now(),due=start>=next(r);
        let rows=[],error="";
        try{rows=await load(r,win,c.signal);}catch(e){error=e.message;}
        if(c.signal.aborted)break;
        const data=read(),rule=data.rules.find(x=>x.id===r.id);
        if(!rule?.enabled)continue;
        rule.attempt=start;rule.error=error;
        if(r.name&&rule.kind==="feed")rule.name=r.name;
        if(!error){
          rule.added=0;rule.matched=rows.length;
          for(const p of rows)if(put(data,p,rule))rule.added++;
          rule.last=start;
          // Preserve scheduled cadence anchor when user triggers manual force refresh mid-week
          if(due||!rule.scheduledAt)rule.scheduledAt=start;
        }
        save(data);
      }
      await writeChain;
    }finally{active=null;for(const fn of listeners)try{fn();}catch{}}
  }
  function start(win){
    if(owner||!win.setInterval)return;
    owner=win;
    init(win).finally(()=>{
      if(owner!==win)return;
      const tick=()=>{if(!active)refresh(win).catch(()=>{});};
      timer=win.setInterval(tick,60000);tick();
    });
  }
  function stop(win){
    if(owner!==win)return;
    owner.clearInterval(timer);owner=null;active?.abort();
  }
  function terms(items){
    const freq=new Map(),stop=new Set("the and with for from this that into through using based via study studies effect effects investigation analysis properties its their between under novel".split(" "));
    for(const item of items){
      const tokens=String(item.getField("title")||"").toLowerCase().match(/[a-z][a-z0-9-]{2,}/g)||[];
      for(const t of new Set(tokens))if(!stop.has(t))freq.set(t,(freq.get(t)||0)+1);
    }
    return [...freq].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([t])=>t);
  }
  async function network(seeds,win,signal){
    const warnings=new Set(),evidence=new Map(),pool=[];
    const oa="https://api.openalex.org/works";
    const get=(path,params)=>Discover.request({controller:()=>new win.AbortController()},signal,warnings,"OpenAlex",oa+path,params);
    const record=(id,reason)=>{
      if(!/^W\d+$/.test(id))return;
      if(!evidence.has(id))evidence.set(id,new Set());
      evidence.get(id).add(reason);
    };
    for(const doi of [...new Set(seeds.filter(Discover.valid))].slice(0,3)){
      const raw=await get("/https://doi.org/"+encodeURIComponent(doi).replace(/%2F/gi,"/"));
      if(!raw?.id)continue;
      const p=Discover.normalize(raw,"OpenAlex"),label="《"+(p.title||doi)+"》";
      for(const id of p.related.slice(0,12))record(id,"OpenAlex 关联 "+label);
      const citing=await get("",{filter:"cites:"+p.id,per_page:10,sort:"cited_by_count:desc"});
      for(const r of citing?.results||[]){
        const c=Discover.normalize(r,"OpenAlex");
        if(!c.refs.includes(p.id))continue;
        for(const id of new Set(c.refs))if(id!==p.id)record(id,"与 "+label+" 同被 "+(c.doi||c.id)+" 引用");
      }
    }
    const ids=[...evidence.keys()].sort((a,b)=>evidence.get(b).size-evidence.get(a).size).slice(0,80);
    for(let i=0;i<ids.length;i+=40){
      const data=await get("",{filter:"openalex:"+ids.slice(i,i+40).join("|"),per_page:40});
      for(const raw of data?.results||[]){
        const p=Discover.normalize(raw,"OpenAlex"),why=evidence.get(p.id);
        if(why&&p.title&&!p.retracted)pool.push({...p,reason:[...why].slice(0,3).join(" · "),strength:why.size});
      }
    }
    const items=await Zotero.Items.getAll(Zotero.Libraries.userLibraryID,true,false);
    const known=new Set(items.filter(x=>x.isRegularItem()).flatMap(x=>[Discover.doi(x.getField("DOI")),String(x.getField("title")||"").toLowerCase().trim()]).filter(Boolean));
    return {rows:Discover.merge(pool).filter(p=>!known.has(p.doi)&&!known.has(p.title.toLowerCase().trim())).sort((a,b)=>b.strength-a.strength||b.citations-a.citations).slice(0,30),warnings:[...warnings]};
  }
  async function recommend(words,win,signal){
    const topics=words.split(/[,，\s]+/).filter(Boolean).slice(0,8);
    if(!topics.length)throw Error("请填写可公开的研究关键词");
    const items=await Zotero.Items.getAll(Zotero.Libraries.userLibraryID,true,false);
    const known=new Set(items.filter(x=>x.isRegularItem()).flatMap(x=>[Discover.doi(x.getField("DOI")),String(x.getField("title")||"").toLowerCase().trim()]).filter(Boolean));
    const pool=[],warnings=new Set();
    const queries=[...new Set([topics.slice(0,2).join(" "),...topics.slice(2,4).map(t=>topics[0]+" "+t)])];
    for(const q of queries){
      const r=await Discover.run({q,papers:true,limit:40,source:"OpenAlex",controller:()=>new win.AbortController()},signal);
      pool.push(...r.rows);for(const m of r.warnings)warnings.add(m);
    }
    const rows=Discover.merge(pool).filter(p=>!p.retracted&&!known.has(p.doi)&&!known.has(p.title.toLowerCase().trim()));
    return {rows:Discover.rank(rows,topics.join(" ")).filter(p=>p.score>0&&Smart.satisfies(p,[{terms:[topics[0]]},...(topics.length>1?[{terms:topics.slice(1)}]:[])])).slice(0,30),warnings:[...warnings]};
  }
  function openFeedItem(win,item){
    const refs=item?.feedRefs||[];
    for(const ref of refs){
      const obj=ref.itemID?Zotero.Items.get(ref.itemID):null;
      if(obj&&!obj.deleted){
        try{
          win.Zotero_Tabs?.select?.("zotero-pane");
          if(win.ZoteroPane?.selectItems){
            win.ZoteroPane.collectionsView?.selectLibrary?.(Number(ref.feedId));
            win.ZoteroPane.selectItems([obj.id]);
            return {opened:"zotero",feedName:ref.feedName};
          }
        }catch{}
      }
    }
    const url=item?.doi?"https://doi.org/"+item.doi:(/^https?:\/\//i.test(item?.recordURL||"")?item.recordURL:"");
    if(url){Zotero.launchURL(url);return {opened:"url",url};}
    throw Error("原订阅条目已被清理且无可用链接");
  }
  return {
    init,feeds,stripHTML,canonURL,extractDOI,normTitle,itemKey,parseUTC,localDay,localMidnight,parseFilter,
    normalizeFeedItem,mergeCandidates,matchTerms,itemRules,ruleLabel,openFeedItem,
    storageError:()=>storageError,
    subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},
    next,read,save,flush:()=>writeChain,load,make,add,update,refresh,start,stop,terms,network,recommend,put
  };
})();
