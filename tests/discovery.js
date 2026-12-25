const assert=require("node:assert/strict"),fs=require("node:fs");
const load=name=>fs.readFileSync(__dirname+"/../src/"+name+".js","utf8");
const {D,I,V}=eval(load("discovery")+load("library")+load("vault")+";({D:Discover,I:Intake,V:Vault})");
const secrets={openalex:"fixture"}, controller=()=>new AbortController();
let mockFail=false;
function oa(id,doi,title,refs=[]){return {id:"https://openalex.org/"+id,doi,title,publication_year:2023,referenced_works:refs,language:"en"};}
const seed=oa("W1","10.1234/seed","mineral",["https://openalex.org/W2"]);
seed.related_works=["https://openalex.org/W4"];
const b=oa("W2","10.1234/B","mineral test"),c=oa("W3","10.1234/C","mineral test",["W1"]),other=oa("W4","10.1234/other","related");
async function fetch(url,opts){
 const u=new URL(url);
 if(u.hostname==="www.ebi.ac.uk"){
   assert.equal(opts.headers.Authorization,undefined);
   const cursor=u.searchParams.get("cursorMark");
   assert.match(u.searchParams.get("query"),/SRC:MED/);
   const records=["Supplementary material", "A review of HAP","HAP 1","HAP 2","HAP 3","HAP 4"];
   const start=cursor==="*"?0:Number(cursor);
   return Response.json({nextCursorMark:String(start+2),resultList:{result:records.slice(start,start+2).map((title,i)=>({title,id:""+(start+i+1),source:"MED",journalInfo:{journal:{issn:"1234-5678"}}}))}});
 }
 if(u.hostname==="api.semanticscholar.org"){
   assert.equal(opts.headers.Authorization,undefined);
   return Response.json({data:[{paperId:"test",externalIds:{DOI:"10.1234/B"},abstract:"new text",title:b.title}]});
 }
 if(u.hostname==="api.crossref.org"){
   assert.equal(opts.headers.Authorization,undefined);
   return Response.json({message:{items:[{title:[b.title],DOI:"10.1234/b"}]}});
 }
 assert.equal(u.hostname,"api.openalex.org");
 assert.equal(opts.headers.Authorization,"Bearer fixture");
 if(mockFail)return new Response(null,{status:429});
 if(u.pathname!=="/works")return Response.json(seed);
 const f=u.searchParams.get("filter");
 return Response.json({results:!f?[b,c]:f.startsWith("cites:")?[c]:f.includes("W2")?[b]:[other]});
}
const db=[],collection={id:1,libraryID:1};
const Zotero={Libraries:{userLibraryID:1,get:()=>({editable:true})},Collections:{get:()=>collection},
 Items:{getAll:async()=>db},ItemFields:{isValidForType:()=>true,getID:k=>k},
 Item:class{setField(k,v){this[k]=v}getField(k){return this[k]}setCreators(){}setCollections(a){this.ids=a}
 isRegularItem(){return true}inCollection(id){return this.ids.includes(id)}async saveTx(){this.id=db.push(this)}},
 Utilities:{cleanAuthor:s=>s}};
let logins=[];
const Services={logins:{findLogins:(o,f,r)=>logins.filter(l=>l.httpRealm===r),
 addLoginAsync:async l=>logins.push(l),modifyLogin:(old,l)=>logins.splice(logins.indexOf(old),1,l),removeLogin:l=>logins.splice(logins.indexOf(l),1)}};
const Components={classes:{"@mozilla.org/login-manager/loginInfo;1":{createInstance:()=>({init(o,f,httpRealm,username,password){Object.assign(this,{httpRealm,username,password})}})}},interfaces:{}};
const p={remember:true,base:"https://fixture.invalid/v1"},profiles=()=>({chat:p});
(async()=>{
 await V.update("chat",null,p,"dummy");V.restore();assert.equal(secrets.chat,"dummy");
 await V.update("chat",p,p,"new");V.restore();assert.equal(secrets.chat,"new");
 await V.update("chat",p,null,"");assert.equal(logins.length,0);
 console.log("PASS isolated vault add, restore, replace and delete");
 const opts={q:"mineral",controller,limit:10,rounds:1};
 const go=o=>D.run({...opts,...o},controller().signal);
 let result=await go({});
 assert.equal(result.rows.length,2);
 assert.equal(result.rows.find(x=>x.doi.endsWith("/b")).sources.length,2);
 const multi=await go({sources:["Semantic Scholar","OpenAlex","Crossref"]});
 assert.equal(multi.rows.find(x=>x.doi==="10.1234/b").sources.length,3);
 const cursor=await go({sources:["PubMed"],limit:1,collect:true,extended:true,hideNotices:true,noReviews:true,journal:"Other;12345678"});
 assert.equal(cursor.rows.length,4);
 assert.equal(cursor.rows[0].title,"HAP 1");
 assert.equal((await go({sources:["PubMed"],journal:"Missing journal"})).rows.length,0);
 const survey=await go({sources:["OpenAlex"],expand:true});
 assert.ok(survey.rows.some(x=>x.links.length));
 assert.ok(survey.rows.some(x=>x.doi===b.doi.toLowerCase()));
 console.log("PASS survey, source fusion, supplementary/review exclusion, ISSN scope, cursor budget");
 mockFail=true;result=await go({});assert.equal(result.rows.length,1);assert.match(result.warnings[0],/429/);mockFail=false;
 assert.equal((await go({from:2025})).rows.length,0);
 result=await go({deep:true,q:seed.doi});
 assert.deepEqual(result.rows.flatMap(p=>p.links).sort(),["施引","关联","参考"].sort());
 assert.equal((await go({deep:true,q:seed.doi,direction:"施引"})).rows[0].id,"W3");
 console.log("PASS source isolation, DOI merge, same title distinct DOIs, 429 fallback, year, three graph directions");
 seed.referenced_works.push("W4");
 const paged=await go({deep:true,q:seed.doi,direction:"参考",paged:true,limit:1,page:2});
 assert.equal(paged.rows[0].id,"W4");
 const rows=result.rows;
 const commit=async()=>I.commit(await I.preview(rows,"1"),"1");
 assert.equal((await commit()).created,3);assert.equal((await commit()).reused,3);assert.equal(db.length,3);
 assert.ok((await I.preview([{title:"unknown",doi:""}],""))[0].blocked);
 let downloads=0;
 Zotero.Attachments={addFileFromURLs:async(item,urls)=>{downloads++;return urls[0]==="https://example.org/a.pdf";}};
 const pdf=D.normalize({...oa("W9","10.1234/test","OA test"),open_access:{is_oa:true,oa_url:"https://example.org/a.pdf"}},"OpenAlex");
 assert.equal((await I.commit(await I.preview([pdf],"1"),"1",true)).attached,1);
 await I.commit(await I.preview([pdf],"1"),"1",true);assert.equal(downloads,1);
 console.log("PASS import preview, target collection, repeated import, unresolved DOI");
 assert.equal(D.isTruncatedAbstract(""),true);
 assert.equal(D.isTruncatedAbstract("Truncated abstract text ending with..."),true);
 assert.equal(D.isTruncatedAbstract("A".repeat(90)+" without terminal punctuation"),true);
 assert.equal(D.isTruncatedAbstract("Complete sentence with proper ending period."),false);
 const fullAbs="This is a complete abstract sentence describing magnesium doped hydroxyapatite surface chemistry in full detail with proper ending.";
 const truncAbs="Truncated RSS excerpt about magnesium doped hydroxyapatite surface chemistry that cuts off...";
 assert.equal(D.isBetterAbstract(fullAbs,truncAbs),true);
 assert.equal(D.isBetterAbstract(truncAbs,fullAbs),false);
 assert.equal(D.isBetterAbstract("short",truncAbs),false);
 const savedFetch=fetch;
 fetch=async(url)=>{
   const u=new URL(url);
   if(u.hostname==="api.openalex.org"&&u.searchParams.get("filter")?.includes("10.1234/trunc")){
     const words=fullAbs.split(" "),idx={};
     words.forEach((w,i)=>{(idx[w] ||= []).push(i);});
     return Response.json({results:[{doi:"https://doi.org/10.1234/trunc",abstract_inverted_index:idx}]});
   }
   return savedFetch(url);
 };
 const enrichedRows=[
   {doi:"10.1234/trunc",title:"Truncated paper",abstract:truncAbs},
   {doi:"10.1234/keep",title:"Complete paper",abstract:fullAbs}
 ];
 const warns=new Set();
 const got=await D.enrich(enrichedRows,{controller},controller().signal,warns,()=>{});
 assert.equal(got,1);
 assert.equal(enrichedRows[0].abstract,fullAbs);
 assert.equal(enrichedRows[0].abstractSource,"OpenAlex");
 assert.equal(enrichedRows[0].truncatedAbstract,false);
 assert.equal(enrichedRows[1].abstract,fullAbs);
 assert.equal(enrichedRows[1].abstractSource,undefined);
 console.log("PASS truncated abstract detection and non-destructive enrichment");
})().catch(e=>{console.error(e);process.exitCode=1});
