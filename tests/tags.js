const assert=require("node:assert/strict"),fs=require("node:fs");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
const prefs={};
const Services={prefs:{getStringPref:(k,d)=>k in prefs?prefs[k]:d,setStringPref:(k,v)=>prefs[k]=v}};
const Zotero={Items:{get:id=>id===9?item:null}};
global.fetch=async()=>({ok:true,json:async()=>({choices:[{message:{content:'{"tags":["第一性原理","DFT","第一性原理","bad!"]}'}}]})});
const {T,setKey,L}=eval(load("templates")+load("vault")+load("core")+load("notes")+load("paper")+load("tags")+";({T:Tags,setKey:k=>secrets.chat=k,L:LR})");
const item={id:9,deleted:false,tags:["DFT"],getField:k=>({title:"Synthetic paper",abstractNote:"Sample abstract"}[k]||""),
  getTags:()=>item.tags.map(tag=>({tag})),addTag:t=>{if(!item.tags.includes(t))item.tags.push(t)},removeTag:t=>{item.tags=item.tags.filter(x=>x!==t)},async saveTx(){}};
(async()=>{
  T.setVocab("HAP = hydroxyapatite, 羟基磷灰石");
  assert.deepEqual(T.clean(["Hydroxyapatite","羟基磷灰石","HAP"]),["HAP"]);
  assert.throws(()=>T.setVocab("HAP = x\\nTCP = x".replace("\\n","\n")),/重复/);
  assert.deepEqual(T.setVocab("第一性原理, DFT，表面化学;DFT"),["第一性原理","DFT","表面化学"]);
  prefs["extensions.leafread.profiles"]=JSON.stringify({chat:{base:"https://test.invalid/v1",model:"mock"}});setKey("k");
  const proposed=await T.generate(item,L.chat,new AbortController().signal);
  assert.deepEqual(proposed,["第一性原理","DFT"]);
  const plan=T.plan(item,proposed);
  assert.deepEqual(plan.added,["第一性原理"],"existing tags are never added twice");
  const changed=await T.apply([plan]);
  assert.deepEqual(item.tags,["DFT","第一性原理"]);assert.equal(changed.length,1);assert.equal(T.lastUndo().length,1);
  await T.undo();
  assert.deepEqual(item.tags,["DFT"],"undo removes only what the plugin added");assert.equal(T.lastUndo().length,0);
  console.log("PASS tag vocabulary, model JSON validation, append-only plan, batch apply and undo");
})().catch(e=>{console.error(e);process.exitCode=1});
