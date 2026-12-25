// Bootstrap entry points and the small hooks into Zotero's own UI.
const menus=new Map();
const popups=new Set();
let running=false,observer;
function follow(win){ReaderPanel.follow(win);}
// The reader's own text-selection menu gets one entry: translate here, next to the selection.
function onSelection({reader,params,append}){
  const selected=params?.annotation?.text?.trim();
  const main=Zotero.getMainWindow();
  if(!selected||!running||!main)return;
  Pop.close();
  const button=main.document.createElementNS("http://www.w3.org/1999/xhtml","button");
  ReaderPanel.selection(main,reader,selected);
  const ask=button.cloneNode(false);
  ask.textContent="加入对话";
  ask.style.cssText="cursor:pointer;padding:6px 10px;border:0;border-radius:6px;background:#146554;color:white;font:inherit";
  ask.addEventListener("click",()=>{
    const file=Zotero.Items.get(reader.itemID);
    if(!file||file.deleted||!running)return;
    const pos=params.annotation?.position,index=Array.isArray(pos)?pos[0]:pos?.pageIndex??params.annotation?.pageIndex;
    ReaderPanel.open(main,file,{tab:"chat",selection:{text:selected,page:Number.isInteger(index)?index+1:undefined}});
  });
  popups.add(ask);append(ask);
  button.textContent="浮窗";
  button.style.cssText="cursor:pointer;padding:6px 10px;color:#146554;background:#e7f5ed;border:0;border-radius:6px;font:inherit";
  button.addEventListener("click",()=>{
    if(!running)return;
    const win=reader._window||main,item=Zotero.Items.get(reader.itemID);
    if(!win||!item)return;
    const a=params.annotation||{},index=Array.isArray(a.position)?a.position[0]:a.position?.pageIndex??a.pageIndex;
    Pop.show(win,{itemID:reader.itemID,fileID:item.id,text:selected,rect:Array.isArray(params.rect)?params.rect:null,frame:reader._iframe,
      page:Number.isInteger(index)?index+1:undefined,pdf:item.isPDFAttachment(),context:false});
  });
  for(const node of popups)if(!node.isConnected)popups.delete(node);
  for(const [label,mode] of [["SR 翻译","translate"],["追加 · Alt","append"]]){
    const b=button.cloneNode(false);b.textContent=label;
    b.addEventListener("click",()=>ReaderPanel.selection(main,reader,selected,mode));
    popups.add(b);append(b);
  }
  popups.add(button);
  append(button);
}
function attach(win) {
  if (!running || menus.has(win)) return;
  const d=win.document, nodes=[];
  menus.set(win,nodes);
  try{Workbench.retireLegacy(win);}catch{}
  try{Watch.start(win);}catch(e){console.error("[ScholarRill] watch",e);}
  function addButton(anchor,label,title,fn){
    if(!anchor)return null;
    const b=d.createElementNS("http://www.w3.org/1999/xhtml","button");
    b.textContent=label;b.title=title;b.setAttribute("aria-label",title);
    b.style.cssText="align-self:center;flex:none;margin:0 5px;height:23px;padding:0 6px;border:none;border-radius:6px;background:#106b60;color:white;font:bold 12px system-ui;cursor:pointer";
    b.addEventListener("click",fn);
    anchor.parentNode.insertBefore(b,anchor);nodes.push(b);
    return b;
  }
  addButton(d.getElementById("zotero-tb-search"),"SR","ScholarRill · 文献工作台",()=>Workbench.open(win));
  const toggle=addButton(d.getElementById("zotero-tb-sync"),"SR","ScholarRill · 阅读助手",()=>ReaderPanel.toggle(win));
  if(toggle){toggle.id="leafread-reader";toggle.hidden=true;}
  const folder=d.getElementById("zotero-collectionmenu");
  if(folder&&d.createXULElement){
    for(const [view,label] of [["tags","批量分类标签"],["rec","按分类推荐"]]){
      const b=d.createXULElement("menuitem");
      b.setAttribute("label","ScholarRill · "+label);
      const selected=()=>win.ZoteroPane.getSelectedCollection?.();
      const show=()=>{b.hidden=selected()?.libraryID!==Zotero.Libraries.userLibraryID;};
      b.addEventListener("command",()=>{const c=selected();if(c)Workbench.open(win,{view,collection:c.id});});
      folder.addEventListener("popupshowing",show);folder.append(b);
      nodes.push({remove(){folder.removeEventListener("popupshowing",show);b.remove();}});
    }
  }
  const itemMenu=d.getElementById("zotero-itemmenu");
  if(itemMenu){
    const xul=tag=>d.createXULElement?d.createXULElement(tag):d.createElement(tag);
    const sep=xul("menuseparator");
    const makeItem=(label,fn)=>{const m=xul("menuitem");m.setAttribute("label",label);m.addEventListener("command",fn);return m;};
    const mRead=makeItem("ScholarRill · 阅读此文献",()=>{const it=win.ZoteroPane?.getSelectedItems?.()?.[0];if(it)ReaderPanel.open(win,it);});
    const mCite=makeItem("ScholarRill · 参考与施引",()=>{
      const it=win.ZoteroPane?.getSelectedItems?.()?.find(x=>x.isRegularItem?.());
      const doi=it&&Discover.doi(it.getField("DOI"));
      Workbench.open(win,Discover.valid(doi)?{view:"cite",seed:{title:it.getField("title"),doi}}:{view:"cite"});
    });
    const mTags=makeItem("ScholarRill · AI 分类标签",()=>Workbench.open(win,{view:"tags"}));
    const onPopup=()=>{
      const sel=(win.ZoteroPane?.getSelectedItems?.()||[]).filter(x=>!x.deleted);
      const hasReg=sel.some(x=>x.isRegularItem?.()),canRead=sel.length===1&&(sel[0].isRegularItem?.()||sel[0].isPDFAttachment?.());
      sep.hidden=!canRead&&!hasReg;mRead.hidden=!canRead;mCite.hidden=!hasReg;mTags.hidden=!hasReg;
    };
    itemMenu.addEventListener("popupshowing",onPopup);
    itemMenu.append(sep,mRead,mCite,mTags);
    nodes.push({remove(){itemMenu.removeEventListener("popupshowing",onPopup);sep.remove();mRead.remove();mCite.remove();mTags.remove();}});
  }
  ReaderPanel.collapsed.add(win);
  follow(win);
}
function detach(win) {
  try{Workbench.close(win);}catch{}
  ReaderPanel.collapsed.delete(win);
  ReaderPanel.close(win);ReaderPanel.clear(win);
  for(const node of menus.get(win)||[])node.remove();
  menus.delete(win);
  try{Watch.stop(win);}catch{}
  if(running&&menus.size)try{Watch.start(menus.keys().next().value);}catch{}
}
function install() {}
function uninstall() {}
async function startup({id}) {
  if (running) return;
  running=true;
  await Zotero.initializationPromise;
  if (!running) return;
  Vault.restore();
  Metrics.install();
  MCP.install();
  Zotero.Reader.registerEventListener("renderTextSelectionPopup",onSelection,id);
  observer=Zotero.Notifier?.registerObserver({
    notify(event,type,ids){
      if(type==="item"&&["modify","delete","trash"].includes(event)){
        for(const id of ids)Paper.invalidate(id);
        for(const [key,m] of paperCache)if(ids.some(id=>key==="f:"+id||key==="i:"+id||m.doc?.id===id||m.parentID===id)){
          if(event==="modify"){m.doc=null;continue;}
          m.job?.abort();paperCache.delete(key);
        }
      }
      if(type==="tab" && ["select","add","load","close"].includes(event))
        for(const win of menus.keys())win.setTimeout(()=>follow(win),350);
    }
  },["tab","item"],"leafread");
  for (const win of Zotero.getMainWindows()) attach(win);
}
function onMainWindowLoad({window}) { attach(window); }
function onMainWindowUnload({window}) { detach(window); }
function shutdown() {
  running=false;
  if(observer) Zotero.Notifier.unregisterObserver(observer);
  observer=null;
  for(const m of paperCache.values())m.job?.abort();
  paperCache.clear();Paper.invalidate();
  Metrics.uninstall();
  MCP.uninstall();
  Zotero.Reader.unregisterEventListener("renderTextSelectionPopup",onSelection);
  for (const win of [...menus.keys()]) detach(win);
  for (const node of popups) node.remove();
  popups.clear();
  secrets={chat:"",light:"",embedding:"",openalex:"",translator:""};
}
