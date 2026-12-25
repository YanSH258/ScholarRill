const assert=require("node:assert/strict"),fs=require("node:fs");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
const {D,Q}=eval(load("discovery")+load("quality")+";({D:Discover,Q:Quality})");
const row={name_key:"a journal",issn:"1234-5678",eissn:"2345-6789",cas_zone:2,jcr_quartile:"Q1",impact_factor:5.3};
const idx=Q.index([row]);
const metrics=idx({journal:"Other",issns:["23456789"]});
assert.equal(metrics.cas,2);assert.equal(metrics.via,"ISSN");
assert.equal(idx({journal:"A JOURNAL"}).impact,5.3);
const topIdx=Q.index([{...row,cas_zone:1,cas_top:1,cas_category:"材料科学"}]);
const topM=topIdx({issns:[row.issn]});
assert.equal(topM.top,true);assert.equal(topM.category,"材料科学");
assert(Q.describe(topM).includes("中科院 1 区 Top")&&Q.describe(topM).includes("材料科学"));
assert.equal(idx({journal:"A Journal",issns:["7777-2222"]}),null);
assert.equal(Q.index([row,{...row,name_key:"another"}])({issns:[row.issn]}),null);
const paper={metrics,year:2023,citations:100,abstract:"text"};
assert(Q.accepts(paper,{cas:2,jcr:1,impact:5.3,citations:100,abstract:true}));
for(const f of [{cas:1},{impact:6},{citations:101}])assert(!Q.accepts(paper,f));
assert(!Q.accepts({},{jcr:1}));assert(Q.accepts({},{}));
assert(Q.weight(paper)>Q.weight({...paper,metrics:null,abstract:""}));
assert(Q.weight(paper)<10);
const controller=()=>new AbortController(),secrets={openalex:"dummy"};
const Zotero={DataDirectory:{dir:"C:\\fixture"}};
let closed=false,queries=0;
const win={ChromeUtils:{importESModule:()=>({Sqlite:{openConnection:async opt=>{
  assert.equal(opt.readOnly,true);return {execute:async(sql,values)=>{
    assert(sql.startsWith('SELECT '));assert(sql.includes('?'));assert(!sql.includes("a journal"));queries++;
    return [{getResultByName:k=>row[k]}];
  },close:async()=>{closed=true}};
}}})}};
let crossref=0;
async function fetch(url,opts){
 const u=new URL(url);
 if(u.hostname==="api.openalex.org"){
   assert.equal(opts.headers.Authorization,"Bearer dummy");
   return Response.json({results:[{doi:"10.1111/wrong",abstract_inverted_index:{wrong:[0]}}]});
 }
 assert(!opts.headers.Authorization);
 if(u.hostname==="www.ebi.ac.uk")return Response.json({resultList:{result:[
   {doi:"10.1111/a",abstractText:"<b>evidence</b> ".repeat(20)},
   {doi:"10.1111/b",isRetracted:"Y",abstractText:"withdrawn".repeat(30)}]}});
 crossref++;
 if(crossref===1)return new Response(null,{status:404});
 return Response.json({message:{DOI:"10.1111/d",abstract:"evidence ".repeat(20)}});
}
(async()=>{
 const p={journal:"A journal",issns:[row.issn]};
 await Q.local([p],win,controller().signal);
 assert.equal(p.metrics.impact,5.3);assert(closed&&queries===3);
 const papers=["a","b","c","d","e"].map(k=>({doi:"10.1111/"+k,abstract:k==="e"?"keep":""}));
 const n=await D.enrich(papers,{controller},controller().signal,new Set(),()=>{});
 assert.equal(n,2);assert.equal(papers[0].abstractSource,"Europe PMC");
 assert(papers[1].retracted);assert(!papers[2].abstract);assert.equal(papers[3].abstractSource,"Crossref");assert.equal(papers[4].abstract,"keep");
 console.log("PASS read-only bound queries, ISSN conflicts, thresholds, bounded reranking, exact DOI, retraction, 404 continuation, credentials");
})().catch(e=>{console.error(e);process.exitCode=1});
