const fs=require("node:fs"),assert=require("node:assert/strict");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
const {D,Q}=eval(load("discovery")+load("quality")+";({D:Discover,Q:Quality})");
const secrets={},controller=()=>new AbortController();
const papers=fs.readFileSync(__dirname+"/epoxy-acceptance.md","utf8").split("\n").filter(l=>/^\| \d+/.test(l)).map(l=>({doi:l.split("[")[1].split("]")[0],title:l.split("|")[2].trim(),abstract:l.includes("仅标题")?"":"previously present"}));
(async()=>{
 const warnings=new Set();
 const added=await D.enrich(papers,{controller},controller().signal,warnings,()=>{});
 console.log({added,warnings:[...warnings],completed:papers.filter(p=>p.completed).map(p=>[p.doi,p.abstractSource,p.abstract.length])});
 assert.equal(papers.length,19);
 assert.equal(papers.filter(p=>p.abstract).length,13+added);
})().catch(e=>{console.error(e.message);process.exitCode=1});
