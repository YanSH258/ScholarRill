// W4: a small read-only MCP endpoint on Zotero's loopback HTTP server.
const MCP=(()=>{
  const legacy="/leafread/mcp";
  const path="/scholarrill/mcp",origin="chrome://leafread",realm="LeafRead MCP local",service="mcp";
  let token="",installed=false;
  const lookup=()=>Services.logins.findLogins(origin,null,realm).find(l=>l.username===service&&l.httpRealm===realm);
  async function saveToken(value){
    const info=Components.classes["@mozilla.org/login-manager/loginInfo;1"].createInstance(Components.interfaces.nsILoginInfo);
    info.init(origin,null,realm,service,value,"","");
    const old=lookup();
    if(old)Services.logins.modifyLogin(old,info);else await Services.logins.addLoginAsync(info);
    token=value;
  }
  async function ensureToken(reset=false){
    if(!reset&&token)return token;
    const old=lookup();
    if(!reset&&old){token=old.password;return token;}
    if(old)Services.logins.removeLogin(old);
    const bytes=new Uint8Array(24);crypto.getRandomValues(bytes);
    const value=[...bytes].map(b=>b.toString(16).padStart(2,"0")).join("");
    await saveToken(value);return value;
  }
  function auth(headers){return String(headers?.authorization||headers?.Authorization||"").replace(/^Bearer\s+/i,"");}
  function allowed(headers){const got=auth(headers);return !!token&&got.length===token.length&&[...got].every((c,i)=>c===token[i]);}
  async function libraries(){
    const all=[Zotero.Libraries.userLibraryID,...(Zotero.Libraries.getAll?.()||[]).map(l=>l.libraryID)];
    const out=[];for(const id of new Set(all))out.push(...(await Zotero.Items.getAll(id,false,true)).filter(x=>!x.deleted));
    return out;
  }
  async function find(key){
    if(!key)return null;
    return (await libraries()).find(x=>x.key===key)||null;
  }
  function meta(item){
    return {key:item.key,id:item.id,libraryID:item.libraryID,itemType:item.itemType,title:item.getField("title")||"",
      DOI:item.getField("DOI")||"",year:(item.getField("date")||"").match(/\d{4}/)?.[0]||"",journal:item.getField("publicationTitle")||"",
      creators:(item.getCreators?.()||[]).map(c=>[c.firstName,c.lastName,c.name].filter(Boolean).join(" ")).filter(Boolean),
      tags:(item.getTags?.()||[]).map(t=>t.tag||t)};
  }
  const tools=[
    {name:"scholarrill_health",description:"Check that the ScholarRill MCP endpoint is running.",inputSchema:{type:"object",properties:{}}},
    {name:"scholarrill_search",description:"Search the Zotero library by title, creator, DOI or abstract (read-only).",
      inputSchema:{type:"object",properties:{query:{type:"string"},limit:{type:"integer",minimum:1,maximum:50}},required:["query"]}},
    {name:"scholarrill_get",description:"Read one Zotero item's metadata, tags and notes by its item key.",
      inputSchema:{type:"object",properties:{key:{type:"string"}},required:["key"]}},
    {name:"scholarrill_fulltext",description:"Read extracted PDF text for a parent item or PDF attachment key.",
      inputSchema:{type:"object",properties:{key:{type:"string"},maxChars:{type:"integer",minimum:1000,maximum:50000}},required:["key"]}},
    {name:"scholarrill_metrics",description:"Read local CAS/JCR/impact-factor metrics for an item.",
      inputSchema:{type:"object",properties:{key:{type:"string"}},required:["key"]}},
    {name:"scholarrill_unread",description:"List unread tracking candidates without marking them read.",inputSchema:{type:"object",properties:{limit:{type:"integer",minimum:1,maximum:100}}}},
    {name:"scholarrill_collections",description:"List collections in the user's library.",inputSchema:{type:"object",properties:{}}}
  ];
  async function call(name,args={}){
    name=String(name).replace(/^leafread_/,"scholarrill_");
    if(name==="scholarrill_unread")return Watch.read().items.filter(x=>x.status==="new").slice(0,Math.min(100,Math.max(1,Math.floor(Number(args.limit)||20)))).map(({title,doi,journal,date,tags})=>({title,doi,journal,date,tags}));
    if(name==="scholarrill_health")return {ok:true,server:"scholarrill",zotero:Zotero.version,readOnly:true};
    if(name==="scholarrill_search"){
      const q=String(args.query||"").trim().toLowerCase();if(!q)throw Error("query is required");
      const limit=Math.max(1,Math.min(50,Number(args.limit)||10));
      const rows=(await libraries()).filter(x=>x.isRegularItem()).filter(x=>[x.getField("title"),x.getField("DOI"),x.getField("abstractNote"),...((x.getCreators?.()||[]).map(c=>c.lastName||c.name||""))].join(" ").toLowerCase().includes(q));
      return {items:rows.slice(0,limit).map(meta),total:rows.length};
    }
    if(name==="scholarrill_collections"){
      const walk=(collections,parent="")=>{const out=[];for(const c of collections){const path=parent?parent+" / "+c.name:c.name;out.push({key:c.key,name:c.name,path});if(c.children)out.push(...walk(c.children,path));}return out;};
      return {collections:walk(Zotero.Collections.getByLibrary(Zotero.Libraries.userLibraryID,true))};
    }
    const item=await find(String(args.key||""));if(!item)throw Error("item not found");
    if(name==="scholarrill_get"){
      const notes=(item.getNotes?.()||[]).map(id=>Zotero.Items.get(id)).filter(Boolean).map(n=>({key:n.key,html:n.getNote?.()||""}));
      return {...meta(item),abstract:item.getField("abstractNote")||"",notes};
    }
    if(name==="scholarrill_metrics")return {key:item.key,metrics:await Metrics.forItem(item)};
    if(name==="scholarrill_fulltext"){
      const file=item.isPDFAttachment()?item:await item.getBestAttachment?.();
      if(!file?.isPDFAttachment())throw Error("no PDF attachment");
      const data=await Zotero.PDFWorker.getFullText(file.id,null,true);
      const max=Math.max(1000,Math.min(50000,Number(args.maxChars)||20000));
      return {key:item.key,attachmentKey:file.key,totalPages:data.totalPages,text:String(data.text||"").slice(0,max),truncated:String(data.text||"").length>max};
    }
    throw Error("unknown tool");
  }
  const rpc=(id,result)=>({jsonrpc:"2.0",id,result});
  const error=(id,code,message)=>({jsonrpc:"2.0",id,error:{code,message}});
  async function handle({headers,data}){
    if(!allowed(headers))return [401,"application/json",JSON.stringify(error(null,-32001,"Unauthorized"))];
    let req;
    try{req=data;}catch{return [400,"application/json",JSON.stringify(error(null,-32700,"Parse error"))];}
    if(!req||req.jsonrpc!=="2.0"||typeof req.method!=="string")return [400,"application/json",JSON.stringify(error(req?.id,-32600,"Invalid Request"))];
    const {id,method,params}=req;
    try{
      if(method==="initialize")return [200,"application/json",JSON.stringify(rpc(id,{protocolVersion:"2024-11-05",capabilities:{tools:{}},serverInfo:{name:"scholarrill",version:"1.0.0"}}))];
      if(method==="notifications/initialized")return [200,"application/json",""];
      if(method==="ping")return [200,"application/json",JSON.stringify(rpc(id,{}))];
      if(method==="tools/list")return [200,"application/json",JSON.stringify(rpc(id,{tools}))];
      if(method==="tools/call"){
        const result=await call(params?.name,params?.arguments||{});
        return [200,"application/json",JSON.stringify(rpc(id,{content:[{type:"text",text:JSON.stringify(result)}]}))];
      }
      return [200,"application/json",JSON.stringify(error(id,-32601,"Method not found"))];
    }catch(e){return [200,"application/json",JSON.stringify(error(id,-32603,e?.message||String(e)))];}
  }
  function install(){
    if(installed||!Zotero.Server?.Endpoints)return;
    try{token=lookup()?.password||"";}catch{}
    Zotero.Server.Endpoints[path]=class {constructor(){this.supportedMethods=["POST"];this.supportedDataTypes=["application/json"];}init(args){return handle(args);}};
    Zotero.Server.Endpoints[legacy]=Zotero.Server.Endpoints[path];
    installed=true;
  }
  function uninstall(){if(installed&&Zotero.Server?.Endpoints){delete Zotero.Server.Endpoints[path];delete Zotero.Server.Endpoints[legacy];}installed=false;token="";}
  function config(){
    const port=Zotero.Prefs?.get?.("httpServer.port")||23119;
    return {mcpServers:{scholarrill:{url:"http://127.0.0.1:"+port+path,headers:{Authorization:"Bearer "+token}}}};
  }
  function diagnose(){return {endpoint:config().mcpServers.scholarrill.url,installed,hasToken:!!token,readOnly:true,zotero:Zotero.version};}
  return {install,uninstall,ensureToken,config,diagnose,handle,tools,path,get token(){return token;}};
})();
