// Isolated test host for the workbench, the reader panel and the popover.
// No Zotero profile, library or real API is reached: every host object is a stand-in defined here.
const notes=[], prefs={}, listeners=new Map(), logins=[], launched=[], picks=[], created=[], registeredColumns=[], registeredSections=[], unregisteredColumns=[], unregisteredSections=[];
let columnRefreshes=0;
let editable=true, confirmAnswer=true, clipboard="", pickResult=null;
const field=(o,k)=>(k in o?o[k]:"");
const parent={id:41,key:"PARENT",libraryID:5,isRegularItem:()=>true,parentID:null,deleted:false,collections:[],tagList:["existing"],
  getField:k=>field({title:"Synthetic paper",abstractNote:"Sample abstract",citationKey:"",DOI:""},k),isEditable:()=>editable,
  inCollection:id=>parent.collections.includes(id),addToCollection:id=>parent.collections.push(id),async saveTx(){},
  getTags:()=>parent.tagList.map(tag=>({tag})),addTag:t=>{if(!parent.tagList.includes(t))parent.tagList.push(t)},removeTag:t=>{parent.tagList=parent.tagList.filter(x=>x!==t)}};
const attachment={id:42,key:"ATTACH",parentID:41,libraryID:5,isRegularItem:()=>false,isPDFAttachment:()=>true,deleted:false,
  getField:k=>field({title:"paper.pdf"},k)};
const collection={id:7,key:"COLL",name:"测试分类",libraryID:5,parentID:null,deleted:false};
const items=new Map([[41,parent],[42,attachment]]);
// the whole document and the per-page reads must agree, or quote verification fails
const pdfPages=["page 1","page 2 The measured density was 3.12 g/cm3. Sample synthetic mineral","page 3"];
const Zotero={
  Feeds:{getAll:()=>[{id:19,name:"Synthetic Feed"}]},
  FeedItems:{getAll:async()=>["HAP study","Unrelated"].map((t,i)=>({dateAdded:new Date().toISOString().slice(0,19).replace("T"," "),key:"X"+i,isRegularItem:()=>true,getCreators:()=>[],getField:k=>field({title:t,abstractNote:"Magnesium doping",DOI:"10.1111/rss"+i},k)}))},
  initializationPromise:Promise.resolve(),getMainWindow:()=>window,getMainWindows:()=>[window],
  Reader:{
    registerEventListener:(name,fn)=>listeners.set(name,fn),
    unregisterEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name);},
    getByTabID:id=>id==="pdf"?{itemID:42}:null,
    open:async(id,{pageIndex}={})=>{Zotero.Reader.lastOpen=[id,pageIndex]}
  },
  Items:{get:id=>items.get(id)||null,getAll:async()=>[...items.values()]},
  Libraries:{userLibraryID:5,get:()=>({editable:true}),getAll:()=>[]},
  Collections:{getByLibrary:()=>[collection],get:id=>id===7?collection:null},
  Item:class {
    constructor(type){this.type=type;this.id=100+created.length;this.itemTypeID=1;this.fields={};this.creators=[];this.collections=[];this.parentKey=null;this.tagList=[]}
    setField(k,v){this.fields[k]=v}
    getField(k){return this.fields[k]||""}
    setCreators(c){this.creators=c}
    setCollections(ids){this.collections=[...ids]}
    inCollection(id){return this.collections.includes(id)}
    addToCollection(id){if(!this.collections.includes(id))this.collections.push(id)}
    getTags(){return this.tagList.map(tag=>({tag}))}
    addTag(t){if(!this.tagList.includes(t))this.tagList.push(t)}
    removeTag(t){this.tagList=this.tagList.filter(x=>x!==t)}
    isRegularItem(){return this.type!=="note"&&!this.isPDFAttachment()}
    isPDFAttachment(){return false}
    setNote(html){this.html=html}
    addRelatedItem(item){this.related=item}
    async saveTx(){items.set(this.id,this);created.push(this);if(this.type==="note")notes.push(this)}
  },
  ItemTreeManager:{registerColumn:o=>{registeredColumns.push(o);return 'prefixed-'+o.dataKey},unregisterColumn:k=>unregisteredColumns.push(k),refreshColumns:()=>{columnRefreshes++}},
  ItemPaneManager:{registerSection:o=>{registeredSections.push(o);return o.paneID},unregisterSection:id=>unregisteredSections.push(id)},
  ItemFields:{getID:k=>k,isValidForType:()=>true},
  Utilities:{cleanAuthor:(name,creatorType)=>{const parts=String(name).trim().split(/\s+/);return {firstName:parts.slice(0,-1).join(" "),lastName:parts.at(-1)||name,creatorType}}},
  Notifier:{registerObserver:()=>({id:1}),unregisterObserver(){}},
  launchURL:url=>launched.push(url),
  DataDirectory:{dir:"/fixture"},
  Server:{Endpoints:{}},Prefs:{get:k=>k==='httpServer.port'?23119:''},version:'10.0.11',
  PDFWorker:{getFullText:async(id,pages)=>({text:Array.isArray(pages)?pdfPages[pages[0]]:pdfPages.join("\f"),totalPages:pdfPages.length})},
  File:{
    putContentsAsync:async(path,text)=>{picks.push({path,text});return path},
    getContentsAsync:async()=>"{}"
  },
  FilePicker:class {
    // the constants sit on the prototype in Zotero 10, with these values
    constructor(){this.mode="";this.file=null}
    init(win,title,mode){this.title=title;this.mode=mode}
    appendFilter(label,filter){this.filter=filter}
    async show(){if(pickResult){Object.assign(this,pickResult);pickResult=null;}return this.file?this.returnOK:this.returnCancel}
  }
};
Object.assign(Zotero.FilePicker.prototype,{modeOpen:0,modeSave:1,modeGetFolder:2,modeOpenMultiple:3,returnOK:0,returnCancel:1,returnReplace:2});
window.ChromeUtils={importESModule:()=>({FilePicker:Zotero.FilePicker,Sqlite:{openConnection:async()=>({execute:async()=>[],close:async()=>{}})}})};
window.Zotero_Tabs={selectedID:"library",tabs:[],
  add({onClose,title}){
    const container=document.createElement('div');container.style.cssText='height:600px;width:1000px;display:flex';document.getElementById('tabs').append(container);
    const tab={id:"tab"+Zotero_Tabs.tabs.length,container,title,close:onClose};Zotero_Tabs.tabs.push(tab);
    return tab;
  },
  select(id){Zotero_Tabs.selectedID=id},
  close(id){const i=Zotero_Tabs.tabs.findIndex(t=>t.id===id);if(i<0)return;const [tab]=Zotero_Tabs.tabs.splice(i,1);tab.close?.();tab.container.remove()}
};
window.ZoteroPane={getSelectedItems:()=>[parent],getSelectedCollection:()=>null};
const Services={
  prefs:{getStringPref:(k,d)=>k in prefs?prefs[k]:d,setStringPref:(k,v)=>prefs[k]=v},
  logins:{
    findLogins:(origin,_,realm)=>logins.filter(l=>l.origin===origin&&l.httpRealm===realm),
    addLoginAsync:async info=>{logins.push(info)},
    modifyLogin:(old,neo)=>{logins.splice(logins.indexOf(old),1,neo)},
    removeLogin:l=>{logins.splice(logins.indexOf(l),1)}
  }
};
window.Components={classes:{"@mozilla.org/login-manager/loginInfo;1":{createInstance:()=>({init(origin,_,realm,user,pass){Object.assign(this,{origin,httpRealm:realm,username:user,password:pass})}})}},
  interfaces:{nsILoginInfo:null}};
window.confirm=()=>confirmAnswer;
Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>{clipboard=t}}});
document.createXULElement=()=>document.createElement("button");
// The reader notifies the main window that text was selected: params mirrors Zotero's own event.
function select(text,extra={}) {
  let added=null;
  listeners.get("renderTextSelectionPopup")({reader:{itemID:42,_window:window,_iframe:document.getElementById('reader')},
    params:{rect:[200,100,330,124],annotation:{text,position:[1]},...extra},append:node=>{added=node;document.getElementById('reader').append(node)}});
  return added;
}
const openSelection=async(text,extra)=>{select(text,extra).click();await new Promise(r=>setTimeout(r,0));};
function command(i){
  if(i){document.querySelector('#zotero-tb-search').previousElementSibling.click();}
  else {
    if(ReaderPanel.isOpen(window))ReaderPanel.close(window);
    ReaderPanel.open(window,Zotero_Tabs.selectedID==="pdf"?attachment:parent);
  }
}
