const assert=require("node:assert/strict"),fs=require("node:fs");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
const prefs={};
const Services={prefs:{getStringPref:(k,d)=>k in prefs?prefs[k]:d,setStringPref:(k,v)=>prefs[k]=v}};
const T=eval(load("templates")+";Templates");
// fills
assert.match(T.get("translate"),/\{\{language\}\}/);
assert.throws(()=>T.fill("translate",{language:"简体中文"}),/缺少变量：glossary/);
assert.doesNotMatch(T.fill("translate",{language:"简体中文",glossary:""}),/\{\{/);
const deepPrompt=T.fill("deep",{fields:T.fieldList()});
for(const category of ["研究问题","方法","关键参数","主要结果","局限","创新点"])assert.ok(deepPrompt.includes('"'+category+'"'),category);
// overrides and reset
T.set("translate","只回译文 {{language}}{{glossary}}");
assert.equal(T.get("translate"),"只回译文 {{language}}{{glossary}}");
T.set("translate","   ");
assert.match(T.get("translate"),/译为\{\{language\}\}/);
assert.throws(()=>T.set("nope","x"),/未知提示词/);
// a user variable the program cannot supply is reported as unknown by the studio
assert.deepEqual(T.names("a {{language}} b {{nope}} c {{fields}}").sort(),["fields","language","nope"]);
// quick questions
assert.equal(T.quick().length,5);
T.setQuick([{name:" 方法 ",text:" 用了什么方法 "},{name:"",text:" dropped "}]);
assert.deepEqual(T.quick(),[{name:"方法",text:"用了什么方法"}]);
T.setQuick(null);
assert.equal(T.quick().length,5);
// glossary
T.setGlossary("cutoff energy=截断能\n# a comment\n\n=dropped\nx=y=z\nCutoff Energy=重复");
assert.deepEqual(T.glossary(),[{src:"cutoff energy",dst:"截断能"},{src:"x",dst:"y=z"}]);
assert.match(T.glossaryLines(T.glossary()),/cutoff energy → 截断能/);
assert.equal(T.glossaryLines(""),"");
// layouts
assert.deepEqual(T.layouts().map(l=>l.id),["general","materials"]);
T.setActive("materials");assert.equal(T.active(),"materials");
T.setLayouts([{id:"one",name:"One",body:"## A\n{{methods}}"}]);
assert.deepEqual(T.layouts(),[{id:"one",name:"One",body:"## A\n{{methods}}"}]);
// language
T.setLanguage("English");assert.equal(T.language(),"English");T.setLanguage("");assert.equal(T.language(),"简体中文");
// import: invalid, partial and unknown keys
assert.throws(()=>T.importBundle("not json"));
assert.throws(()=>T.importBundle(JSON.stringify({layouts:[{id:"x",name:"X",body:" "}]})),/没有可用的笔记版式/);
T.importBundle(JSON.stringify({prompts:{translate:"T {{language}}{{glossary}}",bogus:"x",judge:42},quick:[{name:"q",text:"t"}],layouts:[{id:"a",name:"A",body:"## A\n{{results}}"},{id:"b!",name:"B",body:"## B\n{{novelty}}"}],activeLayout:"b"}));
assert.equal(T.get("translate"),"T {{language}}{{glossary}}");
assert.equal(T.get("judge")!==42,true);
assert.deepEqual(T.quick(),[{name:"q",text:"t"}]);
assert.deepEqual(T.layouts().map(l=>l.id),["a","b"]);
assert.equal(T.active(),"b");
// the exported bundle never carries keys, and round-trips
const bundle=JSON.parse(T.bundle());
assert.deepEqual(Object.keys(bundle).sort(),["activeLayout","layouts","prompts","quick"]);
assert.equal(bundle.prompts.translate,"T {{language}}{{glossary}}");
console.log("PASS template variables, missing-variable error, overrides, quick list, glossary, layouts, language, import validation, key-free bundle");
