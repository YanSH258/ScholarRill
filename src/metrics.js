// L1: journal metrics in the main library. Cells read a cache synchronously; SQLite work is batched.
const Metrics=(()=>{
  const X="http://www.w3.org/1999/xhtml";
  const cache=new Map(),pending=new Map();
  const renders=new WeakMap();
  let epoch=0,timer=null,running=false,installed=false,columns=[],sectionID="",observer=null,current=null,refreshPane=null;
  const sig=item=>[item?.getField?.("publicationTitle")||item?.getField?.("publisher")||"",item?.getField?.("ISSN")||"",item?.getField?.("extra")||""].join("|");
  const issns=item=>{
    const out=[item?.getField?.("ISSN")||""];
    for(const m of String(item?.getField?.("extra")||"").matchAll(/\bISSN\s*:?\s*(\d{4}[-\s]?\d{3}[\dX])/gi))out.push(m[1]);
    return out.filter(Boolean);
  };
  const paper=item=>({item,journal:item?.getField?.("publicationTitle")||item?.getField?.("publisher")||"",issns:issns(item)});
  function text(item,kind){
    const hit=cache.get(item?.id);
    if(!hit||hit.sig!==sig(item))return "";
    const m=hit.metrics;
    if(!m)return "—";
    return kind==="cas"?(m.cas?m.cas+" 区"+(m.top?" Top":""):"—"):kind==="jcr"?(m.jcr?"Q"+m.jcr:"—"):m.impact!=null?String(m.impact):"—";
  }
  function schedule(item,win){
    if(!item?.isRegularItem?.()||item.deleted)return;
    const signature=sig(item),hit=cache.get(item.id);
    if(hit&&hit.sig===signature)return;
    const old=pending.get(item.id);
    if(old?.sig===signature)return;
    if(old)for(const resolve of old.waiters)resolve(null);
    pending.set(item.id,{item,win:win||Zotero.getMainWindow?.(),sig:signature,waiters:[]});
    if(!running&&!timer)defer(120);
  }
  function clock(){
    const win=Zotero.getMainWindow?.();
    return win?.setTimeout?win:globalThis;
  }
  function defer(ms){
    const host=clock(),id=host.setTimeout(drain,ms);
    timer=()=>host.clearTimeout(id);
  }
  async function drain(){
    timer=null;
    if(running||!pending.size)return;
    running=true;
    const batch=[...pending.values()].sort((a,b)=>b.waiters.length-a.waiters.length).slice(0,60);
    const gen=epoch,signal={aborted:false},host=clock();
    let timeout,papers=[];
    try{
      papers=batch.map(r=>paper(r.item));
      await Promise.race([Quality.local(papers,batch[0].win,signal),new Promise((_,reject)=>{
        timeout=host.setTimeout(()=>reject(Error("timeout")),8000);
      })]);
    }catch{
      signal.aborted=true;
    }finally{
      host.clearTimeout(timeout);
      if(gen!==epoch)return;
      running=false;
      for(const [i,rec] of batch.entries()){
        const item=rec.item;
        if(pending.get(item.id)!==rec)continue;
        pending.delete(item.id);
        let metrics=null;
        try{
          if(!item.deleted&&rec.sig===sig(item)){
            const error=signal.aborted||!!papers[i]?.metricError;
            metrics=error?null:papers[i]?.metrics||null;
            cache.set(item.id,{sig:rec.sig,metrics,error,at:Date.now()});
          }
        }catch{}finally{for(const resolve of rec.waiters)resolve(metrics);}
      }
      if(cache.size>2000)for(const [k,v] of cache)if(v.at<Date.now()-3600000)cache.delete(k);
      if(pending.size)defer(40);
      try{Zotero.ItemTreeManager?.refreshColumns();}catch{}
    }
  }
  function forItem(item,win){
    if(!item?.isRegularItem?.()||item.deleted)return Promise.resolve(null);
    const signature=sig(item),hit=cache.get(item.id);
    if(hit&&hit.sig===signature)return Promise.resolve(hit.metrics);
    return new Promise(resolve=>{
      schedule(item,win);
      const rec=pending.get(item.id);
      if(rec)rec.waiters.push(resolve);else resolve(null);
    });
  }
  function cell(doc,value,kind){
    const span=doc.createElementNS(X,"span");
    span.textContent=value||"";
    span.style.cssText="display:inline-block;padding:1px 6px;border-radius:999px;font:inherit;font-size:11px;line-height:18px;color:inherit";
    const n=Number(String(value).match(/\d+/)?.[0]);
    if(value&&value!=="—"){
      const good=kind==="cas"?n===1:kind==="jcr"?n===1:n>=10;
      const mid=kind==="cas"?n===2:kind==="jcr"?n===2:n>=5;
      span.style.background=good?"rgba(13,122,95,.12)":mid?"rgba(0,122,255,.12)":"rgba(128,128,128,.12)";
      span.style.color=good?"#0D7A5F":mid?"#0A6CBB":"inherit";
    }
    return span;
  }
  async function render(body,item,force=false){
    const token={item};
    renders.set(body,token);
    if(!item?.isRegularItem?.()||item.deleted){body.replaceChildren();return;}
    if(force)cache.delete(item.id);
    const hit=cache.get(item.id);
    if(hit?.sig===sig(item)){paint(body,item,hit.metrics);return;}
    paint(body,item,undefined);
    const m=await forItem(item,body.ownerDocument.defaultView);
    if(installed&&renders.get(body)===token&&!item.deleted)paint(body,item,m);
  }
  function paint(body,item,metrics){
    body.replaceChildren();
    const head=body.ownerDocument.createElementNS(X,"div");
    head.style.cssText="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px";
    const title=body.ownerDocument.createElementNS(X,"span");
    title.textContent=item?.getField?.("publicationTitle")||item?.getField?.("publisher")||"未填写期刊";
    title.style.cssText="font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
    head.append(title);
    const refresh=body.ownerDocument.createElementNS(X,"button");
    refresh.type="button";refresh.textContent="刷新指标";
    refresh.style.cssText="flex:none;border:1px solid rgba(128,128,128,.35);border-radius:6px;background:transparent;color:inherit;font:inherit;padding:2px 8px;cursor:pointer";
    refresh.addEventListener("click",()=>render(body,item,true));
    const tags=body.ownerDocument.createElementNS(X,"button");
    tags.type="button";tags.textContent="AI 标签";tags.title="将本篇标题和摘要发给对话模型，预览后再写入";
    tags.style.cssText=refresh.style.cssText;
    tags.addEventListener("click",()=>Workbench.open(Zotero.getMainWindow(),{view:"tags",single:item}));
    head.append(tags,refresh);body.append(head);
    const grid=body.ownerDocument.createElementNS(X,"div");
    grid.style.cssText="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px";
    const values=metrics===undefined?[["中科院","查询中…","cas"],["JCR","查询中…","jcr"],["影响因子","查询中…","if"]]:
      [["中科院",metrics?.cas?metrics.cas+" 区"+(metrics.top?" Top":""):"未匹配","cas"],["JCR",metrics?.jcr?"Q"+metrics.jcr:"未匹配","jcr"],["影响因子",metrics?.impact!=null?String(metrics.impact):"未匹配","if"]];
    for(const [label,value,kind] of values){
      const box=body.ownerDocument.createElementNS(X,"div");
      box.style.cssText="border-radius:8px;padding:7px 9px;background:rgba(127,127,127,.09);min-width:0";
      const k=body.ownerDocument.createElementNS(X,"div");k.textContent=label;k.style.cssText="font-size:11px;opacity:.65;margin-bottom:3px";
      const v=cell(body.ownerDocument,value,kind);v.style.background="transparent";v.style.padding="0";v.style.fontWeight="600";
      box.append(k,v);grid.append(box);
    }
    body.append(grid);
    const note=body.ownerDocument.createElementNS(X,"div");
    note.textContent=metrics===undefined?"正在查询本地期刊库…":cache.get(item.id)?.error?"本地期刊库读取失败或超时，请检查期刊库后刷新":metrics?(metrics.category?"大类："+metrics.category+" · ":"")+"ScholarRill 本地期刊库 · "+metrics.via+"匹配 · 年份未核实":"无本地指标或期刊未匹配；年份未核实";
    note.style.cssText="font-size:11px;opacity:.6;margin-top:7px";
    body.append(note);
  }
  function metricBody(body,item){
    if(typeof ReaderPanel==="undefined")return body;
    return ReaderPanel.mount(body,item);
  }
  function install(){
    if(installed||!Zotero.ItemTreeManager||!Zotero.ItemPaneManager)return;
    installed=true;
    const defs=[["cas","中科院","78px"],["jcr","JCR","62px"],["if","IF","62px"]];
    for(const [kind,label,width] of defs){
      const key=Zotero.ItemTreeManager.registerColumn({
        dataKey:"leafread-"+kind,label,pluginID:"leafread@local.research",enabledTreeIDs:["main"],width,fixedWidth:true,staticWidth:true,
        zoteroPersist:["width","hidden","sortDirection"],
        dataProvider(item,dataKey){schedule(item);return text(item,kind);},
        renderCell(index,data,column,isFirstColumn,doc){const c=cell(doc,data,kind);c.className="leafread-metric-cell";return c;}
      });
      if(key)columns.push(key);
    }
    sectionID=Zotero.ItemPaneManager.registerSection({
      paneID:"leafread-journal-metrics",pluginID:"leafread@local.research",
      header:{l10nID:"leafread-section-header",icon:LRTheme.logo.light,darkIcon:LRTheme.logo.dark},
      sidenav:{l10nID:"leafread-section-sidenav",icon:LRTheme.logo.light,darkIcon:LRTheme.logo.dark,orderable:true},
      onInit({doc,body}){body.style.minHeight="96px";},
      onItemChange({item,setEnabled,refresh}){current=item;refreshPane=refresh;setEnabled(!!(item?.isRegularItem?.()||item?.isPDFAttachment?.()));if(item?.isRegularItem?.())schedule(item);},
      onRender({body,item,refresh}){current=item;refreshPane=refresh;void render(metricBody(body,item),item);},
      async onAsyncRender({body,item}){
        if(!body.firstChild)await render(metricBody(body,item),item);
      },
      onDestroy({body}={}){if(body){renders.delete(body.firstChild);if(typeof ReaderPanel!=="undefined")ReaderPanel.unmount(body);}current=null;refreshPane=null;}
    })||"";
    try{
      observer=Zotero.Notifier?.registerObserver({notify(event,type,ids){
        if(type!=="item"||!["modify","add"].includes(event))return;
        for(const id of ids||[])cache.delete(id);
        if(current&&ids?.includes(current.id))try{refreshPane?.();}catch{}
      }},["item"],"leafread-metrics");
    }catch{}
  }
  function uninstall(){
    try{if(observer)Zotero.Notifier.unregisterObserver(observer);}catch{}
    observer=null;current=null;refreshPane=null;
    for(const key of columns)try{Zotero.ItemTreeManager.unregisterColumn(key);}catch{}
    columns=[];
    if(sectionID)try{Zotero.ItemPaneManager.unregisterSection(sectionID);}catch{}
    sectionID="";installed=false;cache.clear();epoch++;running=false;
    for(const rec of pending.values())for(const resolve of rec.waiters)resolve(null);
    pending.clear();
    if(timer)timer();timer=null;
  }
  return {install,uninstall,forItem,text,schedule,section:()=>sectionID};
})();
