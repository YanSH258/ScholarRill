const assert=require("node:assert/strict"),fs=require("node:fs");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
const smart=eval(load("templates")+load("discovery")+load("quality")+load("smart")+";Smart");
const Services={prefs:{getStringPref:(_,d)=>d,setStringPref:()=>{}}},secrets={},controller=()=>new AbortController();
const opts={controller,q:"帮我找一下环氧树脂微观扩散机理研究的高质量文献",limit:30,source:"OpenAlex"};
const titles=["Epoxy diffusion mechanism","Epoxy diffusion overview","Diffusion on Mars","Epoxy mechanical strength","Epoxy diffusion experiment","Epoxy diffusion model","Water diffusion through epoxy resin"];
let calls=0;
async function fetch(url){
  calls++;assert.match(new URL(url).searchParams.get("search"),/epoxy/);
  return Response.json({results:titles.map((title,i)=>({id:"W"+i,title,cited_by_count:i===2?50000:1,is_retracted:i===5,abstract_inverted_index:{test:[0]}}))});
}
async function chat(turns){
 const {papers}=JSON.parse(turns[1].content);
 if(!papers)return JSON.stringify({queries:["epoxy diffusion","epoxy transport","epoxy diffusion"],groups:[{terms:["epoxy"]},{terms:["diffusion"]}]});
 assert.equal(papers.length,4);
 const items=papers.map(({id,title})=>({id,score:title.includes("overview")?5:9,zh:"翻译",summary:"简述",why:"依据"}));
 items.push(items[papers.findIndex(p=>p.title.includes("experiment"))]);
 return JSON.stringify({items});
}
(async()=>{
 const r=await smart.run(opts,controller().signal,()=>{},chat);
 assert.equal(calls,2);assert.deepEqual(r.rows.map(x=>x.title).sort(),[titles[0],titles[6]].sort());
 assert.match(r.warnings.join(),/评分无效/);
 const gated=await smart.run({...opts,quality:{cas:2,impact:4},metrics:async rows=>{
   for(const p of rows)if(p.title===titles[6])p.metrics={cas:2,impact:5};
 }},controller().signal,()=>{},async turns=>{
   const {papers}=JSON.parse(turns[1].content);
   if(!papers)return chat(turns);
   assert.equal(papers.length,1);assert.equal(papers[0].title,titles[6]);
   assert(!turns[1].content.includes("impact"));
   return JSON.stringify({items:[{id:1,score:8,zh:"译名",why:"证据",summary:"摘要"}]});
 });
 assert.equal(gated.rows.length,1);
 const ranked=await smart.run({...opts,metrics:async rows=>{
   rows.find(p=>p.title===titles[6]).metrics={cas:1,jcr:1,impact:20};
 }},controller().signal,()=>{},async turns=>{
   const {papers}=JSON.parse(turns[1].content);
   if(!papers)return chat(turns);
   return JSON.stringify({items:papers.map(p=>({id:p.id,score:p.title===titles[0]?9:8,zh:"译名",why:"证据",summary:"摘要"}))});
 });
 assert.equal(ranked.rows[0].title,titles[0]);assert.equal(ranked.rows[1].title,titles[6]);
 await assert.rejects(smart.run(opts,controller().signal,()=>{},async()=>"not JSON"),/有效/);
 const c=controller();c.abort();await assert.rejects(smart.run(opts,c.signal,()=>{},chat),/取消/);
 console.log("PASS multi-query, dedup, concept gate, irrelevant high citations, retraction, threshold, duplicate rating, malformed plan, cancel");
})().catch(e=>{console.error(e);process.exitCode=1});
