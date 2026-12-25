const assert=require("node:assert/strict"),fs=require("node:fs");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");
const prefs={},logins=[];
const Services={prefs:{getStringPref:(k,d)=>prefs[k]??d,setStringPref:(k,v)=>prefs[k]=v},
  logins:{findLogins:(o,_,r)=>logins.filter(l=>l.origin===o&&l.httpRealm===r),addLoginAsync:async l=>logins.push(l),modifyLogin:(a,b)=>logins.splice(logins.indexOf(a),1,b),removeLogin:l=>logins.splice(logins.indexOf(l),1)}};
const Components={classes:{"@mozilla.org/login-manager/loginInfo;1":{createInstance:()=>({init(origin,_,realm,user,pass){Object.assign(this,{origin,httpRealm:realm,username:user,password:pass})}})}},interfaces:{nsILoginInfo:null}};
const attachment={id:2,key:"ATT",isPDFAttachment:()=>true,isRegularItem:()=>false};
const item={id:1,key:"ITEM",libraryID:1,itemType:"journalArticle",deleted:false,isRegularItem:()=>true,isPDFAttachment:()=>false,
  getField:k=>({title:"Synthetic paper",DOI:"10.1/x",date:"2025",publicationTitle:"Example Journal",abstractNote:"Sample abstract"}[k]||""),
  getCreators:()=>[{firstName:"San",lastName:"Zhang"}],getTags:()=>[{tag:"existing"}],getNotes:()=>[],getBestAttachment:async()=>attachment};
const Zotero={version:"10.0.11",Prefs:{get:()=>23119},Server:{Endpoints:{}},Libraries:{userLibraryID:1,getAll:()=>[]},
  Items:{get:id=>id===1?item:id===2?attachment:null,getAll:async()=>[item,attachment]},Collections:{getByLibrary:()=>[]},
  PDFWorker:{getFullText:async()=>({text:"page 1\fpage 2",totalPages:2})}};
global.crypto=require("node:crypto").webcrypto;
const Watch={read:()=>({items:[{status:"new",title:"one"},{status:"read",title:"two"}]})};
const M=eval(load("mcp")+";MCP");
(async()=>{
  M.install();assert.ok(Zotero.Server.Endpoints["/scholarrill/mcp"]);
  const token=await M.ensureToken();assert.match(token,/^[0-9a-f]{48}$/);assert.equal(logins.length,1);
  assert.equal((await M.handle({headers:{},data:{}}))[0],401);
  const headers={Authorization:"Bearer "+token};
  const init=JSON.parse((await M.handle({headers,data:{jsonrpc:"2.0",id:1,method:"initialize"}}))[2]);
  assert.equal(init.result.protocolVersion,"2024-11-05");
  const list=JSON.parse((await M.handle({headers,data:{jsonrpc:"2.0",id:2,method:"tools/list"}}))[2]);
  assert.ok(list.result.tools.some(t=>t.name==="scholarrill_fulltext"));
  assert.equal(init.result.serverInfo.name,"scholarrill");
  assert.deepEqual(Object.keys(M.config().mcpServers),["scholarrill"]);
  assert.equal(list.result.tools.length,7);
  assert.ok(list.result.tools.every(x=>x.name.startsWith("scholarrill_")));
  assert.equal(Zotero.Server.Endpoints["/leafread/mcp"],Zotero.Server.Endpoints[M.path]);
  const call=async name=>JSON.parse(JSON.parse((await M.handle({headers,data:{jsonrpc:"2.0",id:4,method:"tools/call",params:{name}}}))[2]).result.content[0].text);
  assert.deepEqual(await call("scholarrill_unread"),[{title:"one"}]);
  assert.equal((await call("leafread_health")).ok,true);
  const health=JSON.parse((await M.handle({headers,data:{jsonrpc:"2.0",id:3,method:"tools/call",params:{name:"scholarrill_health"}}}))[2]);
  assert.equal(JSON.parse(health.result.content[0].text).readOnly,true);
  const search=JSON.parse((await M.handle({headers,data:{jsonrpc:"2.0",id:4,method:"tools/call",params:{name:"scholarrill_search",arguments:{query:"Synthetic"}}}}))[2]);
  assert.equal(JSON.parse(search.result.content[0].text).items[0].key,"ITEM");
  const text=JSON.parse((await M.handle({headers,data:{jsonrpc:"2.0",id:5,method:"tools/call",params:{name:"scholarrill_fulltext",arguments:{key:"ITEM"}}}}))[2]);
  assert.equal(JSON.parse(text.result.content[0].text).totalPages,2);
  const config=M.config();assert.ok(config.mcpServers.scholarrill.url.includes("127.0.0.1:23119"));assert.ok(config.mcpServers.scholarrill.headers.Authorization.includes(token));
  M.uninstall();assert.equal(Zotero.Server.Endpoints["/scholarrill/mcp"],undefined);assert.equal(logins.length,1);
  console.log("PASS MCP endpoint, token vault, auth, initialize/tools, read-only search/fulltext, config, cleanup");
})().catch(e=>{console.error(e);process.exitCode=1});
