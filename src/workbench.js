// The workbench tab: search, references and citations, recommendations, the tracking inbox, preferences.
const Workbench=(()=>{
  const benches=new Map();
  const REL=[["参考","参考文献"],["施引","施引文献"],["关联","相关论文"]];
  const ignoredPref="extensions.leafread.recIgnored";
  const ignored=()=>{try{const v=JSON.parse(Services.prefs.getStringPref(ignoredPref,"[]"));return Array.isArray(v)?v:[];}catch{return [];}};
  // A pre-0.14.2 extension can leave its workbench alive with an empty
  // credential cache after hot upgrade. Preserve its results for reference.
  function retireLegacy(win){
    const tabs=win.Zotero_Tabs;
    for(const tab of tabs?._tabs||[]){
      if(tab.type!=="leafread"||tab.title!=="ScholarRill · 文献工作台"||tab.id===benches.get(win)?.id)continue;
      const host=tabs.getTabContent(tab.id)?.firstElementChild;
      const root=host?.shadowRoot;
      const ui=root?.querySelector(".lr-ui");
      if(!ui||!root.querySelector('[data-view="search"]'))continue;
      root.querySelector("[data-sr-retired]")?.remove();
      const U=LRUI.for(win);
      const banner=U.h("div",{"data-sr-retired":"true",style:{display:"flex",alignItems:"center",gap:"12px",padding:"8px",background:"#fff4cb",color:"#553c06",fontSize:"13px"}},"插件已升级。此旧页仅供查看，请在新版工作台继续检索。");
      U.button(banner,"打开新版工作台",()=>open(win));
      ui.prepend(banner);
      if(!host.hasAttribute("data-sr-locked")){
        host.setAttribute("data-sr-locked","true");
        for(const name of ["click","keydown","submit","input","change"])root.addEventListener(name,e=>{
          if(e.target.closest?.("[data-sr-retired]")||e.target.closest?.("summary")||((e.ctrlKey||e.metaKey)&&e.key==="c"))return;
          e.preventDefault();e.stopImmediatePropagation();
        },true);
      }
    }
  }
  function close(win){
    const entry=benches.get(win);
    if(!entry)return;
    entry.dispose();
    try{win.Zotero_Tabs.close(entry.id);}catch{}
  }
  function open(win,opts={}){
    const tabs=win.Zotero_Tabs,existing=benches.get(win);
    if(existing){tabs.select(existing.id);existing.go(opts);return;}
    let controller=null,disposeSettings=null,closed=false,inboxPaint=null,digestUI=null;
    const dispose=()=>{
      if(closed)return;
      closed=true;
      benches.delete(win);
      controller?.abort();
      try{disposeSettings?.();}finally{stopLook();stopInbox();}
    };
    const {id:tabId,container}=tabs.add({type:"leafread",title:"ScholarRill · 文献工作台",data:{},select:true,
      onClose:dispose});
    const U=LRUI.for(win),{h}=U;
    container.style.position="relative";
    const host=h("div",{style:{position:"absolute",inset:"0",display:"block",overflow:"hidden"}});
    container.append(host);
    const {ui}=LRTheme.attach(host);
    ui.style.cssText+=";height:100%;min-height:0;background:var(--bg)";
    // ---- top bar
    const lookLabel=()=>LRTheme.mode()==="auto"?"跟随 Zotero":LRTheme.mode()==="dark"?"深色外观":"浅色外观";
    const look=h("button",{type:"button",class:"btn secondary sm",title:"切换外观"},U.icon("moon",13),lookLabel());
    look.addEventListener("click",()=>{
      const next=LRTheme.mode()==="auto"?"light":LRTheme.mode()==="light"?"dark":"auto";
      LRTheme.setMode(next);LRTheme.apply();
    });
    const stopLook=LRTheme.watch(()=>look.replaceChildren(U.icon("moon",13),lookLabel()));
    ui.append(h("div",{class:"topbar row between",style:{flex:"none"}},h("div",{class:"row tight"},h("span",{class:"brand"},"SR"),h("span",{class:"semibold"},"知溯 · ScholarRill for Zotero")),look));
    const frame=h("div",{style:{flex:"1",minHeight:"0",display:"flex"}});
    ui.append(frame);
    // ---- sidebar
    const side=h("aside",{class:"side",style:{width:"196px",overflowY:"auto"}});
    frame.append(side);
    const badge=h("span",{class:"count","aria-hidden":"true"});
    const nav={};
    const group=label=>{const g=h("div",{class:"group"},h("label",null,label));side.append(g);return g;};
    const item=(parent,key,label,ico,tail)=>{
      const b=h("button",{type:"button",class:"item","data-view":key},U.icon(ico,16),h("span",null,label));
      if(tail)b.append(tail);
      b.addEventListener("click",()=>go(key));
      parent.append(b);nav[key]=b;
    };
    const unread=()=>{try{return Watch.read().items.filter(x=>x.status==="new").length;}catch{return 0;}};
    const stopInbox=Watch.subscribe(()=>{
      if(inboxPaint)inboxPaint();
      else{const n=unread();badge.textContent=n?String(n):"";badge.hidden=!n;}
    });
    const find=group("探索与发现");
    item(find,"search","文献检索","search");
    item(find,"cite","参考与施引","cite");
    item(find,"rec","文库推荐","star");
    const organize=group("文库整理");
    item(organize,"tags","分类标签","tag");
    item(organize,"export","笔记导出","file");
    const track=group("持续追踪");
    item(track,"digest","每日 / 每周精选","sparkle");
    item(track,"inbox","追踪收件箱","inbox",badge);
    const foot=h("div",{class:"foot"});
    side.append(foot);
    const footBtn=(label,ico,fn)=>{const b=h("button",{type:"button",class:"item"},U.icon(ico,16),h("span",null,label));b.addEventListener("click",fn);foot.append(b);return b;};
    footBtn("阅读所选文献","reader",()=>{
      const items=win.ZoteroPane.getSelectedItems();
      if(items.length!==1){go("search");pages.search?.say("请先在文库选中一篇文献");return;}
      tabs.select("zotero-pane");
      ReaderPanel.open(win,items[0]);
    });
    const prefsBtn=footBtn("偏好设置","gear",()=>go("prefs"));
    // ---- content area
    const stage=h("div",{style:{flex:"1",minWidth:"0",overflow:"auto",padding:"20px 24px"}});
    frame.append(stage);
    const pages={};
    function page(key,title,hint,right){
      const p=h("div",{style:{maxWidth:"1180px",margin:"0 auto",display:"flex",flexDirection:"column",gap:"14px"}});
      const notice=U.message();
      const cancelBtn=h("button",{type:"button",class:"btn secondary sm",hidden:""},"取消");
      cancelBtn.addEventListener("click",()=>controller?.abort());
      const say=t=>{notice.textContent=t||"";notice.hidden=!t;};
      p.append(h("div",{class:"row between top"},h("div",{class:"grow"},h("h1",null,title),hint?h("p",{class:"small muted",style:{marginTop:"2px"}},hint):null),
        h("div",{class:"row tight",style:{flex:"none"}},right||"",cancelBtn)),notice);
      pages[key]={say,cancelBtn};
      return p;
    }
    const libraryID=Zotero.Libraries.userLibraryID;
    const targets=[["","我的文库"]];
    for(const c of Zotero.Collections.getByLibrary(libraryID,true)){
      let trail=[c.name],x=c;
      while(x.parentID&&trail.length<25){x=Zotero.Collections.get(x.parentID);if(!x)break;trail.unshift(x.name);}
      targets.push([c.id,trail.join(" / ")]);
    }
    const current=win.ZoteroPane.getSelectedCollection?.();
    const destPick=label=>{
      const s=U.select(label,targets);
      if(current?.libraryID===libraryID)s.value=String(current.id);
      return s;
    };
    const id=Discover.identity;
    const act=(parent,label,fn,cls="secondary xs")=>U.button(parent,label,async()=>{try{await fn();}catch(e){console.error("[ScholarRill]",e);}},cls);
    // One job at a time. The form is disabled while it runs; failures go to the page's status line.
    async function locked(key,controls,fn){
      if(closed||controller)return;
      const c=controller=new win.AbortController();
      const keep=pages[key].cancelBtn;
      const nodes=[...controls.querySelectorAll("button,input,select,textarea")].filter(n=>n!==keep&&!n.closest("[data-live]"));
      for(const n of nodes)n.disabled=true;
      keep.hidden=false;
      try{await fn(c.signal);}
      catch(e){if(!closed)pages[key].say(c.signal.aborted?"操作已取消":e.message);}
      finally{
        if(controller===c)controller=null;
        if(!closed){for(const n of nodes)n.disabled=false;keep.hidden=true;}
      }
    }
    // ---- one candidate as a card
    function paperCard(state,p,onToggle,after){
      const key=id(p),card=h("article",{class:"card paper"});
      const check=h("input",{type:"checkbox","aria-label":"选择 "+p.title});
      check.checked=state.marks.has(key);
      check.style.marginTop="3px";
      check.addEventListener("change",()=>onToggle(key,check.checked));
      const text=h("div",{class:"grow",style:{minWidth:"0"}},h("h3",{class:"wrap"},p.zh||p.title));
      if(p.zh)text.append(h("p",{class:"small muted ellipsis",style:{marginTop:"2px"}},p.title));
      if(p.inLibrary||p.blocked)text.append(h("div",{class:"row tight",style:{marginTop:"5px"}},p.inLibrary?U.pill("库内已有"):"",p.blocked?U.pill(p.blocked,"amber"):""));
      card.append(h("div",{class:"row top",style:{gap:"12px"}},check,text,p.zh?U.pill(String(Math.round(p.score*10)/10),"score"):""));
      const meta=h("div",{class:"row tight",style:{paddingLeft:"22px"}},p.journal?h("span",{class:"medium"},p.journal):"",h("span",{class:"tertiary"},p.year||"年份未知"));
      const m=p.metrics;
      if(m?.cas)meta.append(U.pill("中科院 "+m.cas+"区"+(m.top?" Top":""),"accent"));
      if(m?.jcr)meta.append(U.pill("JCR Q"+m.jcr,"blue"));
      if(m?.impact!=null)meta.append(U.pill("IF "+m.impact,"metric"));
      meta.append(h("span",{class:"tertiary"},"被引 "+p.citations));
      if(p.retracted)meta.append(U.pill("已撤稿","amber"));
      card.append(meta);
      card.append(h("div",{class:"row between top",style:{paddingLeft:"22px",gap:"10px"}},
        h("div",{class:"inset small muted grow",style:{flex:"1 1 280px"}},(p.zh?"推荐依据 · ":"")+(p.reason||"")+(p.summary?" "+p.summary:"")),after||""));
      const more=h("details",{class:"fold",style:{paddingLeft:"22px"}},h("summary",null,"摘要与题录"));
      more.append(h("p",{class:"small muted wrap",style:{marginTop:"6px"}},p.abstract||"当前来源未返回摘要"),
        h("p",{class:"small tertiary",style:{marginTop:"4px"}},p.authors.join(", ")+"  ·  "+((p.sources||[]).join(" + ")||p.source)+(p.abstractSource?" · 摘要 "+p.abstractSource:"")+(p.via?"　来自 "+p.via:"")));
      card.append(more);
      return card;
    }
    // ---- preview, then write. The same flow for search results, citation lists and the inbox.
    async function writeFlow(key,rows,dest,review,say,done){
      const target=dest.value;
      if(!rows.length||controller)return;
      const list=await Intake.preview(rows,target);
      if(closed||target!==dest.value)return;
      const skip=list.filter(x=>x.blocked),old=list.filter(x=>x.item&&!x.blocked),fresh=list.length-skip.length-old.length;
      review.hidden=false;
      review.replaceChildren();
      const cell=(n,label,cls)=>h("div",{class:"kpi"},h("b",{class:cls},String(n)),h("div",{class:"small muted"},label));
      const oa=h("input",{type:"checkbox"});
      const available=list.filter(r=>!r.blocked&&!r.item&&r.p.oaURL).length;
      const confirm=h("button",{type:"button",class:"btn primary"},"确认写入 "+(fresh+old.length)+" 篇");
      confirm.addEventListener("click",async()=>{
        confirm.disabled=true;
        let result;
        try{result=await Intake.commit(list,target,oa.checked);}
        catch(e){confirm.disabled=false;say(e.message);return;}
        for(const r of list)if(!result.failed.includes(r.p.doi))r.p.inLibrary=true;
        review.hidden=true;
        say((result.pdfFailed?"OA 附件成功 "+result.attached+" · 失败 "+result.pdfFailed.length+" · ":"")+"新增 "+result.created+" · 复用 "+result.reused+" · 跳过 "+result.skipped+" · 失败 "+result.failed.length+(result.failed.length?" "+result.failed.join(", "):""));
        done(result);
      });
      review.append(h("div",{class:"card",style:{padding:"14px",display:"flex",flexDirection:"column",gap:"12px"}},
        h("div",{class:"row between top",style:{gap:"14px"}},
          h("div",{class:"stack",style:{gap:"4px",flex:"1",minWidth:"0"}},h("div",{class:"semibold"},"入库预检摘要 · "+(dest.selectedOptions[0]?.textContent||"我的文库")),
            h("p",{class:"small muted"},"已自动预选未入库文献；已存在 DOI 仅补充至目标分类，不覆盖原有笔记、标签或附件。")),
          h("div",{class:"grid3",style:{flex:"1 1 300px"}},cell(fresh,"新建题录","accent"),cell(old.length,"已有条目补分类","blue"),cell(skip.length,"无标识符或冲突，留待核对","amber"))),
        available?h("label",{class:"row tight"},oa,"为新条目尝试下载 OA 全文（"+available+" 个链接，由 Zotero 访问出版方）"):"",
        skip.length?h("div",{class:"stack",style:{gap:"3px"}},...skip.slice(0,8).map(r=>h("div",{class:"small tertiary ellipsis"},r.blocked+" · "+r.p.title)),skip.length>8?h("div",{class:"small tertiary"},"另有 "+(skip.length-8)+" 条"):""):"",
        h("div",{class:"row end"},h("button",{type:"button",class:"btn secondary",onclick:()=>{review.hidden=true;review.replaceChildren();}},"取消预览"),confirm)));
      review.scrollIntoView({block:"nearest"});
    }
    // ================= search
    const S={rows:[],marks:new Set(),plan:null,topic:"",edited:false};
    const C={rows:[],marks:new Set(),seed:null,tab:"参考"};
    let mode="smart",searchUI=null,citeUI=null;
    const citeFrom=(p,tab)=>{
      C.seed={title:p.title,doi:p.doi||undefined,id:/^W\d+$/.test(p.id)?p.id:undefined,year:p.year};
      C.tab=tab||"参考";C.rows=[];C.marks.clear();
      go("cite");
      citeUI.run();
    };
    function buildSearch(){
      const query=U.input({placeholder:"输入关键词、研究问题或 DOI","aria-label":"研究主题",style:{flex:"1",border:"0",background:"transparent",padding:"9px 0",outline:"none",color:"var(--text)",fontSize:"13px"}});
      const kind=U.select("文献类型",[["papers","期刊论文"],["","全部类型"]]);
      const lang=U.select("候选语言",[["","不限语言"],["en","英文"],["zh","中文"]]);
      const limit=U.select("目标篇数",[10,30,60,100,200,500].map(n=>[n,"最多 "+n+" 篇"]),"30");
      const labels=["起始年份","结束年份","作者","期刊","排除词（逗号分隔）"];
      const [from,to,author,journal,exclude]=labels.map(n=>U.input({placeholder:n,"aria-label":n,style:{flex:"1",minWidth:"110px"}}));
      const cas=U.select("中科院分区",[["","中科院不限"],[1,"中科院 1 区"],[2,"中科院 1–2 区"],[3,"中科院 1–3 区"],[4,"中科院有分区"]]);
      const jcr=U.select("JCR 分区",[["","JCR 不限"],[1,"JCR Q1"],[2,"JCR Q1–Q2"],[3,"JCR Q1–Q3"],[4,"JCR 有分区"]]);
      const impact=U.input({type:"number",min:"0",step:"any",placeholder:"最低 IF","aria-label":"最低影响因子",style:{width:"104px"}});
      const cited=U.input({type:"number",min:"0",placeholder:"最低被引","aria-label":"最低被引",style:{width:"104px"}});
      const box=(label,on)=>{const i=h("input",{type:"checkbox"});i.checked=on;return {i,el:h("label",{class:"row tight",style:{cursor:"pointer"}},i,label)};};
      const providers=Discover.catalogs.map((name,i)=>({name,...box(name==="PubMed"?"PubMed（经 Europe PMC）":name,i<2)}));
      const adaptive=box("自适应补搜 · 最多 3 轮",false);
      const expand=box("综合调研 · 前两篇种子扩展一轮引文",false);
      const extended=box("扩展检索 · 每库每式最多 3 页",false),hideNotices=box("过滤附件与更正",true),noReviews=box("排除综述",false);
      journal.placeholder="刊名或 ISSN，以分号分隔";
      journal.style.minWidth="175px";
      const abstracts=box("仅有摘要",false),supplement=box("自动补全摘要",true),local=box("读取本机期刊指标",true);
      const right=h("div",{class:"row tight",style:{flex:"none"}});
      const p=page("search","文献检索","支持自然语言研究问题、关键词与 DOI；检索词规划与筛选条件完全透明可调。",right);
      const {say}=pages.search;
      const modes=U.seg([["smart","语义规划"],["keyword","关键词直查"]],mode,key=>{mode=key;hint();});
      right.append(modes);
      // --- spotlight card
      const planBtn=h("button",{type:"button",class:"btn secondary"},"检索计划");
      const goBtn=h("button",{type:"button",class:"btn primary"},"开始检索");
      const searchCard=h("div",{class:"card",style:{padding:"14px",display:"flex",flexDirection:"column",gap:"12px"}});
      searchCard.append(h("div",{class:"row"},h("div",{style:{background:"var(--subtle)",borderRadius:"10px",display:"flex",alignItems:"center",gap:"10px",padding:"0 12px",flex:"1 1 240px",minWidth:"0"}},U.icon("search",16,2),query),h("div",{class:"row tight"},planBtn,goBtn)));
      goBtn.addEventListener("click",()=>run());
      planBtn.addEventListener("click",()=>plan());
      query.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();run();}});
      // --- plan chips
      const planArea=h("div",{class:"inset",style:{display:"flex",flexDirection:"column",gap:"10px"},hidden:""});
      const chipRow=h("div",{class:"row tight"});
      const editorRows=h("div",{class:"stack",style:{marginTop:"8px"}});
      const editor=h("details",{class:"fold"},h("summary",null,"编辑检索计划"),editorRows);
      planArea.append(chipRow,editor);
      searchCard.append(h("div",{class:"row tight",style:{flexWrap:"wrap"}},adaptive.el,h("span",{class:"small tertiary"},"仅语义规划 · 最多 2 次补搜决策，合计最多评分 100 篇。历史仅存本机。")),planArea);
      const tokens=s=>s.split(/[|,，]/).map(v=>v.trim()).filter(Boolean);
      function renderPlan(){
        planArea.hidden=!S.plan;
        chipRow.replaceChildren();
        if(!S.plan)return;
        chipRow.append(h("div",{class:"row between",style:{flexBasis:"100%"}},h("span",{class:"small medium muted"},"检索条件胶囊（点击概念可编辑，× 移除）"),
          h("button",{type:"button",class:"btn link",onclick:()=>go("inbox",{topic:S.plan.topic,plan:S.plan})},"+ 将此计划存为自动追踪")));
        S.plan.queries.forEach((q,i)=>chipRow.append(h("span",{class:"chip",title:"第 "+(i+1)+" 组英文检索式"},h("span",{class:"label"},"检索式"),U.short(q,44))));
        S.plan.groups.forEach((g,i)=>{
          const del=h("button",{type:"button",title:"移除这组概念","aria-label":"移除概念 "+(i+1)},"×");
          del.addEventListener("click",e=>{e.stopPropagation();if(S.plan.groups.length<2)return say("至少保留一组概念");S.plan.groups.splice(i,1);S.edited=true;renderPlan();renderEditor();});
          const chip=h("span",{class:"chip",title:"点击编辑这组概念",style:{cursor:"pointer"}},h("span",{class:"label"},g.name||"概念 "+(i+1)),U.short(g.terms.join(" · "),48),del);
          chip.addEventListener("click",()=>{editor.open=true;renderEditor();editorRows.querySelectorAll("input")[S.plan.queries.length+i]?.focus();});
          chipRow.append(chip);
        });
        const scope=[S.plan.from||S.plan.to?(S.plan.from||"…")+" – "+(S.plan.to||"至今"):"",cas.value?cas.selectedOptions[0].textContent:"",exclude.value.trim()?"排除 "+U.short(exclude.value.trim(),30):""].filter(Boolean).join(" · ");
        chipRow.append(h("span",{class:"pill accent"},scope||"年份、分区与排除词不限"));
      }
      function renderEditor(){
        editorRows.replaceChildren();
        if(!S.plan)return;
        const line=(label,value,placeholder,max)=>{
          const i=U.input({value,placeholder,"aria-label":label,maxlength:max,style:{flex:"1"}});
          i.addEventListener("input",()=>{S.edited=true;collect();renderPlan();});
          editorRows.append(h("div",{class:"row tight"},h("span",{class:"small tertiary",style:{width:"64px",flex:"none"}},label),i));
          return i;
        };
        const qs=S.plan.queries.map((q,i)=>line("检索式 "+(i+1),q,"3 到 6 个英文词",128));
        const gs=S.plan.groups.map((g,i)=>line(g.name||"概念 "+(i+1),g.terms.join(" | "),"同义词 A | 同义词 B",600));
        const y1=line("起始年",S.plan.from||"","如 2022",4),y2=line("结束年",S.plan.to||"","如 2026",4),ex=line("排除词",S.plan.exclude.join(", "),"逗号分隔",300);
        function collect(){
          S.plan.queries=qs.map(n=>n.value.trim()).filter(v=>v&&/[a-z]/i.test(v));
          S.plan.groups=gs.map((n,i)=>({name:S.plan.groups[i]?.name,terms:tokens(n.value)}));
          S.plan.exclude=tokens(ex.value).slice(0,12);
          S.plan.from=/^\d{4}$/.test(y1.value)?+y1.value:0;
          S.plan.to=/^\d{4}$/.test(y2.value)?+y2.value:0;
        }
      }
      function hint(){
        hintText.textContent=mode==="smart"?"输入中文或英文问题。模型先给出可编辑的检索计划，再分批评估公开的标题和摘要，可能计费。分数表示主题相关性。DOI 直接查询。":"原样检索关键词，不调用模型。点「AI 拆解」可把输入改写为英文检索词。";
        planBtn.textContent=mode==="smart"?"检索计划":"AI 拆解";
      }
      const hintText=h("p",{class:"small muted",style:{marginTop:"2px"}});
      p.querySelector("h1").nextElementSibling.after(hintText);
      hint();
      // --- filters
      const filters=h("details",{class:"fold card",style:{padding:"10px 14px"}},h("summary",null,"来源、类型与筛选条件"));
      filters.append(h("div",{class:"stack",style:{marginTop:"10px"}},
        h("div",{class:"row",style:{flexWrap:"wrap"}},...providers.map(p=>p.el)),
        h("div",{class:"row",style:{flexWrap:"wrap"}},kind,lang,limit,extended.el),
        h("div",{class:"row",style:{flexWrap:"wrap"}},expand.el,h("span",{class:"small tertiary"},"另查 OpenAlex，必要时用 Semantic Scholar 和 Crossref 补查。")),
        h("div",{class:"row",style:{flexWrap:"wrap"}},hideNotices.el,noReviews.el,h("span",{class:"small tertiary"},"arXiv 需选全部类型。语义规划最多评分 100 篇。")) ,
        h("div",{class:"row"},from,to,author,journal,exclude),
        h("div",{class:"row tight"},cas,jcr,impact,cited,abstracts.el,supplement.el,local.el),
        h("p",{class:"small tertiary"},"检索词发送至勾选的数据库。刊名或 ISSN 任一匹配即可，最多 50 本。扩展检索或超过 100 篇时分页召回，筛选后可能不足。启用摘要补全后，用公开 DOI 向 OpenAlex、Europe PMC 和 Crossref 补查摘要。指标来自 ScholarRill 本地期刊库，年份未核实；设置门槛后排除对应指标缺失项。")));
      const counts=h("div",{class:"row tight small muted",style:{flexWrap:"wrap"}});
      searchCard.append(filters,counts);
      // --- action bar, review, results
      const all=h("input",{type:"checkbox","aria-label":"全选可见结果"});
      const count=h("label",{class:"row tight",style:{cursor:"pointer"}},all,h("span",{class:"medium"},"0 篇匹配结果"),h("span",{class:"tertiary"},"· 已勾选 0 篇"));
      const dest=destPick("入库位置");
      const preview=h("button",{type:"button",class:"btn primary"},"入库预览");
      preview.addEventListener("click",()=>writeFlow("search",S.rows.filter(x=>S.marks.has(id(x))),dest,review,say,result=>{
        S.marks=new Set(S.rows.filter(x=>result.failed.includes(x.doi)).map(id));draw();
      }).catch(e=>say(e.message)));
      const bar=h("div",{class:"row between"},count,h("div",{class:"row"},h("span",{class:"small muted"},"入库至"),dest,preview));
      const review=h("div",{hidden:""});
      const results=h("div",{class:"stack"});
      const examples=h("div",{class:"stack"});
      const sort=U.select("排序",[["composite","智能排序"],["score","相关优先"],["year","最近发表"],["citations","被引优先"],["impact","IF 优先"],["-year","最早发表"]]);
      const secondary=U.select("次级排序",[["","次级排序"],["year","年份 ↓"],["-year","年份 ↑"],["impact","IF ↓"],["citations","被引 ↓"],["score","相关性 ↓"]]);
      for(const control of [sort,secondary])control.addEventListener("change",()=>draw());
      const listHead=h("div",{class:"row between"},h("span",{class:"semibold"},"检索结果"),h("div",{class:"row tight"},sort,secondary));
      const toggle=(key,on)=>{on?S.marks.add(key):S.marks.delete(key);review.hidden=true;draw();};
      function draw(){
        const compare=(a,b,field)=>{
          if(!field)return 0;
          const key=field.replace(/^-/,""),read=p=>key==="impact"?p.metrics?.impact:key==="year"?p.year||null:p[key];
          const x=read(a),y=read(b);
          if(x==null||y==null)return Number(x==null)-Number(y==null);
          return (field.startsWith("-")?1:-1)*(x-y);
        };
        const rows=[...S.rows].sort((a,b)=>compare(a,b,sort.value)||compare(a,b,secondary.value));
        all.checked=rows.length>0&&rows.every(x=>S.marks.has(id(x)));
        count.children[1].textContent=rows.length+" 篇匹配结果";
        count.children[2].textContent="· 已勾选 "+S.marks.size+" 篇";
        preview.textContent="入库预览 ("+S.marks.size+")";
        preview.disabled=!S.marks.size;
        bar.hidden=listHead.hidden=!rows.length;
        examples.hidden=!!rows.length;
        results.replaceChildren();
        for(const x of rows){
          const acts=h("div",{class:"row tight",style:{flex:"none"}});
          if(x.doi||/^W\d+$/.test(x.id))for(const [k,label] of REL.slice(0,2))act(acts,label,()=>citeFrom(x,k));
          if(x.doi)act(acts,"DOI ↗",()=>Zotero.launchURL("https://doi.org/"+x.doi));
          if(x.recordURL)act(acts,"原始记录 ↗",()=>Zotero.launchURL(x.recordURL));
          results.append(paperCard(S,x,toggle,acts));
        }
      }
      all.addEventListener("change",()=>{for(const x of S.rows)all.checked?S.marks.add(id(x)):S.marks.delete(id(x));draw();});
      examples.append(h("h3",null,"输入研究主题，或试试以下检索"));
      const chips=h("div",{class:"row"});
      for(const q of ["hydroxyapatite doping","machine learning interatomic potentials","材料表面吸附的第一性原理计算"]){
        const b=h("button",{type:"button",class:"chip"},q);
        b.addEventListener("click",()=>{query.value=q;query.focus();});
        chips.append(b);
      }
      examples.append(chips);
      const journalBox=h("details",{class:"card fold"},h("summary",null,"检索历史与版本对比"));
      const archive=h("div",{class:"stack",style:{marginTop:"10px"}});
      journalBox.append(archive);
      const trace=h("details",{class:"fold",hidden:""});
      const digest=h("div",{class:"stack",hidden:""});
      const focus=U.input({"aria-label":"统读重点",placeholder:"统读重点，例如比较计算方法、关键结论与不足",style:{flex:"1",minWidth:"180px"}});
      const study=h("div",{class:"card stack",hidden:""});
      const actions=h("div",{class:"row",style:{flexWrap:"wrap"}},focus);
      study.append(actions,h("span",{class:"small tertiary"},"仅分析勾选的 2–20 篇摘要。原句经本地匹配，分析和引文含义需人工核实。"),digest);
      const fields={from,to,author,journal,exclude,kind,lang,limit,cas,jcr,impact,cited};
      const flags={adaptive,expand,extended,hideNotices,noReviews,abstracts,supplement,local};
      const capture=()=>({mode,values:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value])),
        flags:Object.fromEntries(Object.entries(flags).map(([k,v])=>[k,v.i.checked])),sources:providers.filter(x=>x.i.checked).map(x=>x.name)});
      let current=null;
      const storage=()=>Explore.store(win);
      const label=v=>new Date(v.at).toLocaleString()+" · "+U.short(v.topic,38)+" · "+v.rows.length+" 篇";
      function renderStudy(){
        const r=current?.review;
        study.hidden=!current?.rows.length;digest.hidden=!r;digest.replaceChildren();
        if(!r)return;
        const cards=new Map();
        digest.append(h("div",{class:"small muted"},r.model+" · "+r.cards.length+" 篇 · "+(r.sections.length?"已综合":"进度已保留，按原选择继续")+" · "+r.focus));
        for(const section of r.sections){
          const links=h("div",{class:"row tight",style:{flexWrap:"wrap"}});
          for(const n of section.refs)U.button(links,"["+n+"]",()=>{const el=cards.get(n);el.open=true;el.scrollIntoView({block:"center"});},"link xs");
          digest.append(h("div",{class:"inset wrap"},h("strong",null,section.heading),h("p",null,section.text),links));
        }
        if(r.cards.length){
          const grid=h("table",{style:{width:"100%",borderCollapse:"collapse",tableLayout:"fixed",fontSize:"12px"}});
          const addLine=(values,tag)=>grid.append(h("tr",null,values.map(t=>h(tag,{class:"wrap",style:{padding:"8px",verticalAlign:"top",textAlign:"left",borderBottom:"1px solid var(--border)"}},t))));
          addLine(["论文","方法","发现","局限"],"th");
          for(const c of r.cards)addLine(["["+c.n+"] "+U.short(current.rows[c.n-1].title,75),c.method,c.finding,c.limit],"td");
          digest.append(grid);
        }
        for(const c of r.cards){
          const paper=current.rows[c.n-1];
          const card=h("details",{class:"fold wrap"},h("summary",null,"["+c.n+"] "+paper.title),
            h("p",{class:"small muted"},paper.doi||paper.id),h("p",null,"方法 · "+c.method),h("p",null,"发现 · "+c.finding),
            h("p",null,"局限 · "+c.limit),h("blockquote",{class:"inset"},c.quote));
          cards.set(c.n,card);digest.append(card);
        }
        U.button(digest,"导出统读 Markdown",async()=>{
          try{const path=await Notes.exportFile(win,Notes.fileSafe(current.topic)+"-统读.md",Explore.markdown(current));say(path?"已导出 "+path:"已取消导出");}catch(e){say(e.message);}
        },"secondary sm");
      }
      U.button(actions,"开始 / 继续统读",async()=>{
        if(controller||!current)return;
        const selected=new Set(S.marks),v=current,profile=profiles().chat;
        const count=v.rows.filter(x=>selected.has(id(x))&&x.abstract.trim()).length;
        if(count<2||count>20)return say("请勾选 2–20 篇有摘要的论文，缺摘要的记录会跳过。");
        if(!profile)return say("请先配置对话模型。");
        if(!win.confirm("将向 "+profile.base+" 发送 "+count+" 篇题名、摘要和统读重点，跳过 "+(selected.size-count)+" 篇缺摘要记录。最多 "+(count+1)+" 次调用，可能计费。更改选篇、重点或模型会替换本版统读。"))return;
        await locked("search",study,async signal=>{
          try{
            await Explore.review({version:v,selected,model:profile.model,host:new win.URL(profile.base).origin,focus:focus.value.trim()||v.topic,controller:()=>new win.AbortController(),progress:say},
              signal,(turns,sig)=>LR.chat(profile,secrets.chat,turns,sig),async()=>{await storage().save(v);renderStudy();});
            await storage().save(v);
            say("统读完成 · "+count+" 篇，点击编号核对原句");
          }finally{renderStudy();if(journalBox.open)await history();}
        });
      },"primary sm");
      function showTrace(v){
        trace.replaceChildren();trace.hidden=!v;
        if(!v)return;
        trace.append(h("summary",null,"检索记录 · "+label(v)),h("p",{class:"small wrap"},[v.report,...v.warnings].join(" · ")));
        if(!v.rounds.length)trace.append(h("p",{class:"wrap"},v.queries.join(" / ")));
        v.rounds.forEach((r,i)=>trace.append(h("div",{class:"inset wrap"},h("strong",null,"第 "+(i+1)+" 轮 · 入选 "+r.accepted+" 篇"),h("p",null,r.reason),h("p",null,r.queries.join(" / ")),h("p",{class:"small muted"},r.report+" · "+r.coverage.map(c=>c.concept+" "+c.hits).join(" / ")))));
      }
      function restore(v){
        if(controller)return;
        current=v;query.value=v.topic;mode=v.conditions.mode;modes.select(mode,true);hint();
        for(const [k,field] of Object.entries(fields))field.value=v.conditions.values[k];
        for(const [k,box] of Object.entries(flags))box.i.checked=v.conditions.flags[k];
        for(const x of providers)x.i.checked=v.conditions.sources.includes(x.name);
        S.plan=v.plan?JSON.parse(JSON.stringify(v.plan)):null;S.edited=!!S.plan;
        S.rows=v.rows;S.marks.clear();focus.value=v.review?.focus||"";
        for(const n of v.review?.numbers||[])S.marks.add(id(v.rows[n-1]));
        review.hidden=true;counts.replaceChildren();editor.open=false;renderPlan();renderEditor();draw();
        showTrace(v);renderStudy();journalBox.open=false;say("已恢复 "+label(v)+"。点击开始检索可生成新版本。");
      }
      async function history(){
        try{
          const versions=await storage().load();
          archive.replaceChildren();
          if(!versions.length){archive.append("暂无检索记录");return;}
          const options=versions.map(v=>[v.id,label(v)]);
          const recent=U.select("查看版本",options,versions[0].id),prior=U.select("对比基线",options,versions[1]?.id||versions[0].id);
          const pick=field=>versions.find(v=>v.id===field.value);
          const line=h("div",{class:"row",style:{flexWrap:"wrap"}},recent);
          const baseline=h("div",{class:"row",style:{flexWrap:"wrap"}},prior);
          const diff=h("div",{class:"stack"});
          U.button(line,"恢复版本",()=>restore(pick(recent)),"primary sm");
          U.button(line,"删除此版本",async()=>{
            if(controller)return;
            const v=pick(recent);
            if(!win.confirm("删除此版本的本机记录及统读？\n"+label(v)))return;
            try{await storage().remove(v.id);if(current?.id===v.id){current=null;showTrace(null);renderStudy();}await history();}catch(e){say(e.message);}
          },"ghost sm");
          U.button(baseline,"对比版本",()=>{
            const a=pick(prior),b=pick(recent);
            if(a===b){diff.replaceChildren("请选择两个不同版本");return;}
            const d=Explore.compare(a,b);
            diff.replaceChildren(h("strong",null,"新增 "+d.added.length+" · 移出 "+d.removed.length+" · 共有 "+d.shared.length),
              h("div",{class:"small wrap"},"基线 → 查看版本，按检索原始排名对比。移出仅表示本次未返回。"),
              h("p",{class:"small wrap"},a.queries.join(" / ")+" → "+b.queries.join(" / ")));
            const describe=v=>{
              const c=v.conditions,out={"检索方式":c.mode==="smart"?"语义规划":"关键词直查","数据库":c.sources.join(" + ")};
              for(const [key,el] of Object.entries(fields)){
                const value=c.values[key];
                out[el.getAttribute("aria-label")]=el.options?[...el.options].find(x=>x.value===value)?.textContent||value:value||"不限";
              }
              for(const [key,el] of Object.entries(flags))out[el.el.textContent]=c.flags[key]?"开":"关";
              return out;
            };
            const left=describe(a),right=describe(b);
            for(const k of Object.keys(left))if(left[k]!==right[k])diff.append(h("div",{class:"small wrap"},k+" · "+left[k]+" → "+right[k]));
            if(a.warnings.length||b.warnings.length)diff.append(h("div",{class:"small amber"},"部分请求未完成，版本差异可能受限流或来源缺失影响。"));
            for(const [name,items] of [["新增",d.added],["移出",d.removed],["共有",d.shared]]){
              const section=h("details",{class:"fold"},h("summary",null,name+" "+items.length));
              for(const x of items)section.append(h("p",{class:"wrap"},(x.p?x.from+" → "+x.to+" · ":"")+(x.p||x).title));
              diff.append(section);
            }
          },"secondary sm");
          for(const field of [prior,recent]){field.style.cssText="flex:1;min-width:160px";field.addEventListener("change",()=>diff.replaceChildren());}
          archive.append(h("span",{class:"small muted"},"查看版本 · 本机最多 30 版，包含检索条件、结果和统读"),line,h("span",{class:"small muted"},"对比基线"),baseline,diff);
        }catch(e){archive.replaceChildren("历史读取失败 · "+e.message);}
      }
      journalBox.addEventListener("toggle",()=>{if(journalBox.open)history();});
      p.append(searchCard,journalBox,trace,bar,review,study,examples,listHead,results);
      async function run(){
        say("");
        const [f,t,a,j,ex]=[from,to,author,journal,exclude].map(n=>n.value.trim());
        if(!query.value.trim())return say("请填写关键词或 DOI。");
        if([f,t].some(x=>x&&!/^\d{4}$/.test(x))||(f&&t&&+f>+t))return say("请核对年份范围。");
        if(!impact.validity.valid||!cited.validity.valid)return say("请检查最低影响因子及最低被引次数。");
        const rule={cas:+cas.value,jcr:+jcr.value,impact:+impact.value,citations:+cited.value,abstract:abstracts.i.checked};
        if(!local.i.checked&&(rule.cas||rule.jcr||rule.impact))return say("请先启用本机期刊指标或取消分区和 IF 门槛。");
        const sources=providers.filter(x=>x.i.checked).map(x=>x.name);
        if(!sources.length)return say("请在来源中至少选择一个数据库。");
        if(j.split(/[;；]/).filter(x=>x.trim()).length>50)return say("最多指定 50 本期刊。");
        if(sources.length===1&&sources[0]==="arXiv"&&(j||kind.value==="papers"||Discover.valid(Discover.doi(query.value))))return say("arXiv 请使用关键词、全部类型，并清空期刊范围。");
        const smart=mode==="smart"&&!Discover.valid(Discover.doi(query.value));
        const profile=profiles().chat;
        if(smart&&!profile)return say("请在偏好设置中配置对话服务，或切换关键词直查。");
        if(S.plan&&S.plan.topic!==query.value.trim()){S.plan=null;S.edited=false;renderPlan();}
        return locked("search",searchCard,async signal=>{
          const conditions=capture();
          current=null;showTrace(null);renderStudy();journalBox.open=false;focus.value="";
          S.rows=[];S.marks.clear();review.hidden=true;draw();
          say("正在检索…");
          counts.replaceChildren();
          const total=new Map(sources.map(name=>[name,0]));
          const onHits=(name,n)=>{
            if(closed||signal.aborted)return;
            total.set(name,(total.get(name)||0)+n);
            counts.replaceChildren(h("span",null,"合并前"),...[...total].map(([k,v])=>U.pill(k+" "+v)));
          };
          const opts={q:query.value,adaptive:smart&&adaptive.i.checked,expand:expand.i.checked,onHits,plan:S.edited?S.plan:null,onPlan:v=>{if(S.edited)return;S.plan={...v,topic:query.value.trim()};renderPlan();},
            quality:rule,enrich:supplement.i.checked,metrics:local.i.checked?(papers,sig)=>Quality.local(papers,win,sig):null,
            limit:+limit.value,from:+f,to:+t,author:a,journal:j,exclude:ex,lang:lang.value,papers:kind.value==="papers",sources,parser:()=>new win.DOMParser(),extended:extended.i.checked||+limit.value>100,hideNotices:hideNotices.i.checked,noReviews:noReviews.i.checked,controller:()=>new win.AbortController()};
          const progress=t=>say(t);
          const data=smart?await Smart.run(opts,signal,progress,(turns,sig)=>LR.chat(profile,secrets.chat,turns,sig)):await Discover.run({...opts,limit:opts.extended?1800:600},signal,progress);
          if(!smart){
            if(opts.metrics)await opts.metrics(data.rows,signal);
            const warnings=new Set(data.warnings);
            const added=opts.enrich?await Discover.enrich(data.rows,opts,signal,warnings,progress):0;
            data.warnings=[...warnings];
            data.rows=data.rows.filter(x=>!x.retracted&&Quality.accepts(x,rule)&&!(ex&&ex.split(/[,，]/).some(v=>v.trim()&&x.abstract.toLowerCase().includes(v.trim().toLowerCase()))));
            for(const x of data.rows)x.composite=x.score+Quality.weight(x);
            data.rows.sort((a,b)=>b.composite-a.composite);
            data.rows=data.rows.slice(0,opts.limit);
            data.report="补全摘要 "+added+" 篇";
          }
          if(closed||signal.aborted)return;
          if(!data.rows.length&&(rule.cas||rule.jcr||rule.impact||rule.abstract||rule.citations))data.warnings.push("可放宽筛选门槛，缺少对应指标的期刊不会通过硬筛选");
          S.rows=data.rows;
          current=Explore.snapshot(opts.q,conditions,smart?S.plan:null,data);
          showTrace(current);renderStudy();
          try{await storage().save(current);if(journalBox.open)await history();}catch(e){data.warnings.push("本版未保存 · "+e.message);}
          editor.open=false;
          say((data.rows.length?"已返回 "+data.rows.length+" 篇":"无可显示的候选")+(data.report?" · "+data.report:"")+(data.warnings.length?"　部分请求未完成 · "+data.warnings.join("，"):""));
          draw();
        });
      }
      async function plan(){
        say("");
        const profile=profiles().chat;
        if(!profile||!query.value.trim())return say("请先在偏好设置配置对话服务，并输入研究问题。");
        if(mode!=="smart")return locked("search",searchCard,async signal=>{
          say("正在改写检索词…");
          const timer=win.setTimeout(()=>controller?.abort(),60000);
          try{
            const raw=await LR.chat(profile,secrets.chat,[{role:"system",content:Templates.get("rewrite")},{role:"user",content:query.value}],signal);
            const obj=Paper.parseJSON(raw.slice(raw.indexOf("{"),raw.lastIndexOf("}")+1),"未获得可用检索词");
            if(typeof obj.keywords!=="string"||!obj.keywords.trim())throw Error("未获得可用检索词");
            const prior=query.value;
            query.value=obj.keywords;
            if(obj.from)from.value=obj.from;
            if(obj.to)to.value=obj.to;
            if(obj.exclude)exclude.value=obj.exclude;
            filters.open=true;
            say("原始问题 · "+prior+"　请核对检索词及条件后开始检索。");
          }finally{win.clearTimeout(timer);}
        });
        return locked("search",searchCard,async signal=>{
          say("正在生成检索计划，尚未检索…");
          const v=await Smart.run({planOnly:true,q:query.value,controller:()=>new win.AbortController()},signal,t=>say(t),(turns,sig)=>LR.chat(profile,secrets.chat,turns,sig));
          if(closed)return;
          S.plan={...v,topic:query.value.trim()};S.edited=true;
          from.value=v.from||from.value;to.value=v.to||to.value;exclude.value=v.exclude.join(", ");
          renderPlan();editor.open=true;renderEditor();
          say("已生成检索计划。可修改胶囊，或直接开始检索。");
        });
      }
      renderPlan();draw();
      return {page:p,draw,query};
    }
    // ================= references and citations
    function buildCite(){
      const dest=destPick("入库位置");
      const seedType=U.select("种子来源",[["auto","主题或 DOI"],["library","文库选中条目"],["checked","速搜勾选结果"]]);
      const rounds=U.select("扩展轮数",[[1,"扩展 1 轮"],[2,"最多 2 轮"],[3,"最多 3 轮"]]);
      const goBtn=h("button",{type:"button",class:"btn primary"},"开始发现");
      goBtn.addEventListener("click",()=>{C.seed=null;run();});
      const start=h("div",{class:"card",style:{padding:"14px",display:"flex",flexDirection:"column",gap:"10px"}},
        h("div",{class:"row"},seedType,rounds,h("span",{class:"grow"}),goBtn),
        h("p",{class:"small muted"},"从一篇种子文献出发：参考文献是它引用过的论文，施引文献是引用它的论文，关联来自 OpenAlex related_works。"));
      const p=page("cite","参考与施引文献一键入库","已自动预选未入库文献；已存在 DOI 仅补充至目标分类，不覆盖原有笔记。",start);
      const {say}=pages.cite;
      const seedLine=h("span",{class:"small muted ellipsis grow"});
      const segBox=h("div",{class:"row tight","data-live":""});
      const kpi=h("div",{class:"card",style:{padding:"14px"},hidden:""});
      const review=h("div",{hidden:""});
      const list=h("div",{class:"stack"});
      const count=h("span",{class:"medium"});
      const write=h("button",{type:"button",class:"btn primary"},"一键写入未入库");
      const bar=h("div",{class:"row between"},count,h("div",{class:"row"},dest,write));
      let query=null,next={};
      const more=h("button",{type:"button",class:"btn secondary",hidden:""},"加载更多");
      more.addEventListener("click",()=>run(true));
      p.append(h("div",{class:"row between top"},seedLine,segBox),kpi,bar,review,list,more);
      write.addEventListener("click",()=>{
        const rows=C.rows.filter(x=>!x.inLibrary&&!x.blocked&&x.links.includes(C.tab));
        writeFlow("cite",rows,dest,review,say,()=>{C.marks.clear();draw();}).catch(e=>say(e.message));
      });
      let seg=null;
      function draw(){
        more.hidden=!next[C.tab]||!query;
        const n=k=>C.rows.filter(x=>x.links.includes(k)).length;
        seg?.remove();
        seg=U.seg(REL.map(([k,label])=>[k,label+" ("+n(k)+")"]),C.tab,k=>{C.tab=k;draw();});
        segBox.append(seg);
        seedLine.textContent=C.seed?(C.seed.title||C.seed.doi)+(C.seed.year?" ("+C.seed.year+")":"")+(C.seed.doi?" · "+C.seed.doi:""):"尚未选择种子文献。在速搜结果点「参考文献」，或在上方选择种子来源。";
        const shown=C.rows.filter(x=>x.links.includes(C.tab));
        kpi.hidden=bar.hidden=!C.rows.length;
        count.textContent=shown.length+" 篇 · 已入库 "+shown.filter(x=>x.inLibrary).length;
        list.replaceChildren();
        for(const x of shown)list.append(paperCard(C,x,(key,on)=>{on?C.marks.add(key):C.marks.delete(key);},
          h("div",{class:"row tight",style:{flex:"none"}},h("button",{type:"button",class:"btn secondary xs",onclick:()=>citeFrom(x,C.tab)},"换为种子"))));
        if(C.rows.length&&!shown.length)list.append(h("p",{class:"small muted"},"这个方向没有结果。"));
        updateKpi();
      }
      async function updateKpi(){
        if(!C.rows.length)return;
        const target=dest.value,list=await Intake.preview(C.rows,target);
        if(closed||target!==dest.value)return;
        const skip=list.filter(x=>x.blocked),old=list.filter(x=>x.item&&!x.blocked);
        const cell=(v,label,cls)=>h("div",{class:"kpi"},h("b",{class:cls},String(v)),h("div",{class:"small muted"},label));
        kpi.replaceChildren(h("div",{class:"row between top",style:{gap:"14px"}},h("div",{class:"stack",style:{gap:"4px",flex:"1",minWidth:"0"}},
          h("div",{class:"semibold"},"入库预检摘要 · "+(dest.selectedOptions[0]?.textContent||"我的文库")),
          h("p",{class:"small muted"},"新建题录、补分类与待核对的数量按全部三个方向统计。")),
          h("div",{class:"grid3",style:{flex:"1 1 300px"}},cell(list.length-skip.length-old.length,"新建题录","accent"),cell(old.length,"已有条目补分类","blue"),cell(skip.length,"无标识符留待核对","amber"))));
      }
      dest.addEventListener("change",updateKpi);
      async function run(append=false){
        say("");
        return locked("cite",p,async signal=>{
          const tab=C.tab;
          review.hidden=true;
          if(!append){next={};C.rows=[];C.marks.clear();draw();
          const checked=S.rows.filter(x=>S.marks.has(id(x))).map(x=>({title:x.title,doi:x.doi||undefined,id:/^W\d+$/.test(x.id)?x.id:undefined}));
          const picked=seedType.value==="checked"?checked:seedType.value==="library"?win.ZoteroPane.getSelectedItems().filter(x=>x.isRegularItem()).map(x=>({title:x.getField("title"),doi:Discover.doi(x.getField("DOI"))})).filter(x=>Discover.valid(x.doi)):[];
          const topic=Discover.valid(Discover.doi(searchUI?.query.value||""))?searchUI.query.value.trim():"";
          if(!C.seed&&!picked.length&&!topic)return say("请先选择种子文献，或在文库选中条目后选择「文库选中条目」。");
          if(picked.length>3)return say("最多选 3 篇种子。");
          say("正在扩展引文…");
          query={q:C.seed?.doi||topic,deep:true,seeds:C.seed?[C.seed]:picked,rounds:+rounds.value,limit:40,paged:true,papers:true,controller:()=>new win.AbortController()};
          }
          const page=append?next[tab]:1;
          const data=await Discover.run({...query,page,...(append?{direction:tab,rounds:1}:{})},signal,t=>say(t));
          if(closed||signal.aborted)return;
          if(append&&(!data.warnings.length||data.rows.length))delete next[tab];
          for(const rel of data.more||[])next[rel]=page+1;
          C.rows=Discover.merge([...C.rows,...data.rows]);
          try{await Quality.local(C.rows,win,signal);}catch{}
          say("共 "+C.rows.length+" 篇"+(data.warnings.length?"　部分请求未完成 · "+data.warnings.join("，"):""));
          draw();
        });
      }
      draw();
      return {page:p,run,draw};
    }
    // ================= daily & weekly digest (P1)
    const D={period:"today",report:null,marks:new Set(),journal:"",ruleId:"",tier:"all",cap:"20"};
    function buildDigest(){
      const dest=destPick("入库目标分类");
      const periodSeg=U.seg([["today","今日精选"],["week","本周精选"]],D.period,k=>{D.period=k;D.marks.clear();runScan();});
      const scanBtn=U.button(null,"同步并筛选",()=>runScan(),"primary sm","refresh");
      const exportBtn=U.button(null,"导出简报 .md",async()=>{
        if(!D.report)return say("请先点击「同步并筛选」生成精选结果");
        try{
          const md=Digest.toMarkdown(D.report);
          const tag=D.report.period==="week"?"每周简报":"每日精选";
          const path=await Notes.exportFile(win,"ScholarRill-"+tag+"-"+Notes.fileSafe(D.report.range?.label||"digest")+".md",md);
          say(path?"已导出 "+path:"已取消导出");
        }catch(e){say(e.message);}
      },"secondary sm","file");
      const right=h("div",{class:"row tight","data-live":""},periodSeg,scanBtn,exportBtn);
      const p=page("digest","每日 / 每周精选","按 Zotero 已订阅期刊的本地到达时间筛选今日与本周新论文；区分发表日期与订阅到达日期，不修改原订阅未读状态。",right);
      const {say}=pages.digest;

      const onboarding=h("div",{class:"card stack",style:{padding:"14px"},hidden:""});
      const ruleStrip=h("div",{class:"row between",style:{flexWrap:"wrap",gap:"8px"},hidden:""});
      const kpiGrid=h("div",{style:{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:"10px"}});

      const capSelect=U.select("单次评分上限",[[10,"每次最多 10 篇"],[20,"每次最多 20 篇"],[40,"每次最多 40 篇"],[60,"每次最多 60 篇"]],D.cap);
      capSelect.addEventListener("change",()=>{D.cap=capSelect.value;});
      const enrichBtn=U.button(null,"补全缺失/截断摘要",()=>runEnrich(),"secondary sm","file");
      const aiBtn=U.button(null,"AI 二次排序",()=>runAI(),"primary sm","sparkle");
      const aiBar=h("div",{class:"card row between",style:{padding:"12px 14px",gap:"12px"}},
        h("div",{class:"stack",style:{gap:"2px",flex:"1",minWidth:"220px"}},
          h("div",{class:"semibold"},"摘要补全与可选 AI 二次排序（显式触发 · 本地缓存 · 断点续跑）"),
          h("p",{class:"small muted"},"可按公开 DOI 从 OpenAlex / Europe PMC / Crossref 补全缺失或疑似截断的 RSS 摘要（不覆盖完整摘要）。AI 评分仅在点击按钮后发送标题与摘要；缺摘要条目仍封顶 7.0 分。")),
        h("div",{class:"row tight",style:{flexWrap:"wrap"}},enrichBtn,capSelect,aiBtn));

      const journalPick=U.select("按期刊过滤",[["","全部期刊"]]);
      const rulePick=U.select("按主题过滤",[["","全部主题规则"]]);
      const tierPick=U.select("按重要性过滤",[["all","全部入选（不含忽略）"],["high","重点必读"],["verify","待核查（缺摘要）"],["later","稍后读"],["unread","仅未读"],["ignored","已忽略"]],D.tier);
      for(const [ctrl,prop] of [[journalPick,"journal"],[rulePick,"ruleId"],[tierPick,"tier"]]){
        ctrl.addEventListener("change",()=>{D[prop]=ctrl.value;draw();});
      }
      const allBox=h("input",{type:"checkbox","aria-label":"全选当前精选"});
      const countText=h("span",{class:"medium"},"0 篇入选");
      const markText=h("span",{class:"tertiary"},"· 已勾选 0 篇");
      const importBtn=U.button(null,"批量入库预览",()=>{
        const chosen=visibleItems().filter(x=>D.marks.has(Watch.itemKey(x)));
        writeFlow("digest",chosen,dest,review,say,res=>{
          for(const x of chosen)if(!res.failed.includes(x.doi))x.inLibrary=true;
          D.marks=new Set(chosen.filter(x=>res.failed.includes(x.doi)).map(Watch.itemKey));
          draw();
        }).catch(e=>say(e.message));
      },"primary sm");
      const filterBar=h("div",{class:"card stack",style:{padding:"12px 14px",gap:"10px"},"data-live":""},
        h("div",{class:"row",style:{flexWrap:"wrap"}},journalPick,rulePick,tierPick,h("span",{class:"small tertiary",style:{marginLeft:"auto"}})),
        h("div",{class:"row between",style:{flexWrap:"wrap"}},
          h("label",{class:"row tight",style:{cursor:"pointer"}},allBox,countText,markText),
          h("div",{class:"row tight"},h("span",{class:"small muted"},"导入分类"),dest,importBtn)));
      const rangeInfo=filterBar.firstElementChild.lastElementChild;
      const review=h("div",{hidden:""});
      const list=h("div",{class:"stack"});
      p.append(onboarding,ruleStrip,kpiGrid,aiBar,filterBar,review,list);

      function renderOnboarding(){
        let feeds=[];try{feeds=Watch.feeds();}catch{}
        onboarding.replaceChildren();
        const qSource=U.select("快速订阅来源",[["*","全部订阅（"+feeds.length+" · 新订阅自动参与）"],...feeds.map(f=>[f.id,f.name])]);
        const qTopic=U.input({"aria-label":"快速研究方向",placeholder:"研究方向名称（支持中文，如 Mg掺杂羟基磷灰石第一性原理）",style:{flex:"1",minWidth:"220px"}});
        const qReq=U.input({"aria-label":"快速必需概念",placeholder:"必需概念组（逗号同义词，分号同时满足），如 hydroxyapatite, HAP; Mg, magnesium, doped, doping"});
        const qOpt=U.input({"aria-label":"快速可选概念",placeholder:"可选加分词（逗号分隔），如 first-principles, DFT, VASP, surface"});
        const qExc=U.input({"aria-label":"快速排除词",placeholder:"排除词（可选，逗号分隔），如 clinical trial, dental implant review"});
        const genBtn=U.button(null,"AI 生成英文词组",async()=>{
          if(!qTopic.value.trim())return say("请先输入研究方向");
          if(!win.confirm("仅向当前对话模型发送研究方向文字，生成可编辑的英文必需词、可选词与排除词，不会发送订阅条目。继续吗？"))return;
          genBtn.disabled=true;
          try{
            const res=await Digest.expandTopic(qTopic.value,win);
            qReq.value=res.keywordsText;
            qOpt.value=res.optionalText;
            qExc.value=res.excludeText;
            say("已生成英文筛选词组，可按需增删后保存。");
          }catch(e){say(e.message);}finally{genBtn.disabled=false;}
        },"secondary sm","sparkle");
        const createBtn=U.button(null,"保存规则并筛选",()=>{
          try{
            if(!feeds.length)throw Error("请先在 Zotero 中添加至少一个期刊 RSS 订阅");
            const r=Watch.make("feed",qTopic.value.trim(),D.period==="week"?7:1);
            r.feed=qSource.value;
            r.name=qSource.selectedOptions[0]?.textContent||"全部订阅";
            r.filter=qReq.value.trim();
            r.groups=Watch.parseFilter(r.filter);
            if(!r.groups.length)throw Error("请填写必需概念组，或点击「AI 生成英文词组」");
            r.optional=Digest.parseTerms(qOpt.value);
            r.exclude=Digest.parseTerms(qExc.value);
            r.clock="08:00";
            Watch.add(r);
            runScan();
          }catch(e){say(e.message);}
        },"primary sm");
        onboarding.append(
          h("div",{class:"row between"},
            h("div",{class:"semibold"},"配置首条 Zotero 期刊订阅精选规则"),
            U.button(null,"前往追踪收件箱管理规则 →",()=>go("inbox"),"link sm")),
          h("p",{class:"small muted"},feeds.length?"检测到 "+feeds.length+" 个 Zotero 原生期刊订阅。选择「全部订阅」后，未来在 Zotero 新增的期刊订阅也会自动纳入筛选。":"当前 Zotero 中尚无期刊 RSS 订阅，请先在 Zotero 左栏新建期刊订阅。"),
          h("div",{class:"row",style:{flexWrap:"wrap"}},qSource,qTopic,genBtn),
          qReq,qOpt,qExc,
          h("div",{class:"row end"},createBtn)
        );
      }

      function visibleItems(){
        if(!D.report?.items)return [];
        return D.report.items.filter(x=>{
          if(D.tier==="ignored"){if(x.srState!=="ignored")return false;}
          else if(x.srState==="ignored")return false;
          if(D.tier==="high"&&(x.tier!=="high"||x.needsVerify))return false;
          if(D.tier==="verify"&&!x.needsVerify)return false;
          if(D.tier==="later"&&x.srState!=="later")return false;
          if(D.tier==="unread"&&x.srState!=="new")return false;
          if(D.journal){
            const jMatch=x.journal===D.journal||(x.feedNames||[]).includes(D.journal)||x.feedName===D.journal;
            if(!jMatch)return false;
          }
          if(D.ruleId&&!(x.matchedRules||[]).some(m=>m.id===D.ruleId))return false;
          return true;
        });
      }

      allBox.addEventListener("change",()=>{
        for(const x of visibleItems()){
          const k=Watch.itemKey(x);
          allBox.checked?D.marks.add(k):D.marks.delete(k);
        }
        draw();
      });

      function digestCard(x){
        const k=Watch.itemKey(x);
        const card=h("article",{class:"card paper"});
        const check=h("input",{type:"checkbox","aria-label":"勾选 "+x.title});
        check.checked=D.marks.has(k);
        check.style.marginTop="3px";
        check.addEventListener("change",()=>{check.checked?D.marks.add(k):D.marks.delete(k);review.hidden=true;drawCounts();});

        const badges=h("div",{class:"row tight"});
        if(x.srState==="new")badges.append(h("span",{class:"dot",title:"未读"}));
        if(x.needsVerify)badges.append(U.pill("待核查 · 缺摘要","amber"));
        else if(x.truncatedAbstract)badges.append(U.pill("摘要疑似截断","amber"));
        else if(x.tier==="high")badges.append(U.pill("重点必读","accent"));
        else if(x.tier==="medium")badges.append(U.pill("相关推荐","blue"));
        if(x.abstractSource)badges.append(U.pill("摘要补全 · "+x.abstractSource,"blue"));
        if(x.srState==="later")badges.append(U.pill("稍后读","blue"));
        if(x.inLibrary)badges.append(U.pill("库内已有",""));
        if((x.feedNames||[]).length>1)badges.append(U.pill("合并 "+x.feedNames.length+" 个订阅源","accent"));

        const scoreVal=Number.isFinite(x.aiScore)?"AI "+x.aiScore:"本地 "+x.localScore;
        const scorePill=U.pill(scoreVal,"score");
        if(x.scoreBreakdown){
          scorePill.title="综合分 "+x.scoreBreakdown.final+" = 0.70×相关 "+x.scoreBreakdown.relevance+" + 0.20×新鲜度 "+x.scoreBreakdown.freshness+" + 0.10×期刊 "+x.scoreBreakdown.journal;
        }
        const titleBox=h("div",{class:"grow",style:{minWidth:"0"}},
          badges.childNodes.length?h("div",{style:{marginBottom:"4px"}},badges):null,
          h("h3",{class:"wrap"},x.title),
          x.zh?h("p",{class:"lead",style:{marginTop:"4px",color:"var(--text)"}},x.zh):
            (x.noAbstract?h("p",{class:"small amber",style:{marginTop:"4px"}},"原订阅未返回摘要，仅凭标题命中，可点击上方「补全缺失/截断摘要」。"):""));
        const scoreCol=h("div",{class:"stack sm",style:{alignItems:"flex-end",flex:"none"}},scorePill,
          Number.isFinite(x.finalScore)?U.pill("综合 "+x.finalScore,"metric"):"");
        card.append(h("div",{class:"row top",style:{gap:"12px"}},check,titleBox,scoreCol));

        const meta=h("div",{class:"row tight",style:{paddingLeft:"24px",flexWrap:"wrap"}});
        if(x.journal)meta.append(h("span",{class:"medium"},x.journal));
        const m=x.metrics;
        if(m?.cas)meta.append(U.pill("中科院 "+m.cas+"区"+(m.top?" Top":""),"accent"));
        if(m?.jcr)meta.append(U.pill("JCR Q"+m.jcr,"blue"));
        if(m?.impact!=null)meta.append(U.pill("IF "+m.impact,"metric"));
        meta.append(
          U.pill("发表 "+(x.pubDate||x.year||"未标注"),""),
          U.pill("到达 "+(x.arrivedDay||x.date||"未知"),""),
          h("span",{class:"small tertiary"},"来源 · "+((x.feedNames||[]).join(" + ")||x.feedName||x.source||"Zotero 订阅"))
        );
        card.append(meta);

        const whyParts=[];
        if(x.method)whyParts.push("方法："+x.method);
        if(x.why)whyParts.push("依据："+x.why);
        if(x.matchedRules?.length)whyParts.push("规则："+x.matchedRules.map(r=>r.label).join("、"));
        if(x.reqHits?.length)whyParts.push("必需词："+x.reqHits.join(" + "));
        if(x.optionalHits?.length)whyParts.push("加分词："+x.optionalHits.join(" + "));
        if(x.verifyReason&&!x.why)whyParts.push(x.verifyReason);

        const actions=h("div",{class:"row tight",style:{flex:"none",flexWrap:"wrap"}});
        if(x.feedRefs?.length)act(actions,"打开原订阅",()=>{
          const res=Watch.openFeedItem(win,x);
          if(res.opened==="url")say("原订阅条目已不在本地缓存，已在浏览器打开原文链接");
        });
        act(actions,x.srState==="later"?"取消稍后读":"稍后读",()=>{Digest.setState(x,x.srState==="later"?"new":"later");draw();});
        act(actions,x.srState==="read"?"标为未读":"标为已读",()=>{Digest.setState(x,x.srState==="read"?"new":"read");draw();});
        act(actions,x.srState==="ignored"?"恢复显示":"忽略",()=>{Digest.setState(x,x.srState==="ignored"?"new":"ignored");D.marks.delete(k);draw();});
        if(x.doi)act(actions,"入库预览",()=>{
          writeFlow("digest",[x],dest,review,say,res=>{if(!res.failed.includes(x.doi))x.inLibrary=true;draw();}).catch(e=>say(e.message));
        },"primary xs");
        if(x.doi)act(actions,"DOI ↗",()=>Zotero.launchURL("https://doi.org/"+x.doi));
        else if(/^https?:\/\//i.test(x.recordURL||""))act(actions,"原文 ↗",()=>Zotero.launchURL(x.recordURL));

        card.append(h("div",{class:"row between top",style:{paddingLeft:"24px",gap:"10px"}},
          h("div",{class:"inset small muted grow",style:{flex:"1 1 260px"}},whyParts.join("  ·  ")||"本地概念匹配入选"),
          actions));

        if(x.abstract){
          card.append(h("p",{class:"small muted wrap",style:{paddingLeft:"24px",lineHeight:"1.6"}},U.short(x.abstract,260)));
        }
        const more=h("details",{class:"fold",style:{paddingLeft:"24px"}},h("summary",null,"完整摘要与题录"));
        more.append(
          h("p",{class:"small muted wrap",style:{marginTop:"6px"}},x.abstract||"原订阅未提供摘要（待核查，未编造摘要）"),
          h("p",{class:"small tertiary",style:{marginTop:"4px"}},[(x.authors||[]).join(", "),x.abstractSource?"摘要来源 "+x.abstractSource:"",x.doi?"DOI "+x.doi:"",x.recordURL||""].filter(Boolean).join("  ·  "))
        );
        card.append(more);
        return card;
      }

      function drawCounts(){
        const shown=visibleItems();
        allBox.checked=shown.length>0&&shown.every(x=>D.marks.has(Watch.itemKey(x)));
        countText.textContent="当前显示 "+shown.length+" 篇";
        markText.textContent="· 已勾选 "+D.marks.size+" 篇";
        importBtn.textContent="批量入库预览 ("+D.marks.size+")";
        importBtn.disabled=!D.marks.size;
      }

      function draw(){
        const rep=D.report;
        const hasRules=rep?!rep.noRules:Watch.read().rules.some(r=>r.enabled&&r.kind==="feed");
        onboarding.hidden=hasRules;
        if(!hasRules)renderOnboarding();
        ruleStrip.hidden=!hasRules;
        aiBar.hidden=filterBar.hidden=!hasRules;
        if(rep?.rules?.length){
          ruleStrip.replaceChildren(
            h("div",{class:"row tight",style:{flexWrap:"wrap"}},
              h("span",{class:"small muted"},"当前启用规则："),
              ...rep.rules.map(r=>U.pill(r.value+"（"+(r.feed==="*"?"全部订阅":(r.name||"单刊"))+"）","accent"))),
            U.button(null,"编辑筛选规则 →",()=>go("inbox"),"link sm")
          );
        }
        const f=rep?.funnel||{rawArrived:0,arrived:0,duplicates:0,filteredOut:0,selected:0,noAbstract:0,totalNoAbstract:0,inLibrary:0,arrivedInLibrary:0};
        const cell=(val,title,sub,cls="")=>h("div",{class:"kpi"},h("b",{class:cls},String(val)),h("div",{class:"small medium"},title),h("div",{class:"small tertiary"},sub));
        kpiGrid.replaceChildren(
          cell(f.arrived,"本周期到达","原始 "+f.rawArrived+" 条",""),
          cell(f.duplicates,"跨源重复合并","同 DOI / 规范链接",""),
          cell(f.filteredOut,"条件筛掉","不符必需词或已排除",""),
          cell(f.selected,"入选精选","符合研究方向","accent"),
          cell(f.noAbstract,"缺摘要待核查","本周期共缺 "+f.totalNoAbstract+" 篇","amber"),
          cell(f.inLibrary,"入选已入库","到达中共 "+f.arrivedInLibrary+" 篇","blue")
        );
        rangeInfo.textContent=rep?.range?"到达窗口："+rep.range.label:"";

        // Refresh filter options while preserving active selection
        const journals=[...new Set((rep?.items||[]).flatMap(x=>[x.journal,...(x.feedNames||[])]).filter(Boolean))];
        const prevJ=D.journal;
        journalPick.replaceChildren(h("option",{value:""},"全部期刊 / 订阅源"),...journals.map(j=>h("option",{value:j},j)));
        journalPick.value=journals.includes(prevJ)?prevJ:"";D.journal=journalPick.value;

        const rules=rep?.rules||[];
        const prevR=D.ruleId;
        rulePick.replaceChildren(h("option",{value:""},"全部主题规则"),...rules.map(r=>h("option",{value:r.id},r.value)));
        rulePick.value=rules.some(r=>r.id===prevR)?prevR:"";D.ruleId=rulePick.value;

        list.replaceChildren();
        const shown=visibleItems();
        drawCounts();
        if(hasRules&&!shown.length){
          list.append(h("p",{class:"small muted"},rep?(rep.items.length?"当前过滤条件下没有条目，可切换上方过滤项查看。":"本周期到达 "+f.arrived+" 篇，经筛选后暂无入选论文。"):"正在加载订阅数据…"));
        }
        for(const x of shown)list.append(digestCard(x));
      }

      async function runScan(){
        say("");
        review.hidden=true;
        return locked("digest",p,async signal=>{
          say("正在扫描 Zotero 订阅并执行本地概念粗筛…");
          D.report=await Digest.scan(win,{period:D.period},signal);
          if(closed||signal.aborted)return;
          const validKeys=new Set((D.report.items||[]).map(Watch.itemKey));
          D.marks=new Set([...D.marks].filter(k=>validKeys.has(k)));
          draw();
          if(D.report.noRules)say("尚未启用「Zotero 已订阅期刊」筛选规则，请在下方快速创建或在追踪收件箱中添加。");
          else say((D.period==="week"?"本周精选":"今日精选")+"扫描完成 · 到达 "+D.report.funnel.arrived+" 篇（合并重复 "+D.report.funnel.duplicates+" 条），入选 "+D.report.funnel.selected+" 篇"+(D.report.warnings.length?"　提示："+D.report.warnings.join("；"):""));
        });
      }

      async function runEnrich(){
        say("");
        if(!D.report?.items?.length)return say("当前没有可补全的入选论文，请先同步并筛选。");
        const need=D.report.items.filter(x=>!x.retracted&&(!Watch.stripHTML(x.abstract||"")||Discover.isTruncatedAbstract(x.abstract))&&x.doi);
        if(!need.length)return say("当前入选条目均已有完整摘要，或缺少可用于补全的 DOI。");
        return locked("digest",p,async signal=>{
          say("正在按 DOI 补全缺失或截断摘要（共 "+need.length+" 篇候选）…");
          const res=await Digest.enrichAbstracts(win,D.report.items,{rules:D.report.rules,onProgress:t=>say(t)},signal);
          if(closed||signal.aborted)return;
          D.report.funnel.noAbstract=D.report.items.filter(x=>x.noAbstract).length;
          draw();
          say("已补全 "+res.enriched+" 篇摘要 · 仍缺 "+res.remainingMissing+" 篇"+(res.warnings.length?"　提示："+res.warnings.join("；"):""));
        });
      }

      async function runAI(){
        say("");
        if(!D.report?.items?.length)return say("当前没有需要评分的入选论文，请先同步并筛选。");
        let route;try{route=LR.model("chat");}catch(e){return say(e.message);}
        const targetItems=visibleItems().length?visibleItems():D.report.items.filter(x=>x.srState!=="ignored");
        if(!targetItems.length)return say("当前列表没有可评分的论文。");
        const cap=Number(D.cap)||20;
        if(!win.confirm("将向 "+route.profile.base+"（"+route.profile.model+"）发送最多 "+Math.min(cap,targetItems.length)+" 篇未缓存入选论文的公开标题与摘要进行二次排序，可能产生模型调用费用。已缓存条目直接复用，继续吗？"))return;
        return locked("digest",p,async signal=>{
          const res=await Digest.rankAI(win,targetItems,{
            rules:D.report.rules,
            spec:D.report.spec,
            cap,
            onProgress:t=>say(t),
            onBatch:()=>draw()
          },signal);
          if(closed||signal.aborted)return;
          Digest.sortItems(D.report.items);
          draw();
          say("AI 二次排序完成 · 新评 "+res.rated+" 篇 · 命中缓存 "+res.cachedHits+" 篇"+(res.failed?" · 未完成 "+res.failed+" 篇（已保留已完成批次与本地结果，可点击继续）":"")+(res.warnings.length?"　"+res.warnings.join("；"):""));
        });
      }

      draw();
      return {page:p,runScan,draw};
    }
    // ================= tracking inbox
    function renderInbox(extra={}){
      let activeSeed=extra.plan||null,editingId=null,visibleLimit=50;
      const dest=destPick("入库位置");
      const toDigest=U.button(null,"每日 / 每周精选 →",()=>go("digest"),"ghost sm","sparkle");
      const enrichInboxBtn=U.button(null,"补全摘要",async()=>{
        enrichInboxBtn.disabled=true;
        try{
          const items=Watch.read().items.filter(x=>x.status!=="ignored");
          const need=items.filter(x=>!x.retracted&&(!Watch.stripHTML(x.abstract||"")||Discover.isTruncatedAbstract(x.abstract))&&x.doi);
          if(!need.length){say("当前收件箱条目均已有完整摘要，或缺少 DOI。");return;}
          say("正在按 DOI 补全收件箱摘要（"+need.length+" 篇候选）…");
          const res=await Digest.enrichAbstracts(win,items,{onProgress:t=>say(t)});
          paint();
          say("已补全 "+res.enriched+" 篇摘要 · 仍缺 "+res.remainingMissing+" 篇"+(res.warnings.length?"　提示："+res.warnings.join("；"):""));
        }catch(e){say(e.message);}finally{enrichInboxBtn.disabled=false;}
      },"secondary sm","file");
      const sync=h("button",{type:"button",class:"btn secondary sm"},"立即同步全部");
      const p=page("inbox","追踪收件箱","汇总研究方向定时追踪与指定期刊更新；关闭期间的新论文在下次启动时自动补查。",h("div",{class:"row tight"},toDigest,enrichInboxBtn,sync));
      const {say}=pages.inbox;
      const storageWarn=h("div",{class:"card small amber",style:{padding:"10px 14px"},hidden:""});
      let feeds=[];try{feeds=Watch.feeds();}catch{say("Zotero 订阅尚未就绪，请稍后重开收件箱");}
      const kind=U.select("追踪类型",[["feed","Zotero 已订阅期刊"],["topic","研究方向"],["journal","期刊名或 ISSN"]],!activeSeed&&feeds.length?"feed":"topic");
      const rebuildFeedOptions=(missingId="",missingName="")=>{
        const opts=[["*","全部订阅（"+feeds.length+"）"],...feeds.map(f=>[f.id,f.name])];
        if(missingId&&missingId!=="*"&&!feeds.some(f=>String(f.id)===String(missingId)))opts.push([String(missingId),(missingName||missingId)+"（原订阅已移除）"]);
        const prev=source.value;
        source.replaceChildren(...opts.map(([k,v])=>h("option",{value:k},v)));
        if(opts.some(([k])=>String(k)===String(missingId||prev)))source.value=String(missingId||prev);
      };
      const source=U.select("订阅来源",[["*","全部订阅（"+feeds.length+"）"],...feeds.map(f=>[f.id,f.name])]);
      const onlyUnread=h("input",{type:"checkbox"});
      const optionalFeed=U.input({"aria-label":"可选加分词",placeholder:"可选加分词（如 first-principles, DFT, VASP），逗号分隔"});
      const excludeFeed=U.input({"aria-label":"排除关键词",placeholder:"排除词（可选），用逗号分隔"});
      const fallbackISSN=U.input({"aria-label":"补缺期刊 ISSN",placeholder:"补缺期刊 ISSN（可选，仅在原生订阅未覆盖该刊时按需查询 OpenAlex）"});
      const feedInfo=h("div",{class:"small muted wrap"},feeds.length?"只读筛选 Zotero 已下载的条目。选择全部订阅时新增订阅自动参与；原订阅的刷新和已读状态不变。":"请先在 Zotero 中添加期刊订阅，再重新进入此页。");
      const feedBox=h("div",{class:"stack"},source,feedInfo,h("label",{class:"row tight"},onlyUnread,"只筛选 Zotero 未读条目"),optionalFeed,excludeFeed,fallbackISSN);
      const topic=U.input({placeholder:"英文主题或期刊 ISSN，例如 0024-9297","aria-label":"追踪内容"});
      topic.style.flex="1";
      const period=U.select("刷新周期",[[1,"每天"],[3,"每 3 天"],[7,"每周"]]);
      const weekday=U.select("每周检查星期",[["","按首次保存星期"],["1","每周一"],["2","每周二"],["3","每周三"],["4","每周四"],["5","每周五"],["6","每周六"],["0","每周日"]]);
      const sample=h("div",{class:"stack",style:{gap:"4px"}});
      const preview=h("button",{type:"button",class:"btn secondary"},"预览更新");
      const save=h("button",{type:"button",class:"btn primary"},"保存规则");
      const cancelEdit=h("button",{type:"button",class:"btn ghost",hidden:""},"取消编辑");
      const formTitle=h("div",{class:"semibold"},activeSeed?"从已编辑计划创建自动追踪":"添加研究方向或期刊");
      const seedBanner=h("div",{class:"row between inset small",hidden:!activeSeed});
      const syncSeedBanner=()=>{
        seedBanner.hidden=!activeSeed;
        seedBanner.replaceChildren();
        if(!activeSeed)return;
        seedBanner.append(
          h("span",{class:"muted wrap"},"已绑定检索计划 · "+(activeSeed.queries||[]).join(" / ")+(kind.value==="feed"?"（已自动填入下方订阅筛选词）":"")),
          U.button(null,"解除计划绑定",()=>{activeSeed=null;topic.readOnly=false;formTitle.textContent=editingId?"编辑追踪规则":"添加研究方向或期刊";syncSeedBanner();},"link xs")
        );
      };
      const form=h("div",{class:"card",style:{padding:"14px",display:"flex",flexDirection:"column",gap:"10px"}},
        formTitle,seedBanner,
        h("div",{class:"row"},kind,topic,period),
        h("div",{class:"row between"},h("div",{class:"row"},preview,save,cancelEdit),h("span",{class:"small tertiary"},"保存后按周期向 OpenAlex 查询，首次回看 30 天。")),
        sample);
      const keywords=U.input({"aria-label":"刊内关键词",placeholder:"刊内必需筛选词（逗号同义词，分号同时满足） hydroxyapatite,HAP;doping,doped"});
      const clock=U.input({type:"time","aria-label":"检查时间",value:"08:00"});
      const journalFilter=h("div",{class:"stack",hidden:true},keywords,h("span",{class:"small muted"},"标题或摘要匹配。逗号分隔同义词，分号分隔必须同时满足的概念组。支持中文主题一键生成英文词组。"));
      const syncWeekday=()=>{weekday.hidden=period.value!=="7";};
      period.addEventListener("change",syncWeekday);
      form.append(journalFilter,h("div",{class:"row tight",style:{flexWrap:"wrap"}},h("span",{class:"small muted"},"本机检查时间"),weekday,clock,h("span",{class:"small muted"},"手动同步不会打乱原定周期锚点；关闭期间漏检将在下次启动补查。")));
      const expand=U.button(journalFilter,"AI 扩展主题词",async()=>{
        const q=topic.value.trim();if(!q)return say("请在上方填写研究方向");
        if(!win.confirm("仅发送研究方向给当前对话模型生成可编辑关键词，可能计费。不会发送订阅内容。"))return;
        expand.disabled=true;
        try{
          const v=await Digest.expandTopic(q,win,new win.AbortController().signal);
          keywords.value=v.keywordsText;
          optionalFeed.value=v.optionalText;
          excludeFeed.value=v.excludeText;
          say("已生成必需概念、可选加分词与排除词，请检查并预览后保存。定时筛选在本机执行。");
        }catch(e){say(e.message);}finally{expand.disabled=false;}
      },"secondary xs");
      form.insertBefore(feedBox,journalFilter);
      const hint=form.children[3].lastElementChild;
      function changeSource(keepFields=false){
        const native=kind.value==="feed";
        feedBox.hidden=expand.hidden=!native;
        hint.hidden=native;
        journalFilter.hidden=kind.value==="topic";
        topic.placeholder=native?"研究方向或规则名称，例如 HAP 掺杂":kind.value==="journal"?"输入刊名后选择，或直接填写 ISSN":"英文研究主题";
        if(activeSeed&&kind.value==="journal")activeSeed=null;
        topic.readOnly=Boolean(activeSeed&&kind.value==="topic"&&!editingId);
        if(!keepFields){
          if(activeSeed){
            topic.value=extra.topic||activeSeed.topic||(activeSeed.queries||[])[0]||"";
            if(native){
              keywords.value=(activeSeed.groups||[]).map(g=>(g.terms||[]).join(", ")).join("; ");
              excludeFeed.value=(activeSeed.exclude||[]).join(", ");
            }
          }else{
            topic.value="";keywords.value="";optionalFeed.value="";excludeFeed.value="";fallbackISSN.value="";
          }
          sample.replaceChildren();
        }
        syncWeekday();
        syncSeedBanner();
      }
      if(activeSeed){topic.value=extra.topic||activeSeed.topic||(activeSeed.queries||[])[0]||"";}
      changeSource(Boolean(activeSeed));
      if(activeSeed)syncSeedBanner();
      kind.addEventListener("change",()=>changeSource(Boolean(editingId)));
      const suggestions=h("div",{class:"stack"});
      form.insertBefore(suggestions,form.children[3]);
      let seq=0;
      let selectedJournal="";
      function suggest(){
        selectedJournal="";
        const ticket=++seq;
        suggestions.replaceChildren();
        if(kind.value!=="journal"||topic.value.trim().length<2||/^[0-9X-]+$/i.test(topic.value))return;
        win.setTimeout(async()=>{
          if(ticket!==seq)return;
          try{
            const rows=await Quality.suggest(topic.value,win);
            if(ticket!==seq)return;
            if(!rows.length)suggestions.textContent="本地库无匹配，可直接输入 ISSN";
            for(const row of rows)act(suggestions,row.name+" · "+row.issn,()=>{
              topic.value=row.issn;selectedJournal=row.name;suggestions.replaceChildren(row.name);
            });
          }catch{if(ticket===seq)suggestions.textContent="无法读取期刊库，可直接输入 ISSN";}
        },230);
      }
      kind.addEventListener("change",()=>{suggest();});
      topic.addEventListener("input",suggest);

      function resetForm(){
        editingId=null;activeSeed=null;selectedJournal="";
        topic.readOnly=false;
        rebuildFeedOptions();
        formTitle.textContent="添加研究方向或期刊";
        save.textContent="保存规则";
        cancelEdit.hidden=true;
        topic.value="";keywords.value="";optionalFeed.value="";excludeFeed.value="";fallbackISSN.value="";weekday.value="";
        suggestions.replaceChildren();sample.replaceChildren();
        syncWeekday();syncSeedBanner();
      }
      function startEdit(r){
        editingId=r.id;activeSeed=null;topic.readOnly=false;
        kind.value=r.kind;
        rebuildFeedOptions(r.kind==="feed"?r.feed:"",r.name||"");
        changeSource(true);
        formTitle.textContent="编辑追踪规则 · "+r.value;
        save.textContent="保存修改";
        cancelEdit.hidden=false;
        topic.value=r.value||"";
        period.value=String(r.days||1);
        weekday.value=Number.isInteger(r.weekday)?String(r.weekday):"";
        clock.value=r.clock||"08:00";
        selectedJournal=r.kind==="journal"?(r.name||""):"";
        if(r.kind==="feed"){
          source.value=String(r.feed||"*");
          onlyUnread.checked=!!r.onlyUnread;
          keywords.value=r.filter||(r.groups||[]).map(g=>(g.terms||[]).join(", ")).join("; ");
          optionalFeed.value=(r.optional||[]).join(", ");
          excludeFeed.value=(r.exclude||[]).join(", ");
          fallbackISSN.value=r.fallbackISSN||"";
        }else if(r.kind==="journal"){
          keywords.value=r.filter||(r.groups||[]).map(g=>(g.terms||[]).join(", ")).join("; ");
        }
        syncWeekday();syncSeedBanner();
        form.scrollIntoView({block:"nearest"});
      }
      cancelEdit.addEventListener("click",()=>{resetForm();say("已取消编辑");});

      const rules=h("div",{class:"grp"});
      const heading=h("h2");
      const list=h("div",{class:"stack"});
      const moreBtn=h("button",{type:"button",class:"btn secondary",hidden:""},"加载更多");
      moreBtn.addEventListener("click",()=>{visibleLimit+=50;paint();});
      p.append(storageWarn,form,rules,heading,list,moreBtn);

      const make=()=>{
        const seedForTopic=kind.value==="topic"&&activeSeed?activeSeed:null;
        const existing=editingId?Watch.read().rules.find(x=>x.id===editingId):null;
        const queries=seedForTopic?.queries||(kind.value==="topic"&&existing?.kind==="topic"&&existing.value===topic.value.trim()?existing.queries:undefined);
        const groups=seedForTopic?.groups||(kind.value==="topic"&&existing?.kind==="topic"&&existing.value===topic.value.trim()?existing.groups:undefined);
        const exList=seedForTopic?.exclude||(kind.value==="topic"&&existing?.kind==="topic"&&existing.value===topic.value.trim()?existing.exclude:undefined);
        const r=Watch.make(kind.value,topic.value,+period.value,queries,groups,exList);
        if(r.kind==="feed"){
          if(!feeds.length&&!fallbackISSN.value.trim())throw Error("尚无 Zotero 订阅");
          r.feed=source.value;
          r.name=source.selectedOptions[0]?.textContent?.replace(/（原订阅已移除）$/,"")||"";
          r.onlyUnread=onlyUnread.checked;
          r.optional=Digest.parseTerms(optionalFeed.value);
          r.exclude=Digest.parseTerms(excludeFeed.value);
          r.fallbackISSN=fallbackISSN.value.trim();
          if(!keywords.value.trim())throw Error("请填写刊内关键词，或点击 AI 扩展主题词");
        }
        if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock.value))throw Error("请填写有效的检查时间");
        r.clock=clock.value;
        if(+period.value===7&&weekday.value!=="")r.weekday=Number(weekday.value);
        else r.weekday=null;
        if(r.kind==="journal"||r.kind==="feed"){
          r.filter=keywords.value.trim();if(r.filter.length>1200)throw Error("筛选条件请控制在 1200 字内");
          r.groups=Watch.parseFilter(r.filter);
          if(r.filter&&!r.groups.length)throw Error("请填写有效的刊内关键词");
          if(r.kind==="journal")r.name=selectedJournal;
        }
        return r;
      };
      preview.addEventListener("click",async()=>{
        preview.disabled=true;say("正在预览，未保存订阅…");
        try{
          const rows=await Watch.load(make(),win,new win.AbortController().signal);
          sample.replaceChildren(h("div",{class:"small medium"},(kind.value==="feed"?"近 "+period.value+" 天命中 ":"近 30 天命中 ")+rows.length+" 篇 · 仅预览，未保存订阅"));
          for(const x of rows.slice().reverse().slice(0,5))sample.append(h("div",{class:"small wrap"},h("span",{class:"medium"},x.title),h("span",{class:"tertiary"},"　"+[x.arrivedDay||x.date,x.journal,x.doi].filter(Boolean).join(" · "))));
        }catch(e){say(e.message);}
        finally{preview.disabled=false;}
      });
      save.addEventListener("click",()=>{
        try{
          const draft=make();
          if(editingId){
            const {id:_,last:__,enabled:___,...patch}=draft;
            Watch.update(editingId,patch);
            resetForm();paint();
            say("已更新规则，修改立即生效。");
          }else{
            Watch.add(draft);
            resetForm();paint();
            say("已保存规则，将按周期自动检查。");
          }
        }catch(e){say(e.message);}
      });
      sync.addEventListener("click",async()=>{
        sync.disabled=true;say("正在同步…");
        try{await Watch.refresh(win,true);paint();const failed=Watch.read().rules.filter(r=>r.enabled&&r.error);say(failed.length?failed.length+" 条规则更新失败，已保留上次检查时间":"已同步。");}
        catch(e){say(e.message);}
        finally{sync.disabled=false;}
      });
      const setStatus=(x,s)=>{
        const a=Watch.read(),kx=Watch.itemKey(x);
        const it=a.items.find(v=>Watch.itemKey(v)===kx||id(v)===id(x));
        if(it)it.status=s;
        Watch.save(a);
        try{Digest.setState(x,s);}catch{}
        paint();
      };
      function inboxCard(x,data){
        const card=h("article",{class:"card paper"});
        const tags=h("div",{class:"row tight"},x.status==="new"?h("span",{class:"dot"}):"");
        const isTrunc=!!x.abstract&&Discover.isTruncatedAbstract(x.abstract);
        if(x.noAbstract)tags.append(U.pill("待核查 · 缺摘要","amber"));
        else if(isTrunc)tags.append(U.pill("摘要疑似截断","amber"));
        if(x.abstractSource)tags.append(U.pill("摘要补全 · "+x.abstractSource,"blue"));
        if(x.status==="later")tags.append(U.pill("稍后读","blue"));
        for(const mr of Watch.itemRules(x,data)){
          tags.append(U.pill((mr.kind==="journal"?"命中期刊：":"命中方向：")+U.short(mr.label,24),mr.kind==="journal"?"blue":"accent"));
        }
        const dateLabel=x.pubDate&&x.arrivedDay&&x.pubDate!==x.arrivedDay?"发表 "+x.pubDate+" · 到达 "+x.arrivedDay:(x.arrivedDay||x.date||x.year||"");
        tags.append(h("span",{class:"small tertiary",style:{marginLeft:"auto"}},dateLabel));
        card.append(tags,h("h3",{class:"wrap"},x.title),h("div",{class:"row tight"},h("span",{class:"small muted"},[x.journal,x.doi].filter(Boolean).join("  ·  ")),x.metrics?U.pill(Quality.describe(x.metrics),"metric"):""));
        if(x.feedName)card.append(h("div",{class:"small muted wrap"},"订阅 · "+((x.feedNames||[]).join(" + ")||x.feedName)+(x.matches?.length?"　匹配 "+x.matches.join(" + "):"")));
        card.append(h("p",{class:"small muted wrap",style:{lineHeight:"1.6"}},x.abstract?U.short(x.abstract,220):"原订阅未提供摘要"));
        if(x.abstract&&x.abstract.length>220){
          card.append(h("details",{class:"fold"},h("summary",null,"展开完整摘要"),h("p",{class:"small muted wrap",style:{marginTop:"6px"}},x.abstract)));
        }
        const actions=h("div",{class:"row end tight",style:{marginLeft:"auto",flexWrap:"wrap"}});
        if(x.feedRefs?.length)act(actions,"打开原订阅",()=>{
          const res=Watch.openFeedItem(win,x);
          if(res.opened==="url")say("原订阅条目已不在本地缓存，已在浏览器打开链接");
        });
        if(x.feedName&&!x.doi&&/^https?:\/\//i.test(x.recordURL||""))act(actions,"原文 ↗",()=>Zotero.launchURL(x.recordURL));
        if(x.doi)act(actions,"DOI ↗",()=>Zotero.launchURL("https://doi.org/"+x.doi));
        if(x.doi||/^W\d+$/.test(x.id))act(actions,"以此发现",()=>citeFrom(x,"参考"));
        if(x.doi)act(actions,"加入文库",async()=>{
          const target=dest.value,[r]=await Intake.preview([x],target);
          if(r.blocked)throw Error(r.blocked);
          if(!win.confirm((r.item?"复用现有题录":"新增 1 篇")+" · "+(dest.selectedOptions[0].textContent)+"？"))return;
          const result=await Intake.commit([r],target);
          say(result.failed.length?"写入失败："+result.failed.join(", "):(result.created?"已加入文库。":"已补充到目标分类。"));
        });
        act(actions,x.status==="later"?"取消稍后读":"稍后读",()=>setStatus(x,x.status==="later"?"new":"later"));
        act(actions,x.status==="new"?"标为已读":"标为未读",()=>setStatus(x,x.status==="new"?"read":"new"));
        act(actions,"忽略",()=>setStatus(x,"ignored"));
        card.append(actions);
        return card;
      }
      const weekNames=["周日","周一","周二","周三","周四","周五","周六"];
      function paint(){
        const sErr=Watch.storageError();
        storageWarn.hidden=!sErr;
        storageWarn.textContent=sErr;
        let data;
        try{data=Watch.read();}catch(e){say(e.message);return;}
        rules.replaceChildren();
        rules.hidden=!data.rules.length;
        for(const r of data.rules){
          const on=h("input",{type:"checkbox"});
          on.checked=!!r.enabled;
          on.addEventListener("change",()=>{const a=Watch.read();a.rules.find(v=>v.id===r.id).enabled=on.checked;Watch.save(a);paint();});
          const editBtn=U.button(null,"编辑",()=>startEdit(r),"secondary xs");
          const remove=U.iconButton(null,"trash","移除规则",()=>{if(win.confirm("移除规则「"+r.value+"」？")){if(editingId===r.id)resetForm();const a=Watch.read();a.rules=a.rules.filter(v=>v.id!==r.id);Watch.save(a);paint();}},"ghost");
          const cadence=r.days===7&&Number.isInteger(r.weekday)?"每"+weekNames[r.weekday]+" "+(r.clock||""):"每 "+r.days+" 天"+(r.clock?" "+r.clock:"");
          rules.append(h("div",null,h("div",{class:"stack",style:{gap:"2px",flex:"1",minWidth:"0"}},
            h("div",{class:"semibold"},(r.kind==="feed"?"订阅精选 · ":r.kind==="journal"?"期刊监控 · ":"研究方向 · ")+r.value+(r.name?" · "+r.name:"")),
            r.filter?h("div",{class:"small muted wrap"},"刊内条件 · "+r.filter+(r.optional?.length?"　可选 · "+r.optional.join(", "):"")+(r.exclude?.length?"　排除 · "+r.exclude.join(", "):"")):"",
            h("div",{class:"small muted wrap"},(r.enabled?"下次 "+(Watch.next(r)?new Date(Watch.next(r)).toLocaleString("zh-CN"):"即将检查"):"已暂停")+(r.last?" · 命中 "+(r.matched??"—")+" · 新增 "+(r.added??"—"):"")),
            h("div",{class:"small muted ellipsis"},(r.kind==="topic"&&r.queries[0]!==r.value?r.queries.join(" / ")+" · ":"")+cadence+" · "+(r.error?r.error:r.last?"上次检查 "+new Date(r.last).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit"}):"尚未刷新"))),
            h("div",{class:"row tight",style:{flex:"none"}},editBtn,h("label",{class:"switch",title:r.enabled?"已启用":"已暂停"},on,h("i")),remove)));
        }
        const items=data.items.filter(x=>x.status!=="ignored"),fresh=items.filter(x=>x.status==="new").length;
        heading.textContent="最新论文 · "+fresh+" 未读";
        badge.textContent=fresh?String(fresh):"";
        badge.hidden=!fresh;
        list.replaceChildren();
        if(!items.length)list.append(h("p",{class:"small muted"},"暂无新论文。保存规则后点击「立即同步全部」，或等待到期自动检查。"));
        const slice=items.slice(0,visibleLimit);
        for(const x of slice)list.append(inboxCard(x,data));
        moreBtn.hidden=items.length<=visibleLimit;
        if(!moreBtn.hidden)moreBtn.textContent="加载更多（剩余 "+(items.length-visibleLimit)+" 篇）";
      }
      inboxPaint=paint;paint();
      return p;
    }
    // ================= recommendations
    function renderRec(extra){
      const dest=destPick("入库位置");
      const p=page("rec","基于个人文库推荐","按分类推荐会在确认后查询最多 3 个 DOI 的 OpenAlex 关联及共引论文。也可直接使用关键词。");
      const {say}=pages.rec;
      const collection=U.select("种子分类",targets);
      if(extra.collection)collection.value=String(extra.collection);
      const graph=h("button",{type:"button",class:"btn secondary"},"按分类 DOI 推荐");
      const words=U.input({placeholder:"输入或从分类提取英文关键词，逗号分隔","aria-label":"推荐关键词"});
      words.style.width="100%";
      const extract=h("button",{type:"button",class:"btn secondary"},"本地提取");
      const goBtn=h("button",{type:"button",class:"btn primary"},"更新推荐列表");
      const list=h("div",{class:"stack"});
      p.append(h("div",{class:"card",style:{padding:"14px",display:"flex",flexDirection:"column",gap:"10px"}},
        h("div",{class:"row"},h("span",{class:"small muted"},"种子分类"),collection),words,
        h("div",{class:"row between"},extract,graph,goBtn)),list);
      extract.addEventListener("click",async()=>{
        extract.disabled=true;
        try{
          const arr=collection.value?await Zotero.Collections.get(+collection.value).getChildItems():await Zotero.Items.getAll(libraryID,true,false);
          const items=arr.filter(x=>x.isRegularItem()&&!x.deleted);
          words.value=Watch.terms(items).join(", ");
          say("本地分析 "+items.length+" 条题名，尚未发送任何内容。");
        }catch(e){say(e.message);}
        finally{extract.disabled=false;}
      });
      graph.addEventListener("click",()=>load(true));
      goBtn.addEventListener("click",()=>load(false));
      async function load(network){
        graph.disabled=goBtn.disabled=true;
        say("正在检索并排除库内已有论文…");
        list.replaceChildren();
        try{
          const signal=new win.AbortController().signal;
          let r;
          if(network){
            const items=collection.value?await Zotero.Collections.get(+collection.value).getChildItems():await Zotero.Items.getAll(libraryID,true,false);
            const seeds=[...new Set(items.filter(x=>x.isRegularItem()&&!x.deleted).sort((a,b)=>b.id-a.id).map(x=>Discover.doi(x.getField("DOI"))).filter(Discover.valid))].slice(0,3);
            if(!seeds.length)return say("此分类没有可用 DOI，请使用关键词推荐。");
            if(!win.confirm("将以下种子 DOI 发送给 OpenAlex 查询相关与共引论文，继续吗？\n"+seeds.join("\n")))return say("已取消");
            r=await Watch.network(seeds,win,signal);
          }else r=await Watch.recommend(words.value,win,signal);
          const skip=new Set(ignored());
          const rows=r.rows.filter(x=>!skip.has(id(x)));
          try{await Quality.local(rows,win,new win.AbortController().signal);}catch{}
          if(closed)return;
          say("推荐 "+rows.length+" 篇"+(r.warnings.length?"　"+r.warnings.join("，"):""));
          if(!rows.length)list.append(h("p",{class:"small muted"},"没有新的推荐。"));
          for(const x of rows){
            const acts=h("div",{class:"row tight",style:{flex:"none"}});
            if(x.doi||/^W\d+$/.test(x.id))for(const [k,label] of REL.slice(0,2))act(acts,label,()=>citeFrom(x,k));
            act(acts,"不再推荐",()=>{
              Services.prefs.setStringPref(ignoredPref,JSON.stringify([...new Set([...ignored(),id(x)])].slice(-500)));
              x.hiddenRec=true;acts.closest("article")?.remove();
              say("已记录，这篇论文不再出现在推荐中。");
            });
            if(x.doi)act(acts,"加入分类",async()=>{
              const target=dest.value,[r2]=await Intake.preview([x],target);
              if(r2.blocked)throw Error(r2.blocked);
              if(!win.confirm((r2.item?"复用现有题录":"新增 1 篇")+" · "+(dest.selectedOptions[0].textContent)+"？"))return;
              const result=await Intake.commit([r2],target);
              say(result.failed.length?"写入失败："+result.failed.join(", "):(result.created?"已加入分类。":"已补充到目标分类。"));
            });
            list.append(recCard(x,acts));
          }
        }catch(e){say(e.message);}
        finally{graph.disabled=goBtn.disabled=false;}
      }
      const recCard=(x,actions)=>h("article",{class:"card paper",style:{gap:"8px"}},h("h3",{class:"wrap"},x.title),
        h("div",{class:"row tight"},x.journal?h("span",{class:"medium"},x.journal):"",h("span",{class:"tertiary"},x.year||"年份未知"),h("span",{class:"tertiary"},"被引 "+x.citations)),
        h("div",{class:"pill accent",style:{alignSelf:"flex-start"}},"推荐依据 · "+(x.reason||"数据库相关结果")),
        (x.doi?act(h("div",{class:"row tight"}),"DOI ↗",()=>Zotero.launchURL("https://doi.org/"+x.doi)):h("div",{class:"row tight"})),actions||"");
      return p;
    }
    // ================= AI classification tags
    let tagActivity=null;
    function renderTags(extra){
      const p=page("tags","AI 分类标签","每批 20 篇，自动继续下一批。模型读取标题和摘要，默认只预览。");
      const notice=U.message();
      const say=t=>{notice.textContent=t||"";notice.hidden=!t;};
      const refreshNotice=U.message();
      refreshNotice.hidden=true;
      let refreshID=0;
      function trackRefresh(task){
        const id=++refreshID;
        refreshNotice.hidden=true;
        const timer=win.setTimeout(()=>{
          if(id!==refreshID||!p.isConnected)return;
          refreshNotice.textContent="Zotero 列表刷新较慢，已保存的标签无需重复提交。";
          refreshNotice.hidden=false;
        },2000);
        task.then(ok=>{
          win.clearTimeout(timer);
          if(id!==refreshID||!p.isConnected)return;
          refreshNotice.hidden=ok;
          if(!ok)refreshNotice.textContent="Zotero 刷新通知失败，请重新打开条目核对标签。";
        });
      }
      const scope=U.select("处理范围",[["selected","文库中选中的条目"],["all","我的文库（自动分批）"],...targets.filter(t=>t[0]).map(([id,name])=>["c:"+id,name])]);
      if(extra.collection)scope.value="c:"+extra.collection;
      if(extra.single){scope.replaceChildren(h("option",{value:"single"},"当前条目 · "+extra.single.getField("title")));scope.disabled=true;}
      const vocabArea=U.area({placeholder:"每行一个规范标签，或用逗号分隔","aria-label":"分类标签词表",rows:5});
      vocabArea.value=Tags.lines().join("\n");vocabArea.style.width="100%";
      const saveVocab=U.button(null,"保存词表",()=>{try{Tags.setVocab(vocabArea.value);}catch(e){return say(e.message);}say("词表已保存，下次预览时生效。");},"secondary sm");
      const preview=U.button(null,"预览标签",run,"primary","sparkle");
      const applyBtn=U.button(null,"应用新增标签",apply,"primary","tag");applyBtn.disabled=true;
      const undoBtn=U.button(null,"撤销上次",undo,"secondary");undoBtn.disabled=!Tags.lastUndo().length;
      const stop=U.button(null,"停止生成",()=>tagActivity?.abort(),"secondary");
      const batchSize=20;
      const folder=()=>scope.value.startsWith("c:");
      const skip=U.flip("跳过已有标签的文献",folder()||scope.value==="all",resetScope,"包括手动标签与 Zotero 自动标签，跳过的文献不调用模型");
      const skipBox=skip.querySelector("input");
      const recursive=U.flip("包含子分类",false,resetScope,"同一文献在多个分类中只处理一次");
      const children=recursive.querySelector("input");recursive.hidden=!folder();
      const auto=U.flip("本次生成后自动应用",false,on=>{
        preview.textContent=on?"生成并应用":"预览标签";
      },"每批全部成功后追加，开始前确认一次。已保存的批次不会随停止而回滚。");
      const toggle=auto.querySelector("input");
      const bar=h("progress",{max:1,value:0,style:{width:"100%",height:"8px",accentColor:"var(--accent)"}});
      const progress=h("div",{class:"small muted",role:"status"});
      const meter=h("div",{class:"stack",hidden:true,style:{gap:"4px"}},bar,progress);
      const form=h("div",{class:"card",style:{padding:"14px",display:"flex",flexDirection:"column",gap:"10px"}},
        h("div",{class:"row"},h("span",{class:"small muted"},"处理范围"),scope),
        h("div",{class:"row",style:{flexWrap:"wrap"}},skip,recursive),
        h("div",{class:"small muted"},"每行一个规范词，可指定同义词。例：HAP = hydroxyapatite, 羟基磷灰石。模型返回后在本地归并。"),
        vocabArea,h("div",{class:"row",style:{flexWrap:"wrap"}},saveVocab,auto),
        h("div",{class:"row",style:{flexWrap:"wrap"}},preview,stop,applyBtn,undoBtn),meter,notice,refreshNotice);
      const list=h("div",{class:"stack"});
      const pager=h("div",{class:"row between",hidden:true});
      const prev=U.button(pager,"上一批",()=>{pageIndex--;followBatch=false;draw();},"secondary xs");
      const pageInfo=h("span",{class:"small muted"});pager.append(pageInfo);
      const next=U.button(pager,"下一批",()=>{pageIndex++;followBatch=false;draw();},"secondary xs");
      U.button(pager,"跟随进度",()=>{followBatch=true;pageIndex=currentBatch;draw();},"ghost xs");
      p.append(form,pager,list);
      let plans=[],running=false,writing=false,settled,pageIndex=0,currentBatch=0,followBatch=true;
      function resetScope(){
        plans=[];pageIndex=currentBatch=0;followBatch=true;meter.hidden=true;say("");draw();
      }
      if(extra.single)win.setTimeout(()=>{if(p.isConnected)run();},0);
      async function items(){
        const v=scope.value;
        if(v==="single")return extra.single.deleted?[]:[extra.single];
        if(v==="selected"){
          // ZoteroPane.getSelectedItems() follows the active tab. A plugin
          // tab has no selection, but the library tree keeps the selected rows.
          const pane=win.ZoteroPane;
          const picked=pane.itemsView?.getSelectedItems?.()??pane.getSelectedItems();
          const unique=new Map();
          for(let item of picked){
            if(item?.isPDFAttachment?.()&&item.parentID)item=Zotero.Items.get(item.parentID);
            if(item?.isRegularItem()&&!item.deleted)unique.set(item.id,item);
          }
          return [...unique.values()];
        }
        if(v==="all")return (await Zotero.Items.getAll(libraryID,true,false)).filter(x=>x.isRegularItem()&&!x.deleted);
        const pending=[Zotero.Collections.get(Number(v.slice(2)))],seen=new Set(),unique=new Map();
        while(pending.length){
          const c=pending.pop();
          if(!c||c.deleted||seen.has(c.id))continue;
          seen.add(c.id);
          for(const item of await c.getChildItems()){
            if(item.isRegularItem()&&!item.deleted)unique.set(item.id,item);
          }
          if(children.checked)pending.push(...await c.getChildCollections());
        }
        return [...unique.values()];
      }
      function buttons(){
        const busy=running||writing;
        stop.hidden=!running;preview.disabled=toggle.disabled=saveVocab.disabled=vocabArea.disabled=busy;
        skipBox.disabled=children.disabled=busy;
        scope.disabled=busy||!!extra.single;
        applyBtn.disabled=writing||!plans.some(p=>p.added.length);
        applyBtn.textContent=running?"应用已生成标签":"应用新增标签";
        undoBtn.disabled=busy||!Tags.lastUndo().length;
      }
      scope.addEventListener("change",()=>{
        skipBox.checked=folder()||scope.value==="all";recursive.hidden=!folder();children.checked=false;
        resetScope();
      });
      function draw(){
        list.replaceChildren();buttons();
        const pagesCount=Math.ceil(plans.length/batchSize);
        pager.hidden=pagesCount<2;
        pageIndex=Math.max(0,Math.min(pageIndex,pagesCount-1));
        pageInfo.textContent="第 "+(pageIndex+1)+" / "+pagesCount+" 批";
        prev.disabled=pageIndex===0;next.disabled=pageIndex>=pagesCount-1;
        if(!plans.length){list.append(h("p",{class:"small muted"},running?"正在准备预览…":"选择文献后点击预览标签，结果会逐篇显示在这里。"));return;}
        for(const plan of plans.slice(pageIndex*batchSize,(pageIndex+1)*batchSize)){
          const card=h("article",{class:"card paper"});
          card.append(h("h3",{class:"wrap"},plan.item.getField("title")||"未命名条目"));
          if(plan.status){
            card.append(h("div",{class:plan.failed?"small amber":"small muted"},plan.status));
            list.append(card);continue;
          }
          if(plan.saved)card.append(h("div",{class:"small muted"},"已写入 "+plan.saved+" 个标签"));
          const old=h("div",{class:"row tight"});
          if(plan.existing.length)for(const t of plan.existing)old.append(U.pill(t,""));
          else old.append(h("span",{class:"small tertiary"},"现有标签：无"));
          card.append(old);
          const proposed=h("div",{class:"row tight"});
          const summary=h("div",{class:"small tertiary"});
          const syncSummary=()=>{
            summary.textContent=plan.added.length?"将新增 "+plan.added.length+" 个标签（点击新标签可取消勾选）":"没有新增标签";
            applyBtn.disabled=writing||!plans.some(p=>p.added.length);
          };
          const oldKeys=new Set(plan.existing.map(Tags.key));
          for(const t of plan.proposed){
            const isNew=!oldKeys.has(Tags.key(t));
            const tagPill=U.pill(t,plan.added.includes(t)?"soft":"");
            if(isNew){
              tagPill.style.cursor="pointer";
              tagPill.title="点击切换是否追加此标签";
              tagPill.addEventListener("click",()=>{
                if(writing)return;
                const idx=plan.added.indexOf(t);
                if(idx>=0)plan.added.splice(idx,1);else plan.added.push(t);
                tagPill.className="pill "+(plan.added.includes(t)?"soft":"");
                syncSummary();
              });
            }
            proposed.append(tagPill);
          }
          syncSummary();
          card.append(h("div",{class:"small muted"},"AI 提议"),proposed,summary);
          list.append(card);
        }
      }
      // Timeout and cancellation settle the UI even if a provider ignores abort.
      async function generate(item,signal){
        const local=new win.AbortController();
        let stopRequest,timer;
        const cancelled=new Promise((resolve,reject)=>{
          stopRequest=()=>{reject(Error("已停止"));local.abort();};
          signal.addEventListener("abort",stopRequest);
          timer=win.setTimeout(()=>{reject(Error("模型等待超过 90 秒，请检查服务后重试"));local.abort();},90000);
        });
        try{
          const task=Tags.generate(item,(p,k,t,s)=>LR.chat(p,k,t,s),local.signal);
          return Tags.plan(item,await Promise.race([task,cancelled]));
        }finally{
          signal.removeEventListener("abort",stopRequest);win.clearTimeout(timer);
        }
      }
      function run(){
        if(running||writing)return;
        settled=generateBatch();
        return settled;
      }
      async function generateBatch(){
        if(controller)return say("工作台有其他任务正在运行，请待其完成后再预览。");
        const job=tagActivity=controller=new win.AbortController(),signal=job.signal;
        const automatic=toggle.checked;
        let timer,written=0,tagCount=0,skipped=0,failed=0,finished=0,halt="";
        const history=[],skipTagged=skipBox.checked;
        const saved=()=>written?"已追加标签 · "+written+" 篇文献，共 "+tagCount+" 个标签。"+(written>1000?"仅可撤销最近 1000 篇。":""):"未修改文库。";
        running=true;resetScope();say("正在读取文献…");
        try{
          const all=await items();
          if(signal.aborted||!p.isConnected)return;
          if(!all.length)return say("没有可处理的文献。请在文库中选中论文条目，或切换到具体分类。");
          const rows=all.filter(item=>!skipTagged||!Tags.hasTags(item));
          skipped=all.length-rows.length;
          if(!rows.length)return say("全部 "+skipped+" 篇文献已有标签，已跳过，未调用模型。");
          const route=LR.model("tags"),total=Math.ceil(rows.length/batchSize);
          const summary="共 "+all.length+" 篇，跳过 "+skipped+" 篇，待处理 "+rows.length+" 篇，分 "+total+" 批。";
          const confirmText=summary+"将向 "+route.profile.model+" 发送标题和摘要，预计最多 "+rows.length+" 次请求，可能计费。"+
            (automatic?"每批全部生成成功后自动追加标签。停止时保留已写入的结果。":"仅预览，不会写入。")+
            (automatic&&rows.length>1000?"仅可撤销最近 1000 篇。":"");
          if((automatic||total>1||folder()||scope.value==="all")&&!win.confirm(scope.selectedOptions[0].textContent+(folder()&&children.checked?"（含子分类）":"")+" · "+confirmText+"继续吗？"))return say("已取消，未修改文库。");
          plans=rows.map(item=>({item,status:"等待生成",added:[]}));
          const start=Date.now(),update=()=>{
            bar.value=finished;
            progress.textContent="已处理 "+finished+" / "+rows.length+" 篇 · 第 "+(currentBatch+1)+" / "+total+" 批 · 跳过 "+skipped+" 篇 · 失败 "+failed+" 篇 · 已写入 "+written+" 篇 · "+Math.floor((Date.now()-start)/1000)+" 秒";
          };
          bar.max=rows.length;meter.hidden=false;update();timer=win.setInterval(update,1000);
          for(let offset=0;offset<rows.length&&!signal.aborted&&!halt;offset+=batchSize){
            currentBatch=offset/batchSize;if(followBatch)pageIndex=currentBatch;
            let index=offset;
            const end=Math.min(offset+batchSize,rows.length),priorFailures=failed;
            say(summary+" 正在生成第 "+(currentBatch+1)+" 批 · "+route.profile.model+(automatic?" · 本次自动应用":" · 仅预览"));
            async function worker(){
              while(index<end&&!signal.aborted&&!halt){
                const i=index++,item=rows[i];
                try{
                  if(item.deleted||(skipTagged&&Tags.hasTags(item))){
                    skipped++;plans[i].status="已跳过，条目已删除或已有标签";
                  }else{
                    plans[i].status="正在生成…";draw();
                    const plan=await generate(item,signal);
                    if(signal.aborted)break;
                    plans[i]=plan;
                  }
                }catch(e){
                  if(signal.aborted)break;
                  plans[i].status=e.message||"生成失败";plans[i].failed=true;failed++;
                  if(/HTTP (400|401|403|404|429)|无法连接|未读取到已保存的密钥/.test(e.message))halt=e.message;
                  else if(i>=2&&plans[i-1].failed&&plans[i-2].failed)halt="连续多篇失败，请检查模型与服务后重试";
                }
                finished++;update();draw();
              }
            }
            update();await Promise.all([worker(),worker()]);
            if(automatic&&!signal.aborted&&!halt&&failed===priorFailures){
              const batch=plans.slice(offset,end).filter(plan=>plan.added.length);
              if(batch.length){
                writing=true;buttons();say("正在保存第 "+(currentBatch+1)+" 批，已完成的批次会保留。");
                try{
                  const changes=await Tags.apply(batch,trackRefresh,{skipTagged,history,signal});
                  for(const plan of batch){
                    if(plan.skipped){skipped++;plan.status="已有标签，已跳过";plan.added=[];continue;}
                    const rec=changes.find(r=>r.itemID===plan.item.id);
                    if(!rec)continue;
                    written++;tagCount+=rec.tags.length;
                    Object.assign(plan,Tags.plan(plan.item,plan.proposed),{added:[],saved:rec.tags.length});
                  }
                }finally{writing=false;update();draw();}
              }
            }
          }
          if(closed)return;
          for(const plan of plans)if(plan.status&&!plan.failed&&["等待生成","正在生成…"].includes(plan.status))plan.status="已停止，未生成";
          const count=plans.reduce((sum,x)=>sum+x.added.length,0);
          update();
          say((halt?"已停止 · "+halt:signal.aborted?"已停止":failed?"预览结束，"+failed+" 篇失败，失败批次未自动写入":"预览完成")+" · "+count+" 个新标签待追加。"+saved());
        }catch(e){say("处理中断 · "+(e.message||"请重新选择文献后重试")+"。"+(history.length?"本次已保存 "+history.length+" 篇，请核对后继续。":""));}
        finally{
          win.clearInterval(timer);
          running=false;toggle.checked=false;preview.textContent="预览标签";
          if(controller===job)controller=null;
          if(tagActivity===job)tagActivity=null;
          draw();
        }
      }
      async function apply(){
        if(writing||closed)return;
        const selected=plans.filter(p=>p.added.length);
        const n=selected.reduce((sum,p)=>sum+p.added.length,0);
        if(!n)return say("没有可追加的新标签。");
        if(!win.confirm((running?"将停止剩余生成。":"")+"向 "+selected.length+" 篇文献追加 "+n+" 个标签？只添加，不删除现有标签。"+(selected.length>1000?"仅可撤销最近 1000 篇。":"")))return;
        writing=true;
        if(running){tagActivity?.abort();await settled;}
        if(closed||!p.isConnected){writing=false;return;}
        meter.hidden=true;say("正在写入已选标签…");buttons();
        try{
          const changed=[],history=[];
          for(let i=0;i<selected.length&&!closed&&p.isConnected;i+=batchSize){
            say("正在写入已选标签 · "+i+" / "+selected.length+" 篇");
            changed.push(...await Tags.apply(selected.slice(i,i+batchSize),trackRefresh,{skipTagged:skipBox.checked,history}));
          }
          for(const plan of selected){
            if(plan.skipped)plan.status="已有标签，已跳过";
            Object.assign(plan,Tags.plan(plan.item,plan.proposed),{added:[]});
          }
          const skipped=selected.filter(plan=>plan.skipped).length;
          say((changed.length?"已追加标签 · "+changed.length+" 篇文献，共 "+changed.reduce((sum,r)=>sum+r.tags.length,0)+" 个标签。"+(changed.length>1000?"仅可撤销最近 1000 篇。":"可撤销上次。"):"没有需要新增的标签。")+(skipped?" 已跳过 "+skipped+" 篇已有标签的文献。":""));
        }catch(e){say("写入中断，请检查已保存的标签 · "+e.message);}
        finally{writing=false;draw();}
      }
      async function undo(){
        if(writing||running||!win.confirm("撤销上次对 "+Tags.lastUndo().length+" 篇文献追加的标签？只移除 ScholarRill 添加的标签。"))return;
        writing=true;buttons();
        try{
          const done=await Tags.undo(trackRefresh);plans=[];meter.hidden=true;
          say(done.length?"已撤销 "+done.length+" 篇文献的标签。":"没有可撤销的标签。");
        }catch(e){say("撤销失败 · "+e.message);}
        finally{writing=false;draw();}
      }
      draw();
      return p;
    }
    function renderPrefs(){
      const mount=h("div",{style:{maxWidth:"1100px",margin:"0 auto"}});
      stage.append(mount);
      disposeSettings=Settings.render(win,mount);
    }
    const VIEWS=["search","cite","digest","inbox","rec","tags","export","prefs"];
    let activeView="search";
    function go(target,extra={}){
      if(target&&typeof target==="object"){extra=target;target=extra.view;}
      if(!VIEWS.includes(target))target=activeView||"search";
      if(tagActivity){tagActivity.abort();if(controller===tagActivity)controller=null;tagActivity=null;}
      activeView=target;
      if(target==="cite"&&extra.seed){
        const p=extra.seed;
        C.seed={title:p.title,doi:p.doi||undefined,id:/^W\d+$/.test(p.id)?p.id:undefined,year:p.year};
        C.tab=extra.tab||"参考";C.rows=[];C.marks.clear();
      }
      for(const b of Object.values(nav))b.classList.toggle("active",b===nav[target]);
      prefsBtn.classList.toggle("active",target==="prefs");
      stage.replaceChildren();
      disposeSettings?.();disposeSettings=null;inboxPaint=null;
      if(target==="search")stage.append(searchUI?searchUI.page:(searchUI=buildSearch()).page);
      else if(target==="cite"){stage.append(citeUI?citeUI.page:(citeUI=buildCite()).page);if(extra.seed)citeUI.run();}
      else if(target==="digest"){
        if(!digestUI)digestUI=buildDigest();
        stage.append(digestUI.page);
        if(extra.period&&["today","week"].includes(extra.period))D.period=extra.period;
        digestUI.runScan();
      }
      else if(target==="inbox")stage.append(renderInbox(extra));
      else if(target==="rec")stage.append(renderRec(extra));
      else if(target==="tags")stage.append(renderTags(extra));
      else if(target==="export"){
        const panel=page("export","批量导出 Markdown","在文库选中文献或笔记。每条笔记生成一个文件，内嵌图片另存为相对路径，不修改原笔记。");
        const selected=win.ZoteroPane.getSelectedItems().slice();
        const btn=U.button(panel,"导出所选 "+selected.length+" 个条目的笔记",async()=>{
          btn.disabled=true;
          try{pages.export.say(await Notes.batch(win,selected));}catch(e){pages.export.say(e.message);}
          finally{btn.disabled=false;}
        },"primary");
        stage.append(panel);
      }
      else renderPrefs();
      stage.scrollTop=0;
      const n=unread();
      badge.textContent=n?String(n):"";
      badge.hidden=!n;
    }
    benches.set(win,{id:tabId,go,dispose});
    go(VIEWS.includes(opts.view)?opts.view:"search",opts);
    return tabId;
  }
  return {open,close,retireLegacy};
})();
