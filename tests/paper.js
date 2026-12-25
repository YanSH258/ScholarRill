const assert=require("node:assert/strict"),fs=require("node:fs");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
const prefs={};
const Services={prefs:{getStringPref:(k,d)=>k in prefs?prefs[k]:d,setStringPref:(k,v)=>prefs[k]=v}};
let fullText={text:"page one\fpage two\fpage three",totalPages:3},calls=0;
const attachment={id:42,isPDFAttachment:()=>true,getField:()=>"paper.pdf"};
const parent={id:41,libraryID:1,getBestAttachment:async()=>null};
const Zotero={Libraries:{userLibraryID:1},Items:{get:id=>id===42?attachment:id===41?parent:null},
  PDFWorker:{getFullText:async(id,pages)=>{calls++;return Array.isArray(pages)?{text:"page "+(pages[0]+1)}:fullText;}}};
const P=eval(load("templates")+load("vault")+load("core")+load("notes")+load("paper")+";Paper");
assert.equal(P.visualPages(["Fig. 1. Model","Fig. 3. Density","Table 3: Rate"],"分析图3",1),"2");
assert.equal(P.visualPages(["Fig. 1. Model","Fig. 3. Density","Table 3: Rate"],"解释表3",1),"3");
assert.equal(P.visualPages(["A","B"],"这张图表",2),"2");
assert.equal(P.visualPages(["A","B"],"第2页",1),"2");
assert.deepEqual(P.pageNumbers("2，4-5,4",6),[2,4,5]);
for(const bad of ["", "0", "3-2", "1-5", "1,7", "1.5"])assert.throws(()=>P.pageNumbers(bad,6));
(async()=>{
  // pages are packed into request-sized groups without ever crossing the limit
  const big=Array.from({length:4},()=> "x".repeat(9000));
  const groups=P.batches(big);
  assert.equal(groups.length,4);
  for(const g of groups)assert.ok(g.map(p=>p.text).join("").length<=12000);
  assert.equal(P.batches(["a","","b"]).length,1,"blank pages take no group");
  // a finding counts only when its quote is on the page it names
  const group=[{page:4,text:"The measured  density was 3.12 g/cm3."},{page:5,text:"something else"}];
  const raw=JSON.stringify({findings:[
    {topic:"关键参数",claim:" 密度 3.12 ",page:4,quote:"density was 3.12 g/cm3."},
    {topic:"方法",claim:"not on that page",page:5,quote:"density was 3.12 g/cm3."},
    {topic:"主要结果",claim:"no quote",page:4,quote:""}]});
  const items=P.parse(raw,group);
  assert.deepEqual(items.map(i=>[i.page,i.claim,i.quote]),[[4,"密度 3.12","density was 3.12 g/cm3."],[null,"not on that page",""],[null,"no quote",""]]);
  assert.throws(()=>P.parse('{"nope":[]}',group),/findings/);
  assert.throws(()=>P.parse('{"findings":[{"claim":5}]}',group),/缺少内容/);
  assert.throws(()=>P.parse("not json",group),/有效 JSON/);
  // without a PDF the title and abstract become a single page
  const abs=await P.load({id:41,fileID:null,text:"Title\n\nAbstract text"});
  assert.equal(abs.abstractOnly,true);assert.equal(abs.groups[0][0].page,P.abstractPage);assert.equal(abs.pages.length,1);
  assert.equal(await P.pageText(abs,1),"");
  // with a PDF whose cached text lost blank pages, every page is fetched one by one
  calls=0;fullText={text:"page one\fpage three",totalPages:3};
  const doc=await P.load({id:41,fileID:42,title:"T"});
  assert.equal(calls,4,"one whole-document call then three per-page calls");
  assert.deepEqual(doc.pages,["page 1","page 2","page 3"]);
  assert.equal(doc.abstractOnly,false);
  const again=await P.load({id:41,fileID:42,title:"T"});assert.equal(again,doc);assert.equal(calls,4);
  P.invalidate(42);
  calls=0;fullText={text:"",totalPages:1};
  await assert.rejects(P.load({id:41,fileID:42,text:""}),/未提取出文字/);
  const broken=await Zotero.PDFWorker.getFullText;
  Zotero.PDFWorker.getFullText=async()=>{throw Error("encrypted");};
  await assert.rejects(P.load({id:41,fileID:42,text:"Title"}),/无法读取 PDF/);
  Zotero.PDFWorker.getFullText=broken;
  const signal=new AbortController().signal,requests=[];
  const request=async (messages,signal,live)=>{
    requests.push(messages);
    live?.usage({prompt_tokens_details:{cached_tokens:123}});
    return JSON.stringify({answer:"结论 [[2]] 重复 [[2]] 无效 [[1]] 普通 [12]",quotes:[{page:3,quote:"不存在"},{page:2,quote:"page 2"}]});
  };
  const ask=(d,q,mode="auto",opts={},scope=null)=>P.respond(d,[],q,request,signal,scope,{mode,...opts});
  const first=await ask(doc,"总结全文");
  assert.equal(first.cached,false);assert.equal(first.hit,123);
  assert.equal(first.evidence.length,1);assert.equal(first.evidence[0].page,2);
  assert.equal(first.a,"结论 [[1]] 重复 [[1]] 无效 〔未定位〕 普通 [12]");
  const next=await P.respond(doc,[first,{q:"failed",error:"x"}],"继续",request,signal);
  assert.equal(next.cached,true);
  assert.equal(requests.length,2);assert.deepEqual(requests[0].slice(0,2),requests[1].slice(0,2));
  assert.deepEqual(requests[1].map(m=>m.role),["system","user","user","assistant","user"]);
  const long={pages:Array.from({length:18},(_,i)=>"sample ".repeat(600)+(i===13?"cutoff energy 500 eV":""))};
  assert.equal(P.batches(long.pages).length,9);
  const a=await ask(long,"这篇论文有什么创新点？");
  assert.equal(a.label,"全文问答");assert.equal(a.cached,false);assert.equal(requests.length,3);
  const b=await ask(long,"截断能是多少？");
  assert.equal(b.label,"全文问答");assert.equal(requests.length,4);
  assert.ok(requests.at(-1)[1].content.includes("500 eV"));assert.equal(b.scanned,18);
  await ask(long,"summary","fast",{}, {text:"selection",page:7});
  assert.equal(JSON.parse(requests.at(-1)[1].content).pages.length,18);
  assert.equal((await ask(long,"summary","auto",{windowSize:4096})).label,"超出窗口 · 相关片段");
  const follow=await P.respond(long,[{q:"参数",a:"500 eV [[1]]",evidence:[{page:14,quote:"cutoff energy 500 eV"}]}],"具体呢？",request,signal);
  assert.equal(follow.label,"追问 · 相关片段");
  assert.ok(requests.at(-1)[1].content.includes("500 eV"));assert.ok(requests.at(-1)[3].content.includes("cutoff energy"));
  const pinned=await P.respond(long,[a],"细节？",request,signal,null,{pinFull:true});
  assert.equal(pinned.scanned,18);
  await assert.rejects(P.respond(long,[],"q",request,signal,null,{pinFull:true,windowSize:4096}),/超过模型窗口/);
  const many=await P.respond(doc,Array.from({length:7},(_,i)=>({q:"q"+i,a:"a"+i})),"继续",request,signal);
  assert.equal(many.historyCount,7);assert.equal(requests.at(-1)[3].content,"a0");
  await assert.rejects(P.respond(doc,[],"q",async()=>"oops",signal),/有效 JSON/);
  await assert.rejects(P.respond(doc,[],"q",async()=>'{"answer":""}',signal),/未返回回答/);
  const stopped=new AbortController();stopped.abort();
  await assert.rejects(P.respond(doc,[],"q",request,stopped.signal),/取消/);
  const check=async turns=>{
    const str=atob(turns[0].content[0].file.file_data.split(",")[1]);
    const rgb={"1 0 0":"R","0 1 0":"G","0 0 1":"B","1 1 0":"Y","1 0 1":"M"};
    return JSON.stringify({code:str.match(/\((\d+)\) Tj/)[1],colors:[...str.matchAll(/(\d \d \d) rg/g)].map(m=>rgb[m[1]]).join("")});
  };
  assert.equal(await P.probe({btoa},{model:"vision"},check,signal),"");
  assert.equal(await P.probe({btoa},{model:"vision"},()=>assert.fail(),signal),"");
  assert.match(await P.probe({btoa},{model:"ignored"},async()=>"{}",signal),/未通过/);
  assert.match(await P.probe({btoa},{model:"busy"},async()=>{throw Error("HTTP 429");},signal),/429/);
  const numbers=await P.figures({numPages:10,getPage:async n=>({getTextContent:async()=>({items:[{str:n%2?"Table 1. Example":"Body"}]}),getOperatorList:async()=>({fnArray:[85],argsArray:[["id",n===10?500:10,500]]})})},signal);
  assert.deepEqual(numbers,[1,3,5,7,9,10]);
  const logo={numPages:2,getPage:async n=>({view:[0,0,600,800],getTextContent:async()=>({items:[{str:"See "},{str:"Figure 1"},{str:" for details."}]}),getOperatorList:async()=>({fnArray:[10,12,83,11],argsArray:[[],[90,0,0,n===1?20:300,0,0],["id",3000,720],[]]})})};
  assert.deepEqual(await P.figures(logo,signal),[2]);
  const oversized={pages:Array(20).fill("word ".repeat(3000))};
  await P.respond(oversized,[{q:"A",a:"B"}],"why?",async messages=>{
    assert.equal(JSON.parse(messages.at(-1).content[0].text).pages.length,20);
    return '{"answer":"verified"}';
  },signal,null,{media:{numbers,whole:true,parts:[],label:"test"}});
  // ---- deep reading
  const deep=await P.analyze(doc,"",async turns=>{
    const body=JSON.parse(turns[1].content);
    return JSON.stringify({findings:body.pages.flatMap(p=>[{topic:"方法",claim:"same",page:p.page,quote:p.text},{topic:"方法",claim:"same",page:p.page,quote:p.text}])});
  },()=>{});
  assert.deepEqual(deep.items.map(f=>f.page),[1,2,3],"identical claims on one page are merged once; the same claim on another page is kept");
  await assert.rejects(P.analyze(doc,"",async()=>'{"findings":[]}'),/未找到有依据/);
  console.log("PASS grouping, quote verification, abstract fallback, per-page PDF fallback, multi-turn history, citation bounds, scoped evidence, relevant groups, cancellation, deep-reading merge");
})().catch(e=>{console.error(e);process.exitCode=1});
