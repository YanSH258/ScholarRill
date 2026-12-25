const assert=require("node:assert/strict"),fs=require("node:fs");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
const prefs={},columns=[],sections=[],removedColumns=[],removedSections=[];
let refreshes=0;
const Services={prefs:{getStringPref:(k,d)=>k in prefs?prefs[k]:d,setStringPref:(k,v)=>prefs[k]=v}};
const row={getResultByName:k=>({name_key:"example journal",issn:"1234-5678",eissn:"",cas_zone:1,jcr_quartile:"Q1",impact_factor:7.5})[k]};
global.window={ChromeUtils:{importESModule:()=>({Sqlite:{openConnection:async()=>({execute:async()=>[row],close:async()=>{}})}})}};
const Zotero={Libraries:{userLibraryID:1},DataDirectory:{dir:"/fixture"},getMainWindow:()=>window,
  ItemTreeManager:{registerColumn:o=>{columns.push(o);return "p-"+o.dataKey},unregisterColumn:k=>removedColumns.push(k),refreshColumns:()=>refreshes++},
  ItemPaneManager:{registerSection:o=>{sections.push(o);return o.paneID},unregisterSection:id=>removedSections.push(id)},
  Notifier:{registerObserver:()=>1,unregisterObserver(){}}};
const M=eval(load("theme")+load("templates")+load("notes")+load("quality")+load("metrics")+";Metrics");
const N=eval(load("templates")+load("notes")+";Notes");
(async()=>{
  global.AbortController=undefined;
  M.install();M.install();
  assert.equal(columns.length,3);assert.equal(sections.length,1);
  assert.deepEqual(columns.map(c=>c.dataKey),["leafread-cas","leafread-jcr","leafread-if"]);
  assert.equal(sections[0].header.l10nID,"leafread-section-header");
  const item={id:9,deleted:false,isRegularItem:()=>true,getField:k=>({publicationTitle:"Example Journal",ISSN:"1234-5678",extra:""}[k]||"")};
  assert.equal(columns[0].dataProvider(item),"");
  const metrics=await M.forItem(item);
  assert.deepEqual(metrics,{cas:1,jcr:1,impact:7.5,source:"ScholarRill 本地库",via:"ISSN"});
  assert.equal(M.text(item,"cas"),"1 区");assert.equal(M.text(item,"jcr"),"Q1");assert.equal(M.text(item,"if"),"7.5");
  const ctx=N.context(item,null,{items:[]},{metrics});
  assert.equal(ctx.cas_rank,"1区");assert.equal(ctx.jcr,"Q1");assert.equal(ctx.jif,"7.5");
  function node(){return {ownerDocument:doc,style:{},children:[],append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a},addEventListener(k,f){this[k]=f}}}
  const doc={defaultView:window,createElementNS:node},body=node();
  const flat=n=>[n.textContent,...n.children.map(flat)].join(" ");
  const section=sections[0],fresh={...item,id:17};
  section.onRender({body,item:fresh});
  assert.match(flat(body),/查询中/);
  const wait=body.children[0].children.at(-1).click();
  await body.children[0].children.at(-1).click();await wait;
  assert.match(flat(body),/7.5/);assert.doesNotMatch(flat(body),/查询中/);
  const empty={...item,id:18,getField:()=>""};
  section.onRender({body,item:empty});section.onRender({body,item});
  await M.forItem(empty);assert.match(flat(body),/7.5/);
  const open=window.ChromeUtils.importESModule;
  window.ChromeUtils.importESModule=()=>{throw Error()};
  await body.children[0].children.at(-1).click();assert.match(flat(body),/读取失败/);
  window.ChromeUtils.importESModule=open;
  await body.children[0].children.at(-1).click();assert.match(flat(body),/7.5/);
  // a changed journal invalidates the cached row
  item.getField=k=>k==="publicationTitle"?"Other Journal":"";
  assert.equal(M.text(item,"cas"),"");
  M.uninstall();
  assert.equal(removedColumns.length,3);assert.equal(removedSections.length,1);
  console.log("PASS metric columns/section registration, lazy cache, note metadata, invalidation, cleanup");
})().catch(e=>{console.error(e);process.exitCode=1});
