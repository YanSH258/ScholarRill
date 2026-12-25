// L2: AI classification tags. The model proposes; the user previews; writes only append new tags.
const Tags=(()=>{
  const vocabPref="extensions.leafread.tagVocab",undoPref="extensions.leafread.tagUndo";
  const defaults=["第一性原理","分子动力学","机器学习","催化","表面科学","吸附","扩散","材料计算","实验研究","综述"];
  const norm=s=>String(s||"").normalize("NFKC").replace(/^[#\s]+/,"").replace(/[\s,，、;；]+/g," ").trim().slice(0,24);
  const key=s=>norm(s).toLowerCase();
  function read(){
    try{const v=JSON.parse(Services.prefs.getStringPref(vocabPref,"null"));return Array.isArray(v)?v:null;}catch{return null;}
  }
  const lines=()=>read()||defaults;
  function aliases(){
    const map=new Map();
    for(const line of lines()){
      const [v,...rest]=line.split(/[=,，、;；]/).map(norm);
      for(const alias of [v,...rest])if(alias)map.set(key(alias),v);
    }
    return map;
  }
  function vocab(){return [...new Set(aliases().values())];}
  function setVocab(text){
    const out=[],seen=new Map();
    for(const line of String(text||"").split(/\r?\n/)){
      for(const group of line.includes("=")?[line]:line.split(/[,，、;；]/)){
        const [v,...rest]=group.split(/[=,，、;；]/).map(norm);
        if(!v)continue;
        for(const alias of [v,...rest].filter(Boolean)){
          if(seen.has(key(alias))&&seen.get(key(alias))!==v)throw Error("重复的同义词 · "+alias);
          seen.set(key(alias),v);
        }
        const row=rest.length?v+" = "+rest.filter(Boolean).join(", "):v;
        if(!out.includes(row))out.push(row);
      }
    }
    if(out.length>200)throw Error("最多 200 行规范词");
    Services.prefs.setStringPref(vocabPref,JSON.stringify(out));return out;
  }
  function clean(list){
    const out=[],seen=new Set();
    for(const raw of Array.isArray(list)?list:[]){
      const v=aliases().get(key(raw))||norm(raw);
      if(!v||seen.has(key(v))||!/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(v))continue;
      seen.add(key(v));out.push(v);if(out.length>=6)break;
    }
    return out;
  }
  async function generate(item,chat,signal){
    const route=LR.model("tags");
    const title=item.getField("title")||"",abstract=item.getField("abstractNote")||"";
    if(!title&&!abstract)throw Error("条目没有题名或摘要");
    const system=Templates.fill("tags",{vocab:vocab().join("、")||"〔空词表〕"});
    const raw=await chat(route.profile,route.key,[{role:"system",content:system},{role:"user",content:JSON.stringify({title,abstract:abstract.slice(0,6000)})}],signal);
    const obj=Paper.parseJSON(raw,"模型未返回有效的标签 JSON。");
    if(!Array.isArray(obj?.tags))throw Error("模型结果缺少 tags 数组。");
    const tags=clean(obj.tags);
    if(!tags.length)throw Error("模型没有给出可用标签。");
    return tags;
  }
  const existing=item=>{try{return (item.getTags?.()||[]).map(t=>typeof t==="string"?t:t.tag).filter(Boolean);}catch{return [];}};
  function plan(item,tags){
    const old=existing(item),keys=new Set(old.map(key));
    return {item,existing:old,proposed:tags,added:tags.filter(t=>!keys.has(key(t)))};
  }
  function saveUndo(entry){Services.prefs.setStringPref(undoPref,JSON.stringify(entry||[]));}
  function lastUndo(){try{const v=JSON.parse(Services.prefs.getStringPref(undoPref,"[]"));return Array.isArray(v)?v:[];}catch{return [];}}
  // saveTx normally waits for every notifier observer after commit. Collect
  // only committed events, then let Zotero dispatch them outside the write UI.
  async function withNotifications(work,onRefresh){
    const queues=[];
    const save=async item=>{
      const notifier=Zotero.Notifier;
      if(!notifier?.Queue||!notifier.commit)return item.saveTx();
      const queue=new notifier.Queue();
      await item.saveTx({notifierQueue:queue});
      if(queue.size)queues.push(queue);
    };
    try{return await work(save);}
    finally{
      if(queues.length){
        const refresh=Promise.resolve().then(()=>Zotero.Notifier.commit(queues)).then(()=>true,()=>false);
        onRefresh?.(refresh);
      }
    }
  }
  function hasTags(item){
    // Fail closed for unreadable metadata: never send a possibly tagged paper.
    const tags=item.getTags();
    if(!Array.isArray(tags))throw Error("无法读取文献标签，请刷新文库");
    return tags.length>0;
  }
  function apply(plans,onRefresh,options={}){
    return withNotifications(save=>append(plans,save,options),onRefresh);
  }
  async function append(plans,save,options){
    const changed=[];
    for(const p of plans){
      if(options.signal?.aborted)break;
      if(!p.added.length||p.item.deleted)continue;
      if(options.skipTagged&&hasTags(p.item)){p.skipped=true;continue;}
      if(p.item.isEditable?.()===false)throw Error("文献只读，无法追加标签");
      // Recheck tags that may have been added while the preview was open.
      const added=plan(p.item,p.added).added;
      if(!added.length)continue;
      const applied=[];
      try{
        for(const tag of added)if(p.item.addTag(tag)!==false)applied.push(tag);
        if(!applied.length)continue;
        await save(p.item);
      }catch(e){
        for(const tag of applied)p.item.removeTag(tag);
        throw e;
      }
      changed.push({itemID:p.item.id,tags:applied});
      const history=options.history||[];
      if(options.history)history.push(changed[changed.length-1]);
      // Keep the old preference format, with a bounded undo window for large libraries.
      if(history.length>1000)history.splice(0,history.length-1000);
      saveUndo(options.history?history:changed);
    }
    return changed;
  }
  function undo(onRefresh){
    return withNotifications(removeAdded,onRefresh);
  }
  async function removeAdded(save){
    const entry=lastUndo(),done=[];
    for(const rec of entry){
      const item=Zotero.Items.get(rec.itemID);
      if(!item||item.deleted)continue;
      let changed=false;
      for(const tag of rec.tags||[])if(existing(item).some(t=>key(t)===key(tag))){item.removeTag(tag);changed=true;}
      if(changed){await save(item);done.push(rec.itemID);}
    }
    saveUndo([]);return done;
  }
  return {hasTags,lines,clean,vocab,setVocab,generate,plan,apply,undo,lastUndo,norm,key,defaults};
})();
