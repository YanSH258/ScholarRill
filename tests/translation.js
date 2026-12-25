const assert=require("node:assert/strict"),fs=require("fs");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
let p={},requests=[];
const Services={prefs:{getStringPref:(k,d)=>k.endsWith(".profiles")?JSON.stringify(p):d}};
const fetch=async (url,opts)=>{
 requests.push({url,opts,body:JSON.parse(opts.body)});
 return {ok:true,json:async()=>({tgt_text:"小牛结果",translatedText:"自托管结果",choices:[{message:{content:"模型结果"}}]})};
};
const {L,keys}=eval(load("templates")+load("core")+";({L:LR,keys:secrets})");
(async()=>{
 p.chat={base:"https://example.invalid/v1",model:"synthetic"};
 keys.chat="mock-chat";keys.translator="mock-translation";
 p.translator={kind:"niu",base:"https://api.niutrans.com/NiuTransServer/translation",target:"zh"};
 assert.equal(await L.translate("sample","not to send"),"小牛结果");
 assert.deepEqual(requests[0].body,{from:"auto",to:"zh",apikey:"mock-translation",src_text:"sample"});
 assert.equal(requests[0].opts.redirect,"error");assert.ok(!requests[0].url.includes("mock"));
 p.translator.base="https://other.invalid";
 await assert.rejects(L.translate("abc"),/地址/);
 p.translator={kind:"libre",base:"http://localhost:5000/translate",target:"ja"};
 assert.equal(await L.translate("paper"),"自托管结果");
 assert.deepEqual(requests[1].body,{q:"paper",source:"auto",target:"ja",format:"text",api_key:"mock-translation"});
 p.translator={kind:"llm"};p.light={base:"http://127.0.0.1:11434/v1",model:"local"};
 assert.equal(await L.translate("paper"),"模型结果");assert.equal(requests[2].opts.headers.Authorization,undefined);
 console.log("PASS NiuTrans / LibreTranslate / local LLM routing and credential isolation");
})().catch(e=>{console.error(e);process.exitCode=1});
