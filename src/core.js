// Shared state, endpoint validation, model routing and library writes. Secrets never enter prefs or logs.
const PREF="extensions.leafread.profiles";
const paperCache=new Map();
let secrets={chat:"",light:"",embedding:"",openalex:"",translator:""};
function profiles() {
  try { const s=JSON.parse(Services.prefs.getStringPref(PREF, "{}"));return s&&typeof s==="object"?s:{}; }
  catch { return {}; }
}
const LR = (() => {
  function lan(base) {
    try {
      const u=new URL(base.trim());
      return u.protocol==="http:" && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)
        && /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname);
    } catch {return false;}
  }
  function endpoint(base,allowLAN) {
    let u;
    try { u = new URL(base.trim()); } catch { throw Error("请填写完整 API 根地址"); }
    if (u.username || u.password || u.search || u.hash ||
        !(u.protocol === "https:" || (u.protocol === "http:" &&
          (["localhost","127.0.0.1","[::1]"].includes(u.hostname) || (allowLAN && lan(base)))))) {
      throw Error("使用 HTTPS 或本机 HTTP，地址中不能带账号、参数或片段");
    }
    return u.origin + u.pathname.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
  }

  function profile(base, model, allowLAN=false) {
    if (!model.trim()) throw Error("请填写模型 ID");
    if(lan(base) && !allowLAN) throw Error("请确认该内网 HTTP 地址允许明文传输");
    return {base:endpoint(base,allowLAN), model:model.trim(),allowLAN:lan(base)&&allowLAN};
  }

  // light tasks (selection translation, tagging) use the lightweight profile when one is configured
  function route(task) {
    const p=profiles();
    return ["translate","tags"].includes(task)&&p.light ? {profile:p.light,key:secrets.light||(p.chat?.base===p.light.base?secrets.chat:""),name:"light"} : {profile:p.chat,key:secrets.chat,name:"chat"};
  }
  const model=task=>{const r=route(task);if(!r.profile)throw Error("请先在偏好设置中配置对话服务");return r;};

  function messages(task, text, opts={}) {
    if (task === "test") return [{role:"user", content:"Reply only OK."}];
    if (!text.trim()) throw Error("没有可发送的文本");
    if (text.length > 24000) throw Error("文本超过 24000 字符，请缩小范围");
    return [
      {role:"system", content:Templates.fill("translate",{language:opts.language||Templates.language(),glossary:opts.glossary||""})},
      {role:"user", content:JSON.stringify({text,...(opts.context?{context:opts.context}:{})})}
    ];
  }

  // Incrementally decode SSE events, including split UTF-8 and CRLF boundaries.
  async function readStream(res,key,signal,live){
    const reader=res.body.getReader(),Decoder=globalThis.TextDecoder||Zotero.getMainWindow().TextDecoder;
    const decoder=new Decoder(),parts=[];
    let raw="",out="",done=false,finished=false,thinking=false;
    const event=()=>{
      const payload=parts.join("\n").trim();parts.length=0;
      if(!payload)return;
      if(payload==="[DONE]"){done=true;return;}
      let obj;
      try{obj=JSON.parse(payload);}catch{throw Error("流式数据格式错误，请检查对话服务");}
      if(obj.error)throw Error("服务在输出过程中返回错误");
      live.usage?.(obj.usage);
      const choice=obj.choices?.[0],chunk=choice?.delta?.content??choice?.message?.content;
      if(!thinking&&!out&&!chunk&&(choice?.delta?.reasoning_content||choice?.delta?.reasoning)){
        thinking=true;live.thinking?.();
      }
      if(choice?.finish_reason==="length")throw Error("回答达到模型长度上限，请缩短问题或使用快速问答");
      if(choice?.finish_reason)finished=true;
      if(typeof chunk==="string"&&chunk){
        out+=chunk;
        // Never display a partial secret even if it spans two SSE events.
        let view=key?out.replaceAll(key,"[已隐藏]"):out;
        if(key)for(let n=Math.min(key.length-1,view.length);n>0;n--)if(view.endsWith(key.slice(0,n))){view=view.slice(0,-n);break;}
        live.update?.(view);
      }
    };
    try{
      while(!done){
        const part=await reader.read();
        if(signal?.aborted)throw Error("已取消");
        raw+=decoder.decode(part.value,{stream:!part.done});
        const lines=raw.split(/\r?\n/);raw=part.done?"":lines.pop();
        for(const line of lines){
          if(!line){event();if(done)break;}
          else if(line.startsWith("data:"))parts.push(line.slice(5).trimStart());
        }
        if(part.done){if(!done)event();break;}
      }
      if(!done&&!finished)throw Error("流式连接提前结束，请重试");
      if(!out.trim())throw Error("模型未返回回答");
      return key?out.trim().replaceAll(key,"[已隐藏]"):out.trim();
    }finally{try{await reader.cancel();}catch{}}
  }
  async function chat(config, key, turns, signal, live=null) {
    const {base,model} = profile(config.base, config.model,config.allowLAN);
    if(!key&&config.remember)throw Error("未读取到已保存的密钥，请从 SR 重新打开工作台或检查凭据管理器。未发送请求。");
    const headers = {"Content-Type":"application/json"};
    if (key) headers.Authorization = "Bearer " + key;
    const body={model,messages:turns,stream:!!live};
    const effort=config.readerEffort;
    if(["none","low","medium","high","max"].includes(effort)){
      if(/deepseek/i.test(model)){
        body.thinking={type:effort==="none"?"disabled":"enabled"};
        if(effort!=="none")body.reasoning_effort=effort;
      }else body.reasoning_effort=effort;
    }
    let res;
    try {
      res = await fetch(base+"/chat/completions", {
        method:"POST", headers, body:JSON.stringify(body),
        signal, credentials:"omit", redirect:"error", cache:"no-store", referrerPolicy:"no-referrer"
      });
    } catch { throw Error("无法连接，请检查网络、地址和证书"); }
    const reasons = {400:"请求参数不兼容",401:key?"网关拒绝了已携带的密钥，请核对服务地址和密钥":"请求未携带密钥，请检查对话服务设置",403:"服务拒绝访问",
      404:"地址或模型不存在",429:"请求受限或额度不足"};
    if((live||body.thinking||body.reasoning_effort)&&[400,422].includes(res.status)){
      const error=await res.json().catch(()=>null);
      const msg=String(error?.error?.message||error?.message||"");
      if((body.thinking||body.reasoning_effort)&&/reasoning[_ .-]?effort|thinking|推理强度|思考模式/i.test(msg+" "+(error?.error?.param||""))){
        throw Error("服务拒绝当前思考设置，请选择「模型默认」再发送。");
      }
      if(live&&/stream/i.test(msg)&&/unsupported|not support|not allowed|disabled|不支持|unknown parameter/i.test(msg)){
        live.fallback?.();
        return chat(config,key,turns,signal);
      }
    }
    if (!res.ok) throw Error("HTTP "+res.status+" · "+(reasons[res.status] || "服务请求失败"));
    if(live&&res.body?.getReader&&/event-stream|octet-stream/i.test(res.headers?.get("content-type")||""))return readStream(res,key,signal,live);
    if(live)live.fallback?.();
    let json;
    try { json = await res.json(); } catch { throw Error("服务未返回有效 JSON"); }
    live?.usage?.(json?.usage);
    const answer = json?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) throw Error("未收到文本回答，请检查模型和协议");
    const out=answer.trim();
    return key ? out.replaceAll(key,"[已隐藏]") : out;
  }

  function source(item, selection) {
    if (!item) throw Error("请先选择一篇文献或打开 PDF");
    const standalone = !item.parentID && item.isPDFAttachment?.();
    const parent = item.isRegularItem() || standalone ? item : Zotero.Items.get(item.parentID);
    if ((!standalone && !parent?.isRegularItem()) || parent.deleted || item.deleted)
      throw Error("需要有父文献的附件或普通文献条目");
    const title = parent.getField("title") || "";
    const abstract = standalone ? "" : parent.getField("abstractNote") || "";
    return {standalone,fileID:item.isPDFAttachment?.()?item.id:null,id:parent.id, key:parent.key, libraryID:parent.libraryID, title,
      scope:selection ? "阅读器选文" : abstract ? "题名和摘要" : "仅题名",
      text: selection || [title,abstract].filter(Boolean).join("\n\n")};
  }

  function escape(s) {
    return String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  }
  // markdown is rendered by Notes.toHtml: model output is escaped before it reaches the note
  async function save({src,markdown,heading="ScholarRill",sub=""}) {
    const parent = Zotero.Items.get(src.id);
    if (!parent || parent.deleted || parent.libraryID !== src.libraryID ||
        parent.key !== src.key || !parent.isEditable()) throw Error("原文献已变化、删除或不可编辑");
    const note = new Zotero.Item("note");
    note.libraryID = src.libraryID;
    if (src.standalone) note.addRelatedItem(parent);
    else note.parentKey = src.key;
    note.setNote(Notes.toHtml(markdown,{heading,sub}));
    await note.saveTx();
  }
  // bounded concurrency, results keep input order
  async function pool(items, n, fn, signal) {
    const out=new Array(items.length);
    let i=0;
    await Promise.all(Array.from({length:Math.max(1,Math.min(n,items.length))},async()=>{
      while(i<items.length){
        if(signal?.aborted)throw Error("已取消");
        const k=i++;
        out[k]=await fn(items[k],k);
      }
    }));
    return out;
  }
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  function engine(){
    const t=profiles().translator;
    if(t?.kind==="niu"||t?.kind==="libre")return {profile:{...t,model:t.kind==="niu"?"小牛翻译":"LibreTranslate"},key:secrets.translator};
    return model("translate");
  }
  async function translate(text,context,signal){
    const {profile:p,key}=engine();
    if(!p.kind)return chat(p,key,messages("translate",text,{context,glossary:Templates.glossaryLines(Templates.glossary())}),signal);
    const niu=p.kind==="niu";
    if(niu&&!key)throw Error("请在偏好设置中填写小牛翻译密钥");
    if(!text.trim()||text.length>5000)throw Error("请选择 1–5000 个字符");
    const target=p.target||"zh";
    const body=niu?{from:"auto",to:target,src_text:text,apikey:key}:{q:text,source:"auto",target,format:"text",...(key?{api_key:key}:{})};
    const base=endpoint(p.base,false);
    if(niu&&base!=="https://api.niutrans.com/NiuTransServer/translation")throw Error("小牛翻译地址无效");
    let res;
    try{res=await fetch(base,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal,credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer"});}
    catch{throw Error("翻译服务连接失败，请检查服务地址和网络");}
    if(!res.ok)throw Error("翻译服务 HTTP "+res.status);
    const data=await res.json().catch(()=>null);
    const out=niu?data?.tgt_text:data?.translatedText;
    if(typeof out!=="string"||!out.trim())throw Error("翻译服务未返回译文，请检查密钥、语种和额度");
    return out.trim();
  }
  return {engine,translate,endpoint,lan,profile,messages,chat,route,model,source,save,escape,pool,sleep};
})();
