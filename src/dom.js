// DOM helpers bound to one window's document (the plugin scope has no global `document`).
// No framework, no innerHTML for text that comes from papers or models.
const LRUI=(()=>{
  const X="http://www.w3.org/1999/xhtml";
  function for_(win){
    const d=win.document;
    const icon=(name,size=14,stroke=1.8)=>LRTheme.icon(name,size,stroke,d);
    function h(tag,props,...kids){
      props=props||{};
      const n=d.createElementNS(X,tag);
      for(const [k,v] of Object.entries(props)){
        if(v==null||v===false)continue;
        if(k==="class")n.className=v;
        else if(k==="text")n.textContent=v;
        else if(k==="style")Object.assign(n.style,v);
        else if(k.startsWith("on"))n.addEventListener(k.slice(2),v);
        else if(tag==="textarea"&&k==="value")n.textContent=v;
        else n.setAttribute(k,v===true?"":v);
      }
      for(const c of kids.flat(Infinity))if(c!=null&&c!==false)n.append(c.nodeType?c:String(c));
      return n;
    }
    const report=err=>console.error("[ScholarRill]",err);
    const guard=(fn,catcher=report)=>async e=>{try{await fn(e);}catch(err){catcher(err?.message||String(err));}};
    function button(parent,label,fn,cls="secondary",ico){
      const b=h("button",{type:"button",class:"btn "+cls,title:typeof label==="string"?label:undefined},ico?icon(ico):null,label);
      if(fn)b.addEventListener("click",guard(fn));
      if(parent)parent.append(b);
      return b;
    }
    function iconButton(parent,name,title,fn,cls="ghost"){
      const b=h("button",{type:"button",class:"btn icon "+cls,title,"aria-label":title},icon(name));
      if(fn)b.addEventListener("click",guard(fn));
      if(parent)parent.append(b);
      return b;
    }
    // items: [key,label,icon?]
    function seg(items,value,onPick){
      const nav=h("div",{class:"seg",role:"tablist"}),buttons={};
      const pick=(key,silent)=>{
        if(!(key in buttons))return;
        for(const [k,b] of Object.entries(buttons)){b.classList.toggle("active",k===key);b.setAttribute("aria-selected",k===key);}
        if(!silent)onPick(key);
      };
      for(const [key,label,ico] of items){
        buttons[key]=h("button",{type:"button",role:"tab","aria-selected":key===value,class:key===value?"active":"",onclick:()=>pick(key)},ico?icon(ico):null,label);
        nav.append(buttons[key]);
      }
      nav.select=(key,silent)=>{if(!buttons[key].classList.contains("active"))pick(key,silent);};
      return nav;
    }
    function flip(label,checked,onchange,hint){
      const input=h("input",{type:"checkbox"});
      input.checked=!!checked;
      input.addEventListener("change",()=>onchange(input.checked));
      return h("label",{class:"row tight"+(hint?"":" fit"),title:hint,style:{cursor:"pointer"}},h("span",{class:"switch"},input,h("i")),label);
    }
    function field(label,control,hint){
      return h("label",{class:"field"},h("span",null,label),control,hint?h("small",{class:"tertiary"},hint):null);
    }
    const input=props=>h("input",{class:"input",...props});
    const area=props=>h("textarea",{class:"input auto",rows:1,...props});
    function select(label,options,value){
      const s=h("select",{class:"input","aria-label":label});
      for(const [k,v] of options)s.append(h("option",{value:k},v));
      if(value!=null)s.value=String(value);
      return s;
    }
    function message(){
      const n=h("p",{class:"small muted wrap",role:"status"});
      n.setAttribute("aria-live","polite");
      return n;
    }
    const pill=(text,cls)=>h("span",{class:"pill "+(cls||"")},text);
    const spinner=text=>h("span",{class:"row tight muted"},h("span",{class:"spin"}),text);
    function autogrow(t,cap=180){
      t.style.height="auto";
      t.style.height=Math.min(cap,t.scrollHeight+2)+"px";
    }
    const autoResize=(t,cap)=>t.addEventListener("input",()=>autogrow(t,cap));
    async function copy(text){
      try{await win.navigator.clipboard.writeText(text);return true;}
      catch{return false;}
    }
    const stamp=ms=>(ms/1000).toFixed(1)+" 秒";
    const short=(s,n=60)=>{s=String(s||"").replace(/\s+/g," ").trim();return s.length>n?s.slice(0,n-1)+"…":s;};
    return {win,d,h,icon,button,iconButton,seg,flip,field,input,area,select,message,pill,spinner,autogrow,autoResize,copy,stamp,short,guard,report};
  }
  return {for:for_};
})();
