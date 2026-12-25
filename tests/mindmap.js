const assert=require("node:assert/strict"),fs=require("node:fs");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
const prefs={};
const Services={prefs:{getStringPref:(k,d)=>k in prefs?prefs[k]:d,setStringPref:(k,v)=>prefs[k]=v}};
const Zotero={Libraries:{userLibraryID:1}};
const M=eval(load("templates")+load("notes")+load("mindmap")+";Mindmap");
assert.equal(M.wide("ab"),13.2);
assert.equal(M.wide("中文"),24);
assert.equal(M.wide("Mg²⁺"),M.wide("Mg")+13.2,"each narrow glyph counts 6.6, superscripts included");
const lines=M.wrap("hydroxyapatite doping first principles study",90,2);
assert.equal(lines.length,2);
for(const l of lines)assert.ok(M.wide(l)<=90,l);
assert.equal(M.wrap("short",300,1).length,1);
assert.equal(M.wrap("",300,2).join(""),"");
const cut=M.wrap("a".repeat(200),60,2);
assert.equal(cut.length,2);assert.ok(cut[1].endsWith("…"),"a line that cannot fit is cut with an ellipsis");
const data={items:[
  {topic:"方法",claim:"PAW-PBE",page:3,quote:"q"},{topic:"方法",claim:"VASP",page:null,quote:""},
  {topic:"主要结果",claim:"<script>alert(1)</script>",page:5,quote:"q"},
  {topic:"局限",claim:"c",page:9,quote:"q"}]};
assert.deepEqual(M.groups(data).map(g=>[g.topic,g.items.length]),[["方法",2],["主要结果",1],["局限",1]]);
const svg=M.toSvg("T<i>tle & more",data);
assert.ok(svg.startsWith("<?xml"));assert.ok(svg.includes("<svg"));
assert.ok(!svg.includes("<script>")&&svg.includes("&lt;script&gt;alert(1)&lt;/script&gt;"),"exported text is escaped");
assert.ok(svg.includes("T&lt;i&gt;tle &amp; more"));
assert.equal((svg.match(/rx="10"/g)||[]).length,8,"root, three topics and four leaves, each drawn once");
assert.ok(svg.includes("原文未定位"));
const folded=M.toSvg("T",data,{folded:new Set(["方法"])});
assert.ok(!folded.includes("PAW-PBE")&&folded.includes("VASP")===false,"a folded topic hides its leaves");
console.log("PASS width estimate, wrapping and ellipsis, grouping, SVG escaping, fold state in export");
