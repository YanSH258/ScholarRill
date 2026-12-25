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
  async function apply(plans){
    const changed=[];
    for(const p of plans){
      if(!p.added.length||p.item.deleted)continue;
      for(const tag of p.added)p.item.addTag(tag);
      await p.item.saveTx();
      changed.push({itemID:p.item.id,tags:[...p.added]});
    }
    saveUndo(changed);return changed;
  }
  async function undo(){
    const entry=lastUndo(),done=[];
    for(const rec of entry){
      const item=Zotero.Items.get(rec.itemID);
      if(!item||item.deleted)continue;
      let changed=false;
      for(const tag of rec.tags||[])if(existing(item).some(t=>key(t)===key(tag))){item.removeTag(tag);changed=true;}
      if(changed){await item.saveTx();done.push(rec.itemID);}
    }
    saveUndo([]);return done;
  }
  return {lines,clean,vocab,setVocab,generate,plan,apply,undo,lastUndo,norm,key,defaults};
})();
