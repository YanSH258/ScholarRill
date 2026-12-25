const assert=require("node:assert/strict"),fs=require("node:fs");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
const prefs={};
const Services={prefs:{getStringPref:(k,d)=>k in prefs?prefs[k]:d,setStringPref:(k,v)=>prefs[k]=v}};
const Zotero={Libraries:{userLibraryID:1}};
const {T,N}=eval(load("templates")+load("notes")+";({T:Templates,N:Notes})");
// every piece of model or paper text is escaped before it becomes HTML
const html=N.toHtml("<script>x()</script>\n\n**bold** *it* `code` [bad](javascript:alert(1)) [z](zotero://select/library/items/ABCD) [out](https://example.org/a?b=1)",{heading:"H <b>",sub:"s & t"});
assert.ok(!/<script>/.test(html)&&html.includes("&lt;script&gt;x()&lt;/script&gt;"));
assert.ok(html.includes("<strong>bold</strong>")&&html.includes("<em>it</em>")&&html.includes("<code>code</code>"));
assert.ok(!/javascript:/.test(html));
assert.ok(html.includes(`<a href="zotero://select/library/items/ABCD">z</a>`));
assert.ok(html.includes(`<a href="https://example.org/a?b=1" target="_blank" rel="noopener">out</a>`));
assert.ok(html.includes("<h2>H &lt;b&gt;</h2>")&&html.includes("<em>s &amp; t</em>"));
// structure
const doc=N.toHtml("# 一\n\n- a\n- b\n\n1. x\n2. y\n\n> quote\n\ntail",{heading:""});
assert.ok(doc.includes("<h2>一</h2><ul><li>a</li><li>b</li></ul><ol><li>x</li><li>y</li></ol><blockquote><p>quote</p></blockquote><p>tail</p>"),doc);
assert.equal(N.toHtml("",{heading:""}),"");
// underscore stays literal: chemical formulas such as Ca_10(PO_4)_6 must not turn italic
assert.ok(N.toHtml("Ca_10(PO_4)_6(OH)_2",{heading:""}).includes("Ca_10(PO_4)_6(OH)_2"));
// layout → ordered sections, and topics map onto variables
assert.deepEqual(N.sections("general").map(s=>s.variable),["questions","methods","params","results","limitations","novelty"]);
assert.deepEqual(N.sections("materials").map(s=>s.title),["计算软件与泛函","关键参数","研究体系与模型","核心定量结论","边界与未报告条件"]);
assert.equal(N.norm("研究方法与参数"),"方法");assert.equal(N.norm("whatever"),"主要结果");
// rendering with the sample context
const ctx=N.sampleContext(),md=N.render("general",ctx);
assert.doesNotMatch(md,/\{\{/);
assert.match(md,/## 关键参数\n- 平面波截断能 520 eV/);
assert.match(md,/## 创新点\n\*未报告\*/);
assert.match(md,/## 局限与不足\n- 未包含显式液态水分子动力学[^\n]*（PDF p\.9）/);
assert.match(N.render("materials",ctx),/## 核心定量结论\n- Mg²⁺/);
assert.match(N.renderBody("{{title}} | {{nope}}",ctx),/Mg 掺杂羟基磷灰石[^|]*\| \{\{nope\}\}/);
// metadata and jump links
const parent={libraryID:1,key:"PARENT1",getField:k=>({title:"T",DOI:"10.1/x",date:"2024-05-01",publicationTitle:"J",citationKey:"zhang2024"}[k]||""),getCreators:()=>[{firstName:"A",lastName:"B",creatorType:"author"}]};
const data={items:[{topic:"方法",claim:"c1",page:3,quote:"q1"},{topic:"局限",claim:"c2",page:null,quote:""}]};
const c1=N.context(parent,{key:"ATTACH1",libraryID:1},data,{links:true,metrics:{cas:1,top:true,jcr:1,impact:9.4}});
assert.equal(c1.title,"T");assert.equal(c1.year,"2024");assert.equal(c1.citekey,"zhang2024");assert.equal(c1.cas_rank,"1区 Top");assert.equal(c1.jcr,"Q1");assert.equal(c1.jif,"9.4");
assert.equal(c1.zotero,"zotero://select/library/items/PARENT1");
assert.match(c1.methods,/- c1（PDF p\.3） \[跳回 PDF p\.3\]\(zotero:\/\/open-pdf\/library\/items\/ATTACH1\?page=3\)\n  > q1/);
assert.equal(c1.limitations,"- c2");
const c2=N.context({...parent,libraryID:7},{key:"ATTACH1",libraryID:7},data,{links:true});
assert.match(c2.methods,/zotero:\/\/open-pdf\/groups\/7\/items\/ATTACH1\?page=3/);
assert.equal(c2.zotero,"zotero://select/groups/7/items/PARENT1");
// conversation and outline
const turns=[{q:"Q1 <x>",a:"A [[1]] and [[2]] and [[5]]",evidence:[{page:5,quote:"e1"},{page:null,quote:"e2"}]},{q:"Q2",a:"A2",evidence:[]}];
const tr=N.transcript("Title",turns);
assert.match(tr,/## 问：Q1 <x>/);assert.match(tr,/A （PDF p\.5） and \[未定位\] and \[未定位\]/);
assert.match(tr,/> PDF p\.5 「e1」/);assert.doesNotMatch(tr,/「e2」/);
const out=N.outline("T",data);
assert.match(out,/- T\n  - 方法\n    - c1（PDF p\.3）\n  - 局限\n    - c2/);
// file names
assert.equal(N.fileSafe('a/b:c*d?e"f<g>h|i\nj'),"a b c d e f g h i j");
assert.equal(N.fileSafe(""),"paper");
assert.ok(N.fileSafe("x".repeat(100)).length<=60);
console.log("PASS escaping, link policy, Markdown structure, layout sections, topic mapping, unreported sections, metadata, jump links, transcript, outline, file names");

T.setLayouts([{id:"custom",name:"custom",body:"## 反应条件\n{{topic_conditions}}"}]);
assert.ok(T.fieldList().includes("反应条件"));
const custom=N.context({getField:k=>k==="extra"?"Citation Key: Foo2026":""},null,{items:[{topic:"反应条件",claim:"温度 500 K"}]});
assert.equal(custom.citekey,"Foo2026");
assert.match(N.render("custom",custom),/500 K/);
