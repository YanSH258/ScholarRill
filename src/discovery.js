const Discover=(()=>{
  const oa="https://api.openalex.org/works";
  const cr="https://api.crossref.org/works";
  const s2="https://api.semanticscholar.org/graph/v1/paper/";
  const doi=x=>String(x||"").trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i,"").toLowerCase();
  const valid=x=>/^10\.\d{4,9}\/[^\s]+$/i.test(x);
  const wid=x=>String(x||"").split("/").pop();
  const words=x=>String(x||"").normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
  const clean=x=>String(x||"").replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim();
  const identity=p=>p.doi||p.id;
  function normalize(raw,source) {
    const ox=source==="OpenAlex",cx=source==="Crossref";
    const d=doi(raw.doi||raw.DOI||raw.externalIds?.DOI);
    const id=ox?wid(raw.id):cx?"":raw.paperId||"";
    const terms=[];
    if(ox) for(const [word,positions] of Object.entries(raw.abstract_inverted_index||{}))
      for(const i of positions) if(i>=0 && i<100000) terms[i]=word;
    const date=raw.published?.["date-parts"]?.[0]||[];
    const authors=ox?(raw.authorships||[]).map(a=>a.author?.display_name):
      cx?(raw.author||[]).map(a=>[a.given,a.family].filter(Boolean).join(" ")||a.name):
      (raw.authors||[]).map(a=>a.name);
    return {id,oaURL:ox&&raw.open_access?.is_oa?(raw.best_oa_location?.pdf_url||raw.open_access.oa_url||""):"",doi:valid(d)?d:"",source,title:clean(cx?raw.title?.[0]:raw.title),
      abstract:clean(ox?terms.join(" "):raw.abstract),authors:authors.filter(Boolean),
      issns:[...(ox?raw.primary_location?.source?.issn||[]:raw.ISSN||[])],
      journal:clean(ox?raw.primary_location?.source?.display_name:cx?raw["container-title"]?.[0]:raw.venue),
      year:Number(raw.publication_year||date[0]||raw.year)||0,
      date:date.join("-")||raw.publication_date||raw.publicationDate||"",
      language:raw.language||"",type:raw.type||"",citations:Number(raw.cited_by_count||raw["is-referenced-by-count"]||raw.citationCount)||0,
      refs:(raw.referenced_works||[]).map(wid),related:(raw.related_works||[]).map(wid),
      sources:[source],links:[],retracted:!!raw.is_retracted};
  }
  function merge(rows) {
    const map=new Map();
    for(const p of rows) {
      const k=identity(p);
      if(!p.title||!k) continue;
      if(!map.has(k)){map.set(k,{...p});continue;}
      const a=map.get(k);
      for(const key of ["sources","links","refs","related","issns"]) a[key]=[...new Set([...(a[key]||[]),...(p[key]||[])])];
      if(!a.abstract && p.abstract){a.abstract=p.abstract;a.abstractSource=p.source;}
      if(/^W\d+$/.test(p.id))a.id=p.id;
      for(const key of ["oaURL","recordURL","year","journal","language","date","type"]) if(!a[key]) a[key]=p[key];
      if(!a.authors.length)a.authors=p.authors;
      a.retracted ||= p.retracted;
      a.citations=Math.max(a.citations,p.citations);
    }
    return [...map.values()];
  }
  function rank(rows,query,seed) {
    const keys=[...new Set(words(query||seed?.title))];
    const vectors=[seed||{title:query},...rows].map(p=>{
      const v=new Map();
      for(const [s,w] of [[p.title,4],[p.abstract,1]]) for(const t of words(s))v.set(t,(v.get(t)||0)+w);
      return v;
    });
    const freq=new Map();
    for(const v of vectors)for(const t of v.keys())freq.set(t,(freq.get(t)||0)+1);
    for(const v of vectors){
      let norm=0;
      for(const [t,n] of v){const x=Math.log1p(n)*(1+Math.log((vectors.length+1)/(freq.get(t)+1)));v.set(t,x);norm+=x*x;}
      for(const [t,n] of v)v.set(t,n/Math.sqrt(norm||1));
    }
    const refs=new Set(seed?.refs||[]);
    rows.forEach((p,i)=>{
      const v=vectors[i+1], title=new Set(words(p.title));
      let cos=0;
      for(const [t,n] of vectors[0])cos+=n*(v.get(t)||0);
      const hits=keys.filter(t=>title.has(t)),shared=p.refs.filter(r=>refs.has(r)).length;
      const score=.45*cos+.4*hits.length/Math.max(1,keys.length)+.12*shared/Math.sqrt(Math.max(1,refs.size*p.refs.length))+.03*Number(p.links.some(l=>l!=="关联"));
      p.score=Math.round(100*(1-Math.exp(-3*score))/(1-Math.exp(-3)));
      p.reason=[hits.length?"题名匹配 "+hits.slice(0,5).join(" · "):"",shared?"共同参考 "+shared+" 篇":"",...p.links].filter(Boolean).join(" / ")||"数据库相关结果";
    });
    return rows.sort((a,b)=>b.score-a.score||b.citations-a.citations);
  }
    async function request(opt,signal,warnings,label,url,params={}) {
      if(signal.aborted) throw Error("已取消");
      const c=opt.controller();
      const abort=()=>c.abort();
      signal.addEventListener("abort",abort);
      const timer=setTimeout(abort,16000);
      try{
        const u=new URL(url);
        for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);
        const headers={};
        if(u.origin==="https://api.openalex.org" && secrets.openalex) headers.Authorization="Bearer "+secrets.openalex;
        const res=await fetch(u.href,{headers,signal:c.signal,credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
        if(res.status===404&&label==="Crossref 摘要")return {};
        if(!res.ok){warnings.add(label+" · HTTP "+res.status+(res.status===429?" 限流":""));return null;}
        return label==="arXiv"?await res.text():await res.json();
      } catch{
        if(signal.aborted)throw Error("已取消");
        warnings.add(label+(c.signal.aborted?" · 超时":" · 连接失败"));return null;
      } finally {clearTimeout(timer);signal.removeEventListener("abort",abort);}
    }
  function isTruncatedAbstract(text){
    const t=String(text||"").trim();
    if(!t)return true;
    if(/(?:\.\.\.|…|\.\s\.\s\.)$/.test(t))return true;
    const words=t.split(/\s+/);
    if(words.length&&words[words.length-1].length>40)return true;
    if(t.length>=80&&!/[.!?。！？)\]"'”’]$/.test(t))return true;
    return false;
  }
  function isBetterAbstract(nextText,oldText){
    const a=String(nextText||"").trim(),b=String(oldText||"").trim();
    if(a.length<80||/^(no abstract|abstract unavailable)/i.test(a))return false;
    if(!b)return true;
    const at=isTruncatedAbstract(a),bt=isTruncatedAbstract(b);
    if(bt&&!at)return true;
    if(bt&&at&&a.length>b.length)return true;
    return false;
  }
  async function enrich(rows,opt,signal,warnings,progress){
    const pending=()=>rows.filter(p=>!p.retracted&&(!p.abstract||isTruncatedAbstract(p.abstract))&&/^10\.\d{4,9}\/[-a-z0-9._;()/]+$/i.test(p.doi));
    const targets=new Map(pending().slice(0,60).map(p=>[p.doi,p]));
    if(!targets.size)return 0;
    let count=0;
    for(const source of ["OpenAlex","Europe PMC","Crossref"]){
      const ids=[...targets.keys()].filter(id=>{const p=targets.get(id);return (!p.abstract||isTruncatedAbstract(p.abstract))&&!p.retracted;});
      if(!ids.length)break;
      progress("摘要补全 · "+source+" · 待查 "+ids.length+" 篇");
      const size=source==="Crossref"?1:20;
      for(let i=0;i<Math.min(ids.length,size===1?6:60);i+=size){
        const slice=ids.slice(i,i+size);
        const get=(url,params)=>request(opt,signal,warnings,source+" 摘要",url,params);
        let data;
        if(source==="OpenAlex")data=await get(oa,{filter:"doi:"+slice.join("|"),per_page:50,select:"doi,abstract_inverted_index,is_retracted"});
        else if(source==="Europe PMC")data=await get("https://www.ebi.ac.uk/europepmc/webservices/rest/search",{query:slice.map(x=>'DOI:"'+x+'"').join(" OR "),format:"json",resultType:"core",pageSize:100});
        else data=await get(cr+"/"+encodeURIComponent(slice[0]));
        if(!data)break;
        const works=source==="OpenAlex"?data.results:source==="Europe PMC"?data.resultList?.result:[data.message];
        for(const r of works||[]){
          const id=doi(r?.doi||r?.DOI);
          if(!slice.includes(id)||!r)continue;
          const p=targets.get(id);
          if(r.is_retracted||r.isRetracted==="Y"){p.retracted=true;continue;}
          const text=source==="Europe PMC"?clean(r.abstractText):normalize(r,source).abstract;
          if(isBetterAbstract(text,p.abstract)){
            p.abstract=text;p.abstractSource=source;p.completed=true;p.noAbstract=false;p.truncatedAbstract=isTruncatedAbstract(text);count++;
          }
        }
      }
    }
    return count;
  }
  const catalogs=["OpenAlex","Crossref","Semantic Scholar","Europe PMC","PubMed","arXiv"];
  function component(p){
    return /^(component|peer-review|erratum|correction|retraction)$/i.test(p.type)||
      /^(?:electronic )?(?:supplementary (?:material|data|information)|supporting information|correction to|erratum[: ]|corrigendum[: ]|retraction[: ]|figure \d+ (?:in|from)|table \d+ (?:in|from)|更正[:：]|勘误[:：])/i.test(p.title);
  }
  function matchesJournal(p,scope){
    if(!scope)return true;
    const keys=scope.toLowerCase().split(/[;；\n]/).map(x=>x.trim()).filter(Boolean);
    return !keys.length||keys.some(x=>/^\d{4}-?\d{3}[\dx]$/.test(x)?
      p.issns.some(v=>String(v).toLowerCase().replace("-","")===x.replace("-","")):p.journal.toLowerCase().includes(x));
  }
  function europe(r,name){
    const pub=r.journalInfo?.journal||{};
    const p=normalize({paperId:r.id?"epmc:"+r.source+":"+r.id:"",doi:r.doi,title:r.title,year:r.pubYear,
      publicationDate:r.firstPublicationDate,abstract:r.abstractText,venue:r.journalTitle||pub.title,
      authors:r.authorList?.author?.map(a=>({name:a.fullName||a.collectiveName}))||[{name:r.authorString}],
      ISSN:[pub.issn,pub.essn,r.journalIssn].filter(Boolean),citationCount:r.citedByCount,
      type:r.pubType,language:({eng:"en",chi:"zh",zho:"zh"})[r.language]||r.language},name);
    p.retracted=r.isRetracted==="Y";
    if(/^\d+$/.test(r.pmid))p.recordURL="https://pubmed.ncbi.nlm.nih.gov/"+r.pmid+"/";
    return p;
  }
  function atom(xml,parser){
    if(/<!DOCTYPE/i.test(xml))throw Error("不支持的 XML");
    const doc=parser.parseFromString(xml,"application/xml");
    if(doc.documentElement.localName!=="feed")throw Error("无效 Atom");
    return [...doc.getElementsByTagNameNS("*","entry")].map(e=>{
      const read=k=>e.getElementsByTagNameNS("*",k)[0]?.textContent.trim()||"";
      const key=read("id").split("/abs/")[1];
      if(!key||!/^([a-z.-]+\/)?\d+(?:\.\d+)?(?:v\d+)?$/i.test(key))return null;
      const p=normalize({paperId:"arxiv:"+key.replace(/v\d+$/,""),title:read("title"),doi:read("doi"),abstract:read("summary"),
        venue:"arXiv",type:"preprint",year:read("published").slice(0,4),publicationDate:read("published").slice(0,10),
        authors:[...e.getElementsByTagNameNS("*","author")].map(a=>({name:a.getElementsByTagNameNS("*","name")[0]?.textContent}))},"arXiv");
      p.recordURL="https://arxiv.org/abs/"+key;return p;
    }).filter(Boolean);
  }
  async function waitForSlot(signal,ms){
    if(ms<=0)return;
    await new Promise((resolve,reject)=>{
      const stop=()=>{clearTimeout(timer);reject(Error("已取消"));};
      const timer=setTimeout(()=>{signal.removeEventListener("abort",stop);resolve();},ms);
      signal.addEventListener("abort",stop,{once:true});
      if(signal.aborted)stop();
    });
  }
  let nextAtom=0;
  async function searchCatalog(name,opt,signal,get,query,n,exact){
    const rows=[];
    let cursor="*";
    for(let page=0;page<(exact?1:opt.extended?3:1);page++){
      const offset=page*n;
      let items=[];
      if(name==="OpenAlex"){
        const data=exact?await get(name,oa+"/https://doi.org/"+encodeURIComponent(exact).replace(/%2F/gi,"/")):await get(name,oa,{search:query,per_page:n,page:page+1,...(opt.papers?{filter:"type:article|review"}:{})});
        items=(exact?(data?[data]:[]):data?.results||[]).map(r=>normalize(r,name));
      }else if(name==="Crossref"){
        const data=exact?await get(name,cr+"/"+encodeURIComponent(exact)):await get(name,cr,{"query.bibliographic":query,rows:n,offset,...(opt.papers?{filter:"type:journal-article"}:{})});
        items=(exact?(data?.message?[data.message]:[]):data?.message?.items||[]).map(r=>normalize(r,name));
      }else if(name==="Semantic Scholar"){
        const fields="title,authors,year,venue,externalIds,abstract,citationCount,publicationTypes,publicationDate";
        const data=exact?await get(name,s2+"DOI:"+encodeURIComponent(exact),{fields}):await get(name,s2+"search",{query,limit:n,offset,fields});
        items=(exact?(data?[data]:[]):data?.data||[]).map(r=>normalize({...r,type:r.publicationTypes?.join(" ")},name));
      }else if(name==="arXiv"){
        while(nextAtom>Date.now())await waitForSlot(signal,nextAtom-Date.now());
        nextAtom=Date.now()+3100;
        const text=await get(name,"https://export.arxiv.org/api/query",{search_query:query.replace(/"/g," ").trim().split(/\s+/).map(t=>'all:"'+t+'"').join(' AND '),start:offset,max_results:n});
        if(text)items=atom(text,opt.parser());
      }else{
        const expr=exact?'DOI:"'+exact+'"':query;
        const data=await get(name,"https://www.ebi.ac.uk/europepmc/webservices/rest/search",{query:name==="PubMed"?"SRC:MED AND ("+expr+")":expr,format:"json",resultType:"core",pageSize:n,cursorMark:cursor});
        const next=data?.nextCursorMark;
        cursor=next&&next!==cursor?next:"";
        items=(data?.resultList?.result||[]).filter(r=>name!=="PubMed"||r.source==="MED").map(r=>europe(r,name));
      }
      rows.push(...items.filter(p=>!exact||p.doi===exact));
      if(items.length<n||!cursor)break;
    }
    return rows;
  }
  async function run(opt,signal,progress=()=>{}) {
    const warnings=new Set(),pool=[],visited=new Set();
    const limit=opt.limit||30;
    const query=opt.q.trim(),key=doi(query);
    const get=(...args)=>request(opt,signal,warnings,...args);
    const add=(raw,name,rel="",round=0,via="")=>{
      const p=normalize(raw,name);
      if(rel){p.links=[rel];p.round=round;p.via=via;}
      pool.push(p);return p;
    };
    const eligible=p=>(!opt.from||p.year>=opt.from)&&(!opt.to||p.year&&p.year<=opt.to)
      &&(!opt.lang||p.language===opt.lang||(!p.language&&(opt.lang==="zh"?/[\u4e00-\u9fff]/.test(p.title):/^[a-z]/i.test(p.title))))
      &&matchesJournal(p,opt.journal)
      &&(!opt.hideNotices||!component(p))
      &&(!opt.papers||!(/preprint|posted-content|conference|proceedings|book-chapter/i.test(p.type)))
      &&(!opt.noReviews||!(/review/i.test(p.type)||/\b(?:systematic review|meta-analysis|a review)\b|综述/i.test(p.title)))
      &&(!opt.author||p.authors.join(" ").toLowerCase().includes(opt.author.toLowerCase()))
      &&(!opt.exclude||!opt.exclude.split(/[,，]/).map(x=>x.trim().toLowerCase()).some(x=>x&&(p.title+" "+p.abstract).toLowerCase().includes(x)));
    async function keyword() {
      progress("检索公开题录");
      const n=Math.min(100,limit*2);
      const selected=opt.sources||(opt.source?[opt.source]:catalogs.slice(0,2));
      const exact=valid(key)?key:"";
      const batches=await Promise.all(catalogs.filter(name=>selected.includes(name)).map(async name=>{
        if(name==="arXiv"&&(opt.papers||opt.journal||exact)){
          warnings.add("arXiv 仅支持不限期刊的全部类型关键词检索");return [];
        }
        try{
          const hits=await searchCatalog(name,opt,signal,get,query,n,exact);
          opt.onHits?.(name,hits.length);
          return hits;
        }
        catch(e){if(signal.aborted)throw Error("已取消");warnings.add(name+" · 题录解析失败");return [];}
      }));
      for(const batch of batches)pool.push(...batch);
    }
    async function resolve(seed){
      const target=/^W\d+$/.test(seed.id)?seed.id:seed.doi?"https://doi.org/"+encodeURIComponent(seed.doi).replace(/%2F/gi,"/"):"";
      if(target){
        const data=await get("OpenAlex 题录",oa+"/"+target);
        if(data?.id)return normalize(data,"OpenAlex");
      }
      return seed;
    }
    if(!opt.deep||(!opt.seeds?.length&&!valid(key)))await keyword();
    if(opt.sources&&!opt.deep){
      const filtered=merge(pool.filter(p=>(!opt.hideNotices||!component(p))&&(!opt.noReviews||!/review/i.test(p.type)))).filter(eligible);
      pool.splice(0,pool.length,...filtered);
    }
    if(opt.expand&&!opt.deep&&!opt.collect)await expand(pool,opt,signal,progress,warnings,query);
    if(opt.collect)return {rows:opt.sources?pool:pool.filter(eligible),warnings:[...warnings]};
    if(!opt.deep)return {rows:rank(opt.sources?pool:merge(pool).filter(eligible),query).slice(0,limit),warnings:[...warnings]};
    let seeds=opt.seeds?.length?opt.seeds:valid(key)?[{doi:key}]:rank(merge(pool).filter(eligible),query).slice(0,2);
    pool.length=0;
    const originals=new Set(seeds.map(identity));
    if(!seeds.length)warnings.add("没有可用的种子文献");
    let first;
    const more=new Set(),page=opt.page||1;
    const want=k=>!opt.direction||opt.direction===k;
    for(let round=1;round<=opt.rounds && seeds.length;round++){
      for(const input of seeds.slice(0,3)){
        if(visited.has(identity(input)))continue;
        visited.add(identity(input));
        progress("第 "+round+" 轮 · "+(input.title||input.doi));
        const seed=await resolve(input);
        if(!first) first=seed;
        const via=seed.title||seed.doi;
        const n=Math.min(40,limit);
        for(const [rel,ids] of [["参考",seed.refs],["施引",null],["关联",seed.related]]){
          if(!want(rel))continue;
          let found=0;
          const offset=(page-1)*n;
          if(ids&&ids.length>offset+n)more.add(rel);
          if(ids&&ids.length&&offset>=ids.length)continue;
          if(/^W\d+$/.test(seed.id)&&(!ids||ids.length)){
            const filter=ids?"openalex:"+ids.slice(offset,offset+n).join("|"):"cites:"+seed.id;
            const data=await get("OpenAlex "+rel,oa,{filter,per_page:n,...(ids?{}:{page})});
            if(!ids&&(data?.meta?.count>page*n||(!data?.meta&&data?.results?.length===n)))more.add(rel);
            if(!ids&&page>1&&data?.results&&!data.results.length)continue;
            for(const r of data?.results||[]){add(r,"OpenAlex",rel,round,via);found++;}
          }
          if(!found && seed.doi && rel!=="关联"){
            const field=rel==="参考"?"citedPaper":"citingPaper";
            const data=await get("Semantic Scholar "+rel,s2+"DOI:"+encodeURIComponent(seed.doi)+(rel==="参考"?"/references":"/citations"),
              {limit:n,offset,fields:"title,authors,year,venue,externalIds,abstract,citationCount"});
            if(data?.next!=null)more.add(rel);
            for(const r of data?.data||[])if(r[field]){add(r[field],"Semantic Scholar",rel,round,via);found++;}
            if(!found&&page===1&&rel==="参考"){
              const crData=await get("Crossref 参考",cr+"/"+encodeURIComponent(seed.doi));
              const refs=(crData?.message?.reference||[]).filter(r=>valid(doi(r.DOI))).slice(0,Math.min(n,8));
              for(const ref of refs){
                const res=await get("Crossref 题录",cr+"/"+encodeURIComponent(ref.DOI));
                if(res?.message)add(res.message,"Crossref",rel,round,via);
              }
            }
          }
        }
      }
      seeds=rank(merge(pool).filter(p=>!visited.has(identity(p))&&!originals.has(identity(p))&&eligible(p)),valid(key)?"":query,first).slice(0,2);
    }
    const rows=merge(pool).filter(p=>!originals.has(identity(p))&&eligible(p));
    return {more:[...more],rows:rank(rows,valid(key)?"":query,first).slice(0,opt.paged?undefined:limit),warnings:[...warnings]};
  }
  async function expand(pool,opt,signal,progress,warnings,query){
    const seeds=rank(merge(pool).filter(x=>!x.retracted&&(x.doi||/^W\d+$/.test(x.id))),query).slice(0,2);
    if(!seeds.length){warnings.add("无可用于引文扩展的种子");return;}
    progress("综合调研 · 正在扩展前 "+seeds.length+" 篇种子的引文");
    const extra=await run({...opt,expand:false,collect:false,deep:true,seeds,q:query,limit:40,rounds:1},signal,progress);
    for(const msg of extra.warnings)warnings.add(msg);
    for(const row of extra.rows)pool.push(row);
    opt.onHits?.("引文扩展",extra.rows.length);
  }
  return {expand,catalogs,component,matchesJournal,request,run,enrich,isTruncatedAbstract,isBetterAbstract,normalize,rank,merge,doi,valid,identity};
})();
