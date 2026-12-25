// R1: the selection translation popover. Shown next to the selection, in the reader's own window.
const Pop=(()=>{
  let host=null,win=null,token=0,job=null,off=[],current=null;
  const cache=new Map(),pageCache=new Map();
  const cacheKey=s=>(s.fileID||s.itemID)+"|"+(s.context?1:0)+"|"+s.text;
  function close(){
    token++;job?.abort();job=null;
    for(const f of off.splice(0))try{f();}catch{}
    host?.remove();host=null;win=null;current=null;
  }
  const isOpen=()=>!!host;
  async function pageOf(sel){
    if(!sel.pdf||typeof sel.page!=="number")return "";
    const k=sel.fileID+":"+sel.page;
    if(!pageCache.has(k)){
      try{pageCache.set(k,(await Zotero.PDFWorker.getFullText(sel.fileID,[sel.page-1],true)).text);}
      catch{pageCache.set(k,"");}
      if(pageCache.size>40)pageCache.delete(pageCache.keys().next().value);
    }
    return pageCache.get(k)||"";
  }
  // The page around the selection, marked where the selection sits. Falls back to the start of the page.
  function around(page,text){
    const flat=page.replace(/\s+/g," "),key=text.replace(/\s+/g," ").trim();
    let i=key?flat.indexOf(key.slice(0,80)):-1;
    if(i<0&&key){const head=key.split(" ").slice(0,6).join(" ");i=head?flat.indexOf(head):-1;}
    if(i<0)return flat.slice(0,1500);
    const end=i+key.length;
    return flat.slice(Math.max(0,i-1200),i)+"\n⟦选段⟩\n"+flat.slice(end,end+1200);
  }
  function show(window,sel){
    close();
    win=window;current=sel;
    const U=LRUI.for(win),{h}=U,d=win.document,my=++token;
    host=h("div",{id:"leafread-pop",style:{position:"fixed",zIndex:2147483000,width:"min(460px, calc(100vw - 24px))",display:"block"}});
    d.documentElement.append(host);
    const {ui}=LRTheme.attach(host);
    const card=h("div",{class:"popover",style:{padding:"14px",display:"flex",flexDirection:"column",gap:"10px",maxHeight:"46vh",overflow:"auto"}});
    ui.append(card);
    const head=h("div",{class:"row tight",style:{paddingBottom:"10px",borderBottom:"1px solid var(--border)"}});
    head.append(U.pill("划词译文","accent"));
    if(typeof sel.page==="number")head.append(U.pill(sel.pageLabel||"PDF p."+sel.page,""));
    U.button(head,"转入右侧追问",()=>{
      const main=Zotero.getMainWindow(),item=Zotero.Items.get(sel.itemID);
      close();
      if(main&&item)ReaderPanel.open(main,item,{selection:{text:sel.text,page:sel.page,pageLabel:sel.pageLabel},tab:"chat"});
    },"secondary sm","jump");
    const noteBtn=U.button(head,"存入笔记",async()=>{
      const out=body.dataset.plain;
      if(!out)return;
      const item=Zotero.Items.get(sel.itemID);
      const src=LR.source(item,sel.text);
      await LR.save({src,heading:"划词翻译",sub:(src.scope)+" · "+(LR.engine().profile.model),
        markdown:"**原文**"+(typeof sel.page==="number"?"（PDF p."+sel.page+"）":"")+"\n\n> "+sel.text+"\n\n**译文**\n\n"+out});
      noteBtn.textContent="已存入笔记";noteBtn.disabled=true;
    },"secondary sm","note");
    head.append(noteBtn);
    const hasPage=sel.pdf&&typeof sel.page==="number";
    if(hasPage&&(!profiles().translator?.kind||profiles().translator.kind==="llm")){const contextFlip=U.flip("附带上下文",!!sel.context,checked=>{sel.context=checked;run();});contextFlip.style.marginLeft="auto";head.append(contextFlip);}
    const closeBtn=U.iconButton(head,"close","关闭",close);
    if(!hasPage)closeBtn.style.marginLeft="auto";
    card.append(head);
    const body=h("div",{class:"lead wrap"});
    const foot=h("div",{class:"row between",style:{color:"var(--tertiary)"}});
    const meta=h("span",{class:"small"});
    const copyBtn=U.button(foot,"拷贝译文",async()=>{
      if(await U.copy(body.dataset.plain||"")){copyBtn.textContent="已拷贝";win.setTimeout(()=>{copyBtn.textContent="拷贝译文";},1500);}
    },"link","copy");
    copyBtn.hidden=true;
    foot.append(meta,copyBtn);
    const orig=h("details",{class:"fold"},h("summary",null,"原文"+(typeof sel.pageLabel==="string"&&sel.pageLabel?" · "+sel.pageLabel:"")),
      h("p",{class:"small muted wrap",style:{marginTop:"6px",maxHeight:"120px",overflow:"auto"}},sel.text));
    card.append(body,foot,orig);
    function place(){
      if(!host)return;
      const r=sel.rect,frame=sel.frame?.getBoundingClientRect?.();
      const W=host.offsetWidth,H=host.offsetHeight;
      const left=Math.max(10,Math.min(frame&&r?frame.left+r[0]:win.innerWidth-W-24,win.innerWidth-W-10));
      let top=(frame&&r?frame.top+r[3]:80)+10;
      if(top+H>win.innerHeight-10){
        const above=(frame&&r?frame.top+r[1]:80)-H-10;
        top=above>=10?above:Math.max(10,win.innerHeight-H-10);
      }
      host.style.left=left+"px";host.style.top=Math.max(10,Math.min(top,win.innerHeight-H-10))+"px";
    }
    async function run(){
      const mine=token;
      job?.abort();
      const c=job=new win.AbortController();
      const start=Date.now();
      body.replaceChildren(U.spinner(sel.context?"正在提取上下文并翻译…":"正在翻译…"));
      body.removeAttribute("data-plain");meta.textContent="";copyBtn.hidden=true;
      noteBtn.disabled=true;
      let timer;
      try{
        let context="";
        if(sel.context)context=around(await pageOf(sel),sel.text);
        if(mine!==token)return;
        const key=JSON.stringify(profiles().translator)+Templates.language()+JSON.stringify(LR.engine().profile)+cacheKey(sel)+(context?"|"+context.length:"");
        const {profile:p,key:k}=LR.engine();
        let out=cache.get(key);
        if(out==null){
          timer=win.setTimeout(()=>c.abort(),60000);
          out=await LR.translate(sel.text,context,c.signal);
          if(mine!==token)return;
          cache.set(key,out);
          if(cache.size>60)cache.delete(cache.keys().next().value);
        }
        body.innerHTML=Notes.toHtml(out,{heading:"",sub:""});
        body.dataset.plain=out;
        meta.textContent=p.model+" · "+sel.text.length+" 字 · "+U.stamp(Date.now()-start)+(Templates.glossary().length?" · 术语表 "+Templates.glossary().length+" 条":"");
        copyBtn.hidden=false;noteBtn.disabled=false;copyBtn.textContent="拷贝译文";
        place();
      }catch(e){
        if(mine!==token)return;
        const msg=c.signal.aborted?"请求超时（60 秒）或已取消":e.message;
        body.replaceChildren(h("span",{class:"amber"},msg)," ",U.button(null,"重试",run,"secondary xs"));
      }finally{win.clearTimeout(timer);if(job===c)job=null;}
    }
    // Close on anything that moves away from the selection
    const outside=e=>{if(host&&!host.contains(e.target))close();};
    const onKey=e=>{if(e.key==="Escape")close();};
    const frameWin=sel.frame?.contentWindow;
    d.addEventListener("mousedown",outside,true);
    d.addEventListener("keydown",onKey,true);
    win.addEventListener("resize",place);
    for(const [target,type,fn,cap] of [[frameWin,"mousedown",outside,true],[frameWin,"scroll",close,true],[frameWin,"keydown",onKey,true]]){
      if(!target)continue;
      target.addEventListener(type,fn,cap);
      off.push(()=>target.removeEventListener(type,fn,cap));
    }
    off.push(()=>{d.removeEventListener("mousedown",outside,true);d.removeEventListener("keydown",onKey,true);win.removeEventListener("resize",place);});
    place();
    run();
  }
  return {show,close,isOpen,around};
})();
