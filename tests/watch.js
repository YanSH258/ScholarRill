const fs=require("fs"),assert=require("node:assert/strict");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
const W=eval(load("discovery")+load("smart")+load("watch")+";Watch");
const secrets={},win={AbortController},s=new AbortController().signal;
let hits=0,fail=false,paging=false;const disk=new Map();
const Services={prefs:{getStringPref:(k,d)=>disk.get(k)||d,setStringPref:(k,v)=>disk.set(k,v),clearUserPref:k=>disk.delete(k)}};
const Zotero={Libraries:{userLibraryID:1},Items:{getAll:async()=>[{isRegularItem:()=>true,getField:n=>n==="DOI"?"10.1234/a":"Sample paper"}]}};
async function fetch(url,opts){
 hits++;
 if(url.includes("/works/https://"))return Response.json({id:"W1",title:"中文种子",related_works:["W2"]});
 const filter=new URL(url).searchParams.get("filter")||"";
 if(filter.startsWith("cites:"))return Response.json({results:[{id:"W8",referenced_works:["W1","W3"]}]});
 if(filter.startsWith("openalex:"))return Response.json({results:[{id:"W2",title:"关联"},{id:"W3",title:"共引"}]});
 if(process.argv.includes("--live"))return globalThis.fetch(url,opts);
 if(paging){
   if(new URL(url).searchParams.get("cursor")==="*")return Response.json({results:[{id:"W51",title:"HAP doping"},{id:"W52",title:"unrelated"}],meta:{next_cursor:"more"}});
   if(!fail)return Response.json({results:[{id:"W53",title:"doped hydroxyapatite"}]});
 }
 if(fail)return new Response(null,{status:429});
 return Response.json({results:[{id:"W1",doi:"10.1234/a",title:"epoxy diffusion"},{id:"W2",doi:"10.1234/b",title:"other epoxy diffusion"}]});
}
(async()=>{
 const journal=W.make("journal","0024-9297",1),topic=W.make("topic","epoxy diffusion",1);
 if(process.argv.includes("--live")){
   for(const r of [journal,topic]){
     const rows=await W.load(r,win,s);
     console.log(r.kind,rows.length,rows[0]?.journal,rows[0]?.date);
     assert(rows.length>0);
     if(r.kind==="journal")assert(rows.every(p=>p.issns.includes("0024-9297")));
   }
   return;
 }
 W.add(journal);W.add(topic);await W.refresh(win);
 assert.equal(W.read().items.length,2);assert.equal(W.read().items[0].tags.length,2);
 await W.refresh(win);assert.equal(hits,2);
 const last=W.read().rules[0].last;fail=true;await W.refresh(win,true);
 assert.equal(W.read().rules[0].last,last);assert.match(W.read().rules[0].error,/429/);
 fail=false;
 const net=await W.network(["10.1234/a"],win,s);
 assert.match(net.rows.find(x=>x.id==="W2").reason,/关联.*中文种子/);
 assert.match(net.rows.find(x=>x.id==="W3").reason,/中文种子.*W8/);
 const rec=await W.recommend("epoxy diffusion",win,s);
 assert.deepEqual(rec.rows.map(p=>p.doi),["10.1234/b"]);
 const r=W.make("journal","0024-9297",7);
 r.clock="08:30";r.groups=[{terms:["HAP","hydroxyapatite"]},{terms:["doping","doped"]}];
 r.last=new Date(2025,0,2,15).getTime();
 assert.equal(W.next(r),new Date(2025,0,9,8,30).getTime());
 W.save({rules:[r],items:[]});paging=fail=true;await W.refresh(win,true);
 assert.equal(W.read().rules[0].last,r.last);assert.equal(W.read().items.length,0);
 fail=false;await W.refresh(win,true);
 assert.equal(W.read().rules[0].added,2);assert.equal(W.read().items.length,2);
 await W.refresh(win,true);assert.equal(W.read().rules[0].added,0);
 const many={items:Array.from({length:800},(_,i)=>({title:"x".repeat(400),id:"W"+i})),rules:[r]};
 W.save(many);W.save(W.read());assert.deepEqual(W.read(),many);
 console.log("PASS weekly local clock, journal filters, cursor recovery, duplicate sync, 800 stored items");
 console.log("PASS due scheduling, duplicate merge, failure checkpoint, known DOI exclusion");
})().catch(e=>{console.error(e.message);process.exitCode=1});
