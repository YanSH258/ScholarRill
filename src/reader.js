// The floating reader: multi-turn Q&A, deep reading and a mind map, one conversation per attachment.
const ReaderPanel=(()=>{
  const panels=new Map();
  const collapsed=new Set();
  const openWorkbench=(win,opts)=>Workbench.open(win,opts);
  const TABS=[["chat","对话问答","chat"],["map","思维导图","map"]];
  const keyOf=src=>src.fileID?"f:"+src.fileID:"i:"+src.id;
  function close(win){panels.get(win)?.dispose();panels.delete(win);}
  const isOpen=win=>panels.has(win);
  function readerItem(win){
    const reader=Zotero.Reader.getByTabID(win.Zotero_Tabs.selectedID);
    const item=reader&&Zotero.Items.get(reader.itemID);
    return item?.isPDFAttachment?.()&&!item.deleted?item:null;
  }
  function toggle(win){
    if(panels.has(win)){panels.get(win).memory.expanded=false;preference(win).expand=false;collapsed.add(win);close(win);return;}
    const item=readerItem(win);
    if(item){Object.assign(preference(win),{active:true,expand:true});open(win,item);}
  }
  // Only the view belongs to a tab. Each attachment owns its active request.
  function resume(win){
    const item=readerItem(win);
    if(!item||panels.has(win))return;
    const m=paperCache.get("f:"+item.id);
    if(!preference(win).expand)return;
    open(win,item,{tab:m?.tab});
  }
  const preferences=new WeakMap();
  function preference(win){
    if(preferences.has(win))return preferences.get(win);
    const state={active:true,expand:false};
    state.click=e=>{
      const path=e.composedPath();
      const button=path.find(n=>n.matches?.(".btn[data-pane]"));
      if(button&&readerItem(win)){
        state.active=button.dataset.pane===Metrics.section();
        if(state.active){state.tab=null;win.setTimeout(()=>follow(win),100);}
        return;
      }
      if(readerItem(win)&&path.some(n=>n.closest?.("context-pane"))){
        win.setTimeout(()=>{
          const pane=win.document.querySelector("context-pane");
          if(pane&&(pane.collapsed||(pane.mode&&pane.mode!=="item")))state.active=false;
        },40);
      }
    };
    win.document.addEventListener("click",state.click,true);
    preferences.set(win,state);return state;
  }
  function restore(win,item,state,tab,attempt=0){
    if(!state.active||preferences.get(win)!==state||win.Zotero_Tabs.selectedID!==tab||readerItem(win)?.id!==item.id)return;
    const pane=win.document.querySelector("context-pane");
    if(pane){
      if(pane.mode&&pane.mode!=="item")return;
      pane.collapsed=false;pane.mode="item";
    }
    const details=win.document.getElementById(tab+"-context");
    const section=details?.getPane?.(Metrics.section());
    if(section){
      const fold=section.querySelector("collapsible-section");if(fold)fold.open=true;
      Promise.resolve(details.scrollToPane?.(Metrics.section(),"instant")).catch(()=>{});
      const slot=findSlot(win,item);
      if(slot&&attempt>=3)return;
    }
    if(attempt<16)win.setTimeout(()=>restore(win,item,state,tab,attempt+1),150);
  }
  function follow(win){
    const item=readerItem(win),button=win.document.getElementById("leafread-reader");
    if(button)button.hidden=!item;
    if(item)track(win,Zotero.Reader.getByTabID(win.Zotero_Tabs.selectedID));
    const state=panels.get(win);
    if(state&&state.itemID!==item?.id&&(item||state.reader))close(win);
    resume(win);
    const pref=preference(win),tab=win.Zotero_Tabs?.selectedID;
    if(pref.tab!==tab&&item){
      restore(win,item,pref,tab);
    }
    pref.tab=item?tab:null;
  }
  const slots=new Map(),drafts=new Map(),keys=new Map();
  function unmount(body){
    const slot=slots.get(body);if(!slot)return;
    slot.stop();slots.delete(body);

  }
  function clear(win){
    const pref=preferences.get(win);
    if(pref)win.document.removeEventListener("click",pref.click,true);
    preferences.delete(win);
    for(const [body,s] of slots)if(s.win===win)unmount(body);
    for(const [target,off] of keys)if(off.win===win){off.remove();keys.delete(target);}
    for(const m of paperCache.values())if(m.owner===win)m.job?.abort();
    drafts.clear();
  }
  function mount(body,item){
    const win=body.ownerDocument.defaultView,U=LRUI.for(win),{h}=U;
    const prior=slots.get(body);
    if(prior?.id===item?.id&&body.contains(prior.metrics))return prior.metrics;
    unmount(body);body.replaceChildren();
    const metrics=h("div"),base=h("div",{class:"sr-native"});
    body.append(metrics,base);
    if(!item||(!item.isRegularItem?.()&&!item.isPDFAttachment?.()))return metrics;
    const {ui}=LRTheme.attach(base);
    ui.style.cssText="min-height:0;background:transparent;padding-top:10px;gap:8px;min-width:0";
    base.shadowRoot.append(h("style",{text:"details:not([open]) > :not(summary){display:none!important}summary{list-style:none}summary::before{content:'▸';display:inline-block;margin-right:7px;color:var(--accent)}details[open]>summary::before{content:'▾'}"}));
    const section=(title,open)=>{
      const summary=h("summary",{style:{padding:"8px 0",fontWeight:"600",cursor:"pointer",userSelect:"none"}},title);
      const detail=h("details",{style:{borderTop:"1px solid var(--border)",minWidth:"0"}},summary);
      detail.open=open;ui.append(detail);return detail;
    };
    const tr=section("划词翻译",true);
    const input=U.area({rows:3,"aria-label":"待翻译选文",placeholder:"选中 PDF 文字，按住 Alt 继续框选追加，或在此粘贴文字"});
    input.style.cssText="width:100%;min-height:66px;max-height:170px;resize:vertical";
    const bar=h("div",{class:"row tight",style:{margin:"7px 0",flexWrap:"wrap"}});
    const result=h("div",{class:"wrap",style:{whiteSpace:"pre-wrap",maxHeight:"36vh",overflow:"auto",lineHeight:"1.7"},"aria-live":"polite"});
    const hint=h("div",{class:"small muted",style:{paddingBottom:"6px"}});
    tr.append(input,bar,hint,result);
    let c=null,seq=0,source=item,timer;
    const stop=()=>{seq++;c?.abort();c=null;win.clearTimeout(timer);};
    const slot={id:item.id,win,body,metrics,tr,stop};
    slots.set(body,slot);
    const attachment=()=>{
      const r=readerItem(win);
      return r&&(r.parentID||r.id)===item.id?r:item;
    };
    source=attachment();
    const ident=()=>source.id;
    const remember=()=>{
      drafts.set(ident(),{text:input.value,result:result.dataset.output||""});
      if(drafts.size>20)drafts.delete(drafts.keys().next().value);
    };
    const reset=()=>{
      stop();run.disabled=false;result.textContent="";result.dataset.output="";copy.disabled=true;save.disabled=true;
      try{hint.textContent=LR.engine().profile.model+" · "+input.value.length+" 字";}catch{hint.textContent="请先在偏好设置中选择翻译服务";}
    };
    async function translate(){
      reset();const text=input.value.trim();if(!text){hint.textContent="请先选择或输入文字";return;}
      const ticket=seq;c=new win.AbortController();const ctrl=c;
      run.disabled=true;result.textContent="翻译中…";timer=win.setTimeout(()=>ctrl.abort(),60000);
      try{
        const out=await LR.translate(text,"",ctrl.signal);
        if(ticket!==seq)return;
        result.textContent=result.dataset.output=out;copy.disabled=save.disabled=false;remember();
      }catch(e){if(ticket===seq)result.textContent=ctrl.signal.aborted?"翻译超时，请重试":e.message;}
      finally{if(ticket===seq){run.disabled=false;c=null;win.clearTimeout(timer);}}
    }
    const run=U.button(bar,"翻译",translate,"primary sm");
    U.button(bar,"清空",()=>{input.value="";reset();remember();},"secondary sm");
    const copy=U.button(bar,"复制",async()=>{hint.textContent=await U.copy(result.dataset.output)?"已复制":"复制失败";},"secondary sm");
    const save=U.button(bar,"存笔记",async()=>{
      save.disabled=true;
      try{await LR.save({src:LR.source(source,input.value),heading:"划词翻译",sub:LR.engine().profile.model,markdown:"> "+input.value+"\n\n"+result.dataset.output});hint.textContent="已存为笔记";}
      catch(e){hint.textContent=e.message;save.disabled=false;}
    },"secondary sm");
    U.iconButton(bar,"gear","翻译设置",()=>Workbench.open(win,{view:"prefs"}));
    input.addEventListener("input",()=>{reset();remember();});
    input.addEventListener("keydown",e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();translate();}});
    slot.receive=(file,text,append,send,manual=false)=>{
      if(file.id!==source.id){source=file;input.value=drafts.get(ident())?.text||"";slot.previous="";}
      if(manual&&send&&input.value.endsWith("\n"+text)){tr.open=true;translate();return;}
      if(manual&&append&&slot.previous&&input.value===text)input.value=slot.previous;
      else if(!append&&input.value!==text)slot.previous=input.value;
      if(append&&input.value.endsWith("\n"+text))return;
      if(append&&input.value.trim()===text&&!send)return;
      input.value=append&&input.value.trim()?input.value.trim()+"\n"+text:text;
      tr.open=true;reset();remember();
      if(send)translate();
    };
    const prev=drafts.get(ident());input.value=prev?.text||"";reset();
    if(prev?.result){result.textContent=result.dataset.output=prev.result;copy.disabled=save.disabled=false;}
    U.button(ui,"打开文献对话",()=>open(win,attachment()),"secondary","chat");
    win.setTimeout(()=>{if(slots.has(body))follow(win);},0);
    return metrics;
  }
  function findSlot(win,item){
    const id=item.parentID||item.id,tab=win.Zotero_Tabs?.selectedID;
    return [...slots.values()].find(s=>{
      const details=s.body.closest("item-details");
      return s.win===win&&(s.id===id||s.id===item.id)&&s.body.isConnected&&(!details||(!readerItem(win)?!details.closest("context-pane"):details.tabID===tab));
    });
  }
  function reveal(win,item,fn,attempt=0){
    const tab=win.Zotero_Tabs?.selectedID;
    const d=win.document,reader=readerItem(win);
    const details=reader?d.getElementById(tab+"-context"):d.getElementById("zotero-item-details");
    if(!attempt){
      const pane=reader?d.querySelector("context-pane"):d.getElementById("zotero-item-pane");
      if(pane){pane.collapsed=false;if(reader)pane.mode="item";}
    }
    if(details&&attempt%5===0){
      const section=details.getPane?.(Metrics.section());
      if(section){const fold=section.querySelector("collapsible-section");if(fold)fold.open=true;}
      Promise.resolve(details.scrollToPane?.(Metrics.section(),"instant")).catch(()=>{});
    }
    const slot=findSlot(win,item);
    if(slot){fn(slot);return;}
    if(attempt<25)win.setTimeout(()=>{if(win.Zotero_Tabs?.selectedID===tab)reveal(win,item,fn,attempt+1);},100);
    else Zotero.alert?.(win,"ScholarRill","请展开原生条目栏，在 SR 期刊指标下打开划词翻译。");
  }
  function track(win,reader){
    const state={alt:false,drag:false};
    const targets=[win];
    try{
      const frame=reader?._iframe?.contentWindow;
      if(frame)targets.push(frame);
      for(const iframe of frame?.document?.querySelectorAll("iframe")||[])if(iframe.contentWindow)targets.push(iframe.contentWindow);
    }catch{}
    for(const [target,k] of keys)if(target.closed){k.remove();keys.delete(target);}
    for(const target of targets){
      if(keys.has(target))continue;
      const down=e=>{if(e.key==="Alt")state.alt=true;};
      const up=e=>{if(e.key==="Alt"){state.alt=false;state.drag=false;}};
      const pointer=e=>{for(const entry of keys.values())if(entry.win===win)entry.state.drag=false;state.drag=e.altKey;};
      const reset=()=>{state.alt=false;state.drag=false;};
      const handlers={keydown:down,keyup:up,pointerdown:pointer,blur:reset};
      for(const [k,v] of Object.entries(handlers))target.addEventListener(k,v,true);
      keys.set(target,{win,state,remove(){for(const [k,v] of Object.entries(handlers))target.removeEventListener(k,v,true);}});
    }
    return targets.some(t=>keys.get(t)?.state.alt||keys.get(t)?.state.drag);
  }
  function selection(win,reader,text,mode){
    const file=Zotero.Items.get(reader.itemID);if(!file)return;
    const alt=track(win,reader);
    const append=mode==="append"||(!mode&&alt);
    const send=mode==="translate"||(!mode&&!append&&profiles().translator?.auto);
    if(!mode&&!append&&!send){
      const slot=findSlot(win,file);
      if(slot)slot.receive(file,text,false,false);
      else{drafts.set(file.id,{text});if(drafts.size>20)drafts.delete(drafts.keys().next().value);}
      return;
    }
    reveal(win,file,slot=>slot.receive(file,text,append,send,!!mode));
  }
  // One atomic JSON file per library/attachment. Never persist images or network payloads.
  const writes=new Map();
  function session(){return {id:Date.now()+"-"+Math.random().toString(36).slice(2),name:"",turns:[],draft:""};}
  function selectChat(m,c){
    m.current=c;m.turns=c.turns;m.draft=c.draft||"";m.scope=null;m.crop=null;
  }
  function persist(m){
    if(!m.path||m.loading||m.readError)return;
    m.current.draft=m.draft;
    const data=JSON.stringify({version:1,active:m.current.id,chats:m.chats.map(c=>({
      id:c.id,name:c.name,draft:c.draft,turns:c.turns.map(t=>({
        q:t.q,a:t.a,selection:t.selection,scope:t.scope,label:t.label,evidence:t.evidence,at:t.at,
        visual:t.visual,limited:t.limited,scanned:t.scanned,error:t.a?undefined:t.error||"上次请求中断，请重新发送",cropped:t.cropped
      }))
    }))});
    const path=m.path;
    const task=(writes.get(path)||Promise.resolve()).then(()=>m.io.writeUTF8(path,data,{tmpPath:path+".tmp"})).then(()=>{m.writeError=false;},()=>{m.writeError=true;for(const fn of m.listeners)fn(false);});
    writes.set(path,task);
    task.then(()=>{if(writes.get(path)===task)writes.delete(path);});
  }
  function history(win,m,src){
    if(m.chats)return;
    m.chats=[session()];selectChat(m,m.chats[0]);
    const file=Zotero.Items.get(src.fileID||src.id);
    if(!win.IOUtils?.writeUTF8||!win.PathUtils||!file?.key||!Zotero.DataDirectory?.dir)return;
    m.io=win.IOUtils;m.path=win.PathUtils.join(Zotero.DataDirectory.dir,"scholarrill-chat-"+file.libraryID+"-"+file.key+".json");
    m.loading=true;
    (async()=>{
      await writes.get(m.path);
      if(!await m.io.exists(m.path))return;
      const data=JSON.parse(await m.io.readUTF8(m.path));
      if(data.version!==1||!data.chats?.length||!data.chats.every(c=>c.id&&Array.isArray(c.turns)&&c.turns.every(t=>typeof t.q==="string"&&(!t.a||typeof t.a==="string"))))throw Error("invalid");
      const scope=m.scope;
      m.chats=data.chats;selectChat(m,m.chats.find(c=>c.id===data.active)||m.chats[0]);m.scope=scope;
    })().catch(()=>{m.readError=true;}).finally(()=>{m.loading=false;for(const fn of m.listeners)fn(false);});
  }
  function open(win,item,opts={}){
    const current=panels.get(win);
    if(current?.itemID===item.id){current.focus(opts);return;}
    const src=LR.source(item);
    close(win);collapsed.delete(win);
    const U=LRUI.for(win),{h,d}=U;
    const host=h("div",{id:"leafread-panel"});
    host.dataset.file=String(src.fileID||"");
    host.setAttribute("role","dialog");host.setAttribute("aria-label","ScholarRill 文献对话");
    host.style.cssText="position:fixed;display:block;overflow:hidden;border-radius:15px;box-shadow:0 12px 48px #0003,0 0 0 1px #8884;z-index:2147482500";
    (d.body||d.documentElement).append(host);
    const {root,ui}=LRTheme.attach(host);
    ui.style.cssText="height:100%;min-height:0;background:var(--card);font-size:13px";
    root.append(h("style",{text:'.papers:not([hidden]) + .sheet .sessions select{display:none}.papers[hidden] + .sheet .name{display:none}.sheet{min-width:0;display:flex;flex-direction:column;padding:12px 16px}.node{white-space:normal}.foot{flex-wrap:wrap;padding-right:24px}.papers{width:clamp(190px,23%,280px);background:var(--sidebar);border-right:1px solid var(--border);padding:12px;display:flex;flex-direction:column;gap:8px}.papers .btn{width:100%;display:block;text-align:left;white-space:normal;overflow-wrap:anywhere;padding:8px;line-height:1.45}.papers .current{background:var(--accent-soft);color:var(--accent);font-weight:600}.papers .btn span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.bubble{font-size:14px;line-height:1.7}'}));
    const pref=preference(win);
    const box=pref.box||={w:Math.min(1020,win.innerWidth*.76),h:Math.min(860,win.innerHeight*.82)};
    const rail=h("aside",{class:"papers","aria-label":"文献与会话"});
    const rowBody=h("div",{style:{display:"flex",flex:"1",minHeight:"0"}},rail);
    const grip=h("div",{title:"拖动调整大小",style:{position:"absolute",zIndex:"10",bottom:"1px",right:"1px",width:"20px",height:"20px",cursor:"nwse-resize",background:"repeating-linear-gradient(135deg,transparent 0 3px,var(--text) 3px 4px)",clipPath:"polygon(100% 0,100% 100%,0 100%)"}});
    function layout(){
      const W=win.innerWidth,H=win.innerHeight,top=Math.min(76,H*.1);
      const w=Math.min(W-12,box.full?W:Math.max(420,box.w)),height=Math.min(H-top-6,box.full?H:Math.max(400,box.h));
      const x=box.full?6:Math.max(6,Math.min(box.x??(W-w)/2,W-w-6));
      const y=box.full?top:Math.max(top,Math.min(box.y??(H-height)/2,H-height-6));
      Object.assign(host.style,{left:x+"px",top:y+"px",width:w+"px",height:height+"px"});
      grip.hidden=!!box.full;rail.hidden=!!box.hide||w<670;
    }
    function drag(node,size){
      node.addEventListener("pointerdown",e=>{
        if(box.full||e.button!==0||e.target.closest("button"))return;
        const r=host.getBoundingClientRect();
        node.setPointerCapture(e.pointerId);e.preventDefault();
        node.onpointermove=v=>{
          const dx=v.clientX-e.clientX,dy=v.clientY-e.clientY;
          if(size)Object.assign(box,{x:r.x,y:r.y,w:Math.min(win.innerWidth-r.x-6,r.width+dx),h:Math.min(win.innerHeight-r.y-6,r.height+dy)});
          else Object.assign(box,{x:r.x+dx,y:r.y+dy});
          layout();
        };
        node.onlostpointercapture=()=>{node.onpointermove=null;};
      });
    }
    drag(grip,true);win.addEventListener("resize",layout);layout();
    const key=keyOf(src),revision=[item.dateModified,item.version,src.title,Zotero.Items.get(src.id)?.dateModified].join("|");
    let memory=paperCache.get(key)||{};
    if(memory.revision!==revision){memory.revision=revision;memory.doc=null;}
    memory.expanded=true;
    if(readerItem(win))pref.expand=true;
    memory.parentID=src.id;
    memory.listeners ||= new Set();history(win,memory,src);
    memory.turns=memory.turns||[];memory.folded=memory.folded||new Set();memory.layout=memory.layout||Templates.active();memory.draft=memory.draft||"";
    paperCache.delete(key);paperCache.set(key,memory);
    if(paperCache.size>12){
      for(const [k,m] of paperCache){
        if(k===key||m.job||m.listeners?.size)continue;
        m.doc=null;
        if(!m.loading&&!m.writeError&&!m.turns?.length&&!m.deep&&!m.draft&&!m.scope)paperCache.delete(k);
        if(paperCache.size<=12)break;
      }
    }
    if(opts.selection)memory.scope={text:opts.selection.text,page:opts.selection.page,pageLabel:opts.selection.pageLabel};
    else if(memory.scope===undefined)memory.scope=null;
    let tab=opts.tab==="map"?"map":"chat";
    let mode="auto",expanded=false,pageSpec="",fileID=src.fileID;
    function copyMessage(parent,title,value){
      const row=h("div",{class:"row",style:{marginTop:"6px",justifyContent:parent.classList.contains("user")?"flex-end":"flex-start"}});
      const btn=U.button(row,title,async()=>{
        const ok=await U.copy(value);
        btn.lastChild.textContent=ok?"已复制":"复制失败";
        win.setTimeout(()=>{btn.lastChild.textContent=title;},1600);
      },"ghost xs","copy");
      parent.append(row);
    }
    let doc=null,deepJob=null,dead=false,loadError="",deepProgress=null,progressCard=null;
    const dispose=()=>{
      dead=true;dismissCrop?.();memory.listeners.delete(refreshChat);if(draftTimer){win.clearTimeout(draftTimer);persist(memory);}
      win.removeEventListener("resize",layout);deepJob?.abort();host.remove();panels.delete(win);
    };
    panels.set(win,{itemID:item.id,reader:!!readerItem(win),dispose,memory,focus(next){
      if(next.selection)memory.scope={...next.selection};
      setTab(next.tab==="map"?"map":"chat");
      if(tab==="chat")input.focus();
    }});
    const title=src.title;
    const callWith=(c,route,onThinking)=>async(turns,signal,live)=>{
      const r=route||LR.model("chat");
      const timer=win.setTimeout(()=>{c.timedOut=true;c.abort();},90000);
      try{return await LR.chat(r.profile,r.key,turns,signal??c.signal,live&&onThinking?{...live,thinking:onThinking}:live);}
      finally{win.clearTimeout(timer);}
    };
    const status=U.message();
    const say=t=>{status.textContent=t||"";status.hidden=!t;};
    const safe=fn=>async()=>{try{await fn();}catch(e){say(e?.message||String(e));}};
    function viewer(){
      const reader=Zotero.Reader.getByTabID(win.Zotero_Tabs.selectedID);
      if(!reader||reader.itemID!==(doc?.id||fileID))return null;
      const frame=reader._internalReader?._primaryView?._iframeWindow;
      return (frame?.wrappedJSObject||frame)?.PDFViewerApplication;
    }
    async function jump(page,quote){
      if(!doc?.id||typeof page!=="number")return;
      try{await Zotero.Reader.open(doc.id,{pageIndex:page-1});}
      catch{say("无法打开原始附件");return;}
      if(!quote||!viewer())return;
      try{
        const app=viewer(),proxy=await app.pdfDocument.getPage(page),pdf=proxy.wrappedJSObject||proxy;
        const raw=await pdf.getTextContent(),items=(raw.wrappedJSObject||raw).items;
        const norm=v=>v.normalize("NFKC").replace(/[\s\u00ad-]/g,"").toLowerCase();
        let text="";const entries=[];
        for(const x of items){
          if(!x.str)continue;
          const from=text.length;text+=norm(x.str);entries.push({x,from,to:text.length});
        }
        const key=norm(quote);
        let start=key?text.indexOf(key):-1,end=start+key.length;
        if(start<0&&key.length>=16){
          for(const len of [Math.min(36,key.length),18,12]){
            const head=key.slice(0,len),idx=text.indexOf(head);
            if(idx>=0){start=idx;end=Math.min(text.length,idx+key.length);break;}
          }
        }
        if(start<0||!key)throw Error();
        await new Promise(r=>win.setTimeout(r,250));
        if(dead)return;
        const view=app.pdfViewer.getPageView(page-1),div=view.div;
        const layer=div.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml","div");
        layer.className="sr-quote";layer.style.cssText="position:absolute;inset:0;z-index:100;pointer-events:none;";
        const vp=view.viewport;
        for(const {x,from,to} of entries){
          if(to<=start||from>=end||from===to||!x.width)continue;
          const [a,b,c0,d0,left,y]=x.transform,ht=x.height||Math.hypot(a,b)||Math.hypot(c0,d0)||12;
          const r0=Math.max(0,start-from)/(to-from),r1=Math.min(1,(end-from)/(to-from));
          const x0=left+x.width*r0,x1=left+x.width*r1;
          const pts=[[x0,y+ht*.87],[x1,y+ht*.87],[x0,y-ht*.22],[x1,y-ht*.22]].map(([px,py])=>vp.convertToViewportPoint(px,py));
          const xs=pts.map(pt=>pt[0]),ys=pts.map(pt=>pt[1]);
          const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
          if(maxX-minX<1||maxY-minY<1)continue;
          const bar=layer.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml","div");
          bar.style.cssText="position:absolute;background:rgba(255,193,7,.43);border-radius:2px;left:"+minX+"px;top:"+minY+"px;width:"+(maxX-minX)+"px;height:"+(maxY-minY)+"px";
          layer.append(bar);
        }
        if(!layer.firstChild)throw Error();
        div.querySelector(".sr-quote")?.remove();div.append(layer);
        layer.firstChild.scrollIntoView({block:"center"});win.setTimeout(()=>layer.remove(),9000);
      }catch{say("已跳到第 "+page+" 页，未能定位原句。");}
    }
    let dismissCrop;
    async function capture(){
      const app=viewer(),page=app?.pdfViewer?.currentPageNumber;
      if(!page)throw Error("请先在阅读器打开要截图的页面");
      const media=await Paper.mediaInput(win,doc?.id||fileID,"image",String(page),new win.AbortController().signal);
      if(dead)return;
      const image=h("img",{src:media.parts[1].image_url.url,draggable:"false",style:{display:"block",maxHeight:"78vh",maxWidth:"88vw",cursor:"crosshair",userSelect:"none",touchAction:"none"}});
      const box=h("div",{style:{position:"absolute",border:"2px solid #0a8",background:"#14b8a633",pointerEvents:"none"}});
      const surface=h("div",{style:{position:"relative"}},image,box);
      const dialog=h("div",{class:"sr-crop",role:"dialog",style:{position:"fixed",inset:"0",zIndex:"2147483600",display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",background:"#111d",color:"white",gap:"8px"}});
      const row=h("div",{style:{display:"flex",gap:"12px",alignItems:"center"}},"第 "+page+" 页 · 拖动框选图表");
      const esc=e=>{if(e.key==="Escape")dismissCrop?.();};
      dismissCrop=()=>{win.removeEventListener("keydown",esc,true);dialog.remove();dismissCrop=null;};
      win.addEventListener("keydown",esc,true);
      const ownerID=doc?.id||fileID;
      let origin,rect;
      const apply=U.button(row,"使用选区",()=>{
        if(!rect||rect[2]<8||rect[3]<8)return;
        const dispW=image.getBoundingClientRect().width||1;
        const scale=image.naturalWidth/dispW;
        const x=Math.max(0,Math.min(image.naturalWidth-1,Math.round(rect[0]*scale)));
        const y=Math.max(0,Math.min(image.naturalHeight-1,Math.round(rect[1]*scale)));
        const w=Math.max(1,Math.min(image.naturalWidth-x,Math.round(rect[2]*scale)));
        const hgt=Math.max(1,Math.min(image.naturalHeight-y,Math.round(rect[3]*scale)));
        const canvas=h("canvas");
        canvas.width=w;canvas.height=hgt;
        canvas.getContext("2d").drawImage(image,x,y,w,hgt,0,0,w,hgt);
        memory.crop={page,fileID:ownerID,url:canvas.toDataURL("image/jpeg",.94)};
        dismissCrop();renderTokens();input.focus();
      });
      apply.disabled=true;
      U.button(row,"取消",()=>dismissCrop?.());
      dialog.addEventListener("click",e=>{if(e.target===dialog)dismissCrop?.();});
      dialog.append(surface,row);win.document.documentElement.append(dialog);
      const point=e=>{const r=image.getBoundingClientRect();return [Math.max(0,Math.min(r.width,e.clientX-r.left)),Math.max(0,Math.min(r.height,e.clientY-r.top))];};
      image.addEventListener("pointerdown",e=>{
        if(e.button!==0)return;
        e.preventDefault();origin=point(e);rect=null;apply.disabled=true;
        box.style.width=box.style.height="0px";
        if(e.isTrusted)image.setPointerCapture(e.pointerId);
      });
      const move=e=>{
        if(!origin)return;
        const [a,b]=origin,[x,y]=point(e);
        rect=[Math.min(a,x),Math.min(b,y),Math.abs(a-x),Math.abs(b-y)];
        ["left","top","width","height"].forEach((k,i)=>box.style[k]=rect[i]+"px");
      };
      image.addEventListener("pointermove",move);
      image.addEventListener("pointercancel",()=>{origin=null;});
      image.addEventListener("pointerup",e=>{move(e);origin=null;apply.disabled=!rect||rect[2]<8||rect[3]<8;});
    }
    // ---- header: attachment, size, view switch
    const head=h("div",{class:"topbar",style:{display:"flex",flexDirection:"column",gap:"10px",flex:"none"}});
    const stats=h("span",{class:"small tertiary mono"},"正在读取…");
    const line=h("div",{class:"row tight"},h("span",{class:"semibold ellipsis grow",title},doc?.name||title),stats);
    line.style.cssText="flex-wrap:nowrap;cursor:move;user-select:none";drag(line,false);
    const side=U.button(null,"文献",()=>{box.hide=!box.hide;if(host.clientWidth<670){box.full=true;box.hide=false;}layout();syncSize();},"secondary sm");
    line.prepend(side);
    const zoom=U.button(line,"放大",()=>{box.full=!box.full;layout();syncSize();},"ghost sm");
    function syncSize(){zoom.textContent=zoom.title=box.full?"还原":"放大";side.title="显示或隐藏文献和历史对话";}
    syncSize();
    U.iconButton(line,"search","文献工作台",()=>openWorkbench(win));
    U.iconButton(line,"gear","偏好设置",()=>openWorkbench(win,{view:"prefs"}));
    U.iconButton(line,"close","收起",()=>{memory.expanded=false;preference(win).expand=false;collapsed.add(win);close(win);});
    const seg=U.seg(TABS,tab,setTab);
    seg.classList.add("wide");
    head.append(line,seg);
    ui.append(head);
    // ---- body
    const sheet=h("div",{class:"sheet",style:{paddingTop:"10px"}});
    rowBody.append(sheet);ui.append(rowBody,grip);
    const views={};
    for(const k of ["chat","deep","map"]){views[k]=h("div",{hidden:k!==tab,style:{display:"flex",flexDirection:"column",flex:"1",minHeight:"0",overflowY:"hidden"}});sheet.append(views[k]);}
    // ===== chat: a stream of turns plus a composer with context tokens
    const flow=h("div",{style:{flex:"1",minHeight:"120px",overflowY:"auto",display:"flex",flexDirection:"column",gap:"12px",padding:"2px 2px 8px"}});
    const composer=h("div",{class:"card",style:{padding:"10px",display:"flex",flexDirection:"column",gap:"8px",flex:"none",position:"relative",marginTop:"10px"}});
    const sessions=h("div",{class:"row tight sessions",style:{flexWrap:"wrap",marginBottom:"6px"}});
    views.chat.append(sessions,flow,composer);
    const papers=h("div",{style:{overflowY:"auto",flex:"1"}}),threads=h("div",{style:{overflowY:"auto",flex:"1"}});
    const search=h("input",{type:"search",class:"input",placeholder:"搜索文献","aria-label":"搜索对话文献"});
    rail.append(h("h3",{},"文献"),search,papers,h("h3",{},"本篇历史对话"),threads);
    const docs=new Map();
    function include(file){
      if(!file||docs.has(file.id))return;
      try{docs.set(file.id,{file,name:LR.source(file).title||"未命名文献"});}catch{}
    }
    function drawPapers(){
      papers.replaceChildren();
      for(const {file,name} of docs.values()){
        if(!name.toLowerCase().includes(search.value.trim().toLowerCase()))continue;
        const b=U.button(papers,h("span",{},name),safe(async()=>{
          if(file.id===item.id)return;
          if(file.isPDFAttachment?.()){
            await Zotero.Reader.open(file.id);
            if(!dead)follow(win);
          }else{
            win.Zotero_Tabs.select("zotero-pane");open(win,file);
          }
        }),"ghost"+(file.id===item.id?" current":""));
        b.title=name;b.dataset.paper=String(file.id);
      }
      if(!papers.childElementCount)papers.textContent="没有匹配的文献";
    }
    include(item);
    for(const t of win.Zotero_Tabs?._tabs||[])if(t.type==="reader"){const id=Zotero.Reader.getByTabID(t.id)?.itemID||t.data?.itemID;if(id)include(Zotero.Items.get(id));}
    search.addEventListener("input",drawPapers);drawPapers();
    (async()=>{
      if(!win.IOUtils?.getChildren||!Zotero.DataDirectory?.dir)return;
      for(const path of await win.IOUtils.getChildren(Zotero.DataDirectory.dir)){
        if(dead)return;
        const match=/[\\/]scholarrill-chat-(\d+)-([A-Z0-9]+)\.json$/i.exec(path);
        if(match)try{include(Zotero.Items.getByLibraryAndKey(Number(match[1]),match[2]));}catch{}
      }
      drawPapers();
    })().catch(()=>{if(!dead)papers.append(h("div",{class:"muted"},"无法读取更多本地记录"));});
    function drawSessions(){
      threads.replaceChildren();
      sessions.replaceChildren();
      if(memory.loading){sessions.textContent="读取本地对话…";return;}
      const list=U.select("历史对话",memory.chats.map(c=>[c.id,c.name||U.short(c.turns[0]?.q||"新对话",30)]),memory.current.id);
      list.style.cssText="flex:1;min-width:88px;width:0";list.disabled=!!memory.job;
      sessions.append(h("span",{class:"name grow semibold ellipsis"},list.selectedOptions[0]?.textContent||"新对话"),list);
      function change(c){
        memory.current.draft=input.value;
        selectChat(memory,c);input.value=memory.draft;mode="auto";expanded=false;pageSpec="";
        persist(memory);for(const fn of memory.listeners)fn(false);
      }
      for(const c of memory.chats){
        const label=c.name||c.turns[0]?.q||"新对话";
        const b=U.button(threads,h("span",{},label),()=>{if(!memory.job&&c!==memory.current)change(c);},"ghost"+(c===memory.current?" current":""));
        b.title=label;b.disabled=!!memory.job;
      }
      list.addEventListener("change",()=>{if(!memory.job)change(memory.chats.find(c=>c.id===list.value));});
      const action=(label,fn)=>{const b=U.button(sessions,label,fn,"ghost xs");b.disabled=!!memory.job;};
      action("＋ 新对话",()=>{const c=session();memory.chats.unshift(c);change(c);});
      action("改名",()=>{const v=win.prompt("对话名称",list.selectedOptions[0].textContent);if(v?.trim()){memory.current.name=v.trim().slice(0,80);persist(memory);drawSessions();}});
      action("删除",()=>{if(win.confirm("删除本地对话及草稿？此操作无法撤销。")){
        memory.chats=memory.chats.filter(c=>c!==memory.current);
        if(!memory.chats.length)memory.chats.push(session());change(memory.chats[0]);
      }});
      if(memory.readError||memory.writeError)sessions.append(h("span",{class:"amber small"},"历史文件读写失败，本轮仅在内存中保留"));
    }
    function evidenceBox(evidence){
      const box=h("details",{class:"evidence"},h("summary",null,"展开原文证据句"));
      for(const f of evidence)box.append(h("p",null,typeof f.page==="number"?h("span",{class:"cite",style:{cursor:"default",marginRight:"6px"}},"p."+f.page):null,"“"+f.quote+"”"));
      return box;
    }
    // Answer text with [[n]] citations rendered as page pills. Only markup written as text nodes.
    function rich(text,evidence){
      const box=h("div",{class:"wrap"});
      const cite=n=>{
        const f=evidence?.[n-1],located=typeof f?.page==="number";
        const b=h("button",{type:"button",class:"cite",title:f?.quote||(located?"":"证据未定位")},located?"p."+f.page+" ↗":"引用待核对");
        if(located)b.addEventListener("click",()=>jump(f.page,f.quote));else b.disabled=true;
        return b;
      };
      const inline=(node,s)=>{
        const re=/\[\[(\d+)\]\]|\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;
        let last=0,m;
        while((m=re.exec(s))){
          if(m.index>last)node.append(s.slice(last,m.index));
          if(m[1])node.append(cite(Number(m[1])));
          else if(m[2]!==undefined)node.append(h("strong",null,m[2]));
          else node.append(h("code",null,m[3]));
          last=m.index+m[0].length;
        }
        if(last<s.length)node.append(s.slice(last));
      };
      let list=null;
      for(const raw of String(text).split(/\n/)){
        const l=raw.trim();
        if(!l){list=null;continue;}
        if(/^(- |\d+\. )/.test(l)){
          if(!list){list=h("ul",{style:{margin:"4px 0",paddingLeft:"18px"}});box.append(list);}
          const li=h("li");inline(li,l.replace(/^(- |\d+\. )/,""));list.append(li);continue;
        }
        list=null;
        const p=h("p",{style:{margin:"4px 0"}});inline(p,l);box.append(p);
      }
      return box;
    }
    const scrollEnd=()=>win.requestAnimationFrame(()=>{flow.scrollTop=flow.scrollHeight;});
    function pendingText(t){
      return t.preview||"●  "+(t.progress||"正在准备论文")+"  ·  "+Math.floor((Date.now()-t.started)/1000)+" 秒";
    }
    function renderChat(){
      flow.replaceChildren();
      if(!memory.turns.length){
        const intro=h("div",{class:"stack",style:{marginTop:"8px"}});
        intro.append(h("div",{class:"inset"},h("div",{class:"semibold"},"向这篇论文提问"),
          h("p",{class:"small muted",style:{marginTop:"4px"}},loadError?"无法提取文本："+loadError:doc?.abstractOnly?"当前没有可读取的 PDF，回答依据题名和摘要。":"首问优先阅读整篇论文，追问可定位相关段落。点下方论文按钮，可锁定每轮使用全文。")));
        if(doc){
          const chips=h("div",{class:"row"});
          for(const q of Templates.quick().slice(0,4))chips.append(h("button",{type:"button",class:"chip",onclick:()=>send(q.text)},q.name));
          intro.append(chips);
        }
        flow.append(intro);
        return;
      }
      for(const t of memory.turns){
        const user=h("div",{class:"bubble user"});
        if(t.selection)user.append(h("div",{class:"small muted wrap",title:t.selection},"“"+U.short(t.selection,120)+"”"));
        user.append(t.q);copyMessage(user,"复制问题",t.q);flow.append(user);
        const b=h("div",{class:"bubble bot"});
        if(t.a){
          b.append(rich(t.a,t.evidence));
          if(t.evidence?.length)b.append(evidenceBox(t.evidence));
          b.append(h("details",{class:"small tertiary",style:{marginTop:"6px"}},h("summary",{style:{cursor:"pointer"}},"本轮附件与用量"),[t.label,t.visual?"":t.limited?"检索 "+t.scanned+" 个片段":t.scanned+" 页",t.cached?"复用本地上下文":"",t.trimmed?"仅带入最近 "+t.historyCount+" 轮":"",t.hit>0?"网关缓存命中 "+t.hit+" tokens":"",t.fallback?"非流式":""].filter(Boolean).join(" · ")));
          copyMessage(b,"复制回答",t.a.replace(/\[\[(\d+)\]\]/g,(_,i)=>{
            const page=t.evidence?.[Number(i)-1]?.page;
            return typeof page==="number"?"（PDF p."+page+"）":page?"（"+page+"）":"";
          }));
        }else if(t.error){
          const retry=h("button",{type:"button",class:"btn secondary xs"},"重试");
          retry.addEventListener("click",()=>{if(memory.job)return;if(t.cropped){input.value=memory.draft=t.q;return;}memory.turns.splice(memory.turns.indexOf(t),1);memory.scope=t.scope||null;send(t.q);});
          if(t.cropped){retry.textContent="重新框选";retry.addEventListener("click",safe(capture),true);}
          b.append(h("span",{class:"amber"},t.error)," ",retry);
        }else if(memory.job){
          b.style.whiteSpace="pre-wrap";
          b.textContent=pendingText(t);
        }
        flow.append(b);
      }
    }
    const tokens=h("div",{class:"row tight",style:{flexWrap:"wrap"}});
    const input=U.area({placeholder:"继续向这篇文献提问…","aria-label":"向这篇文献提问",rows:1});
    input.value=memory.draft;
    U.autoResize(input,160);
    let draftTimer;
    input.addEventListener("input",()=>{memory.draft=input.value;memory.current.draft=input.value;
      win.clearTimeout(draftTimer);draftTimer=win.setTimeout(()=>persist(memory),400);});
    const sendBtn=h("button",{type:"button",class:"btn round primary","aria-label":"发送",title:"发送"},U.icon("send",15,2.2));
    const sendRow=h("div",{class:"row tight"},input,sendBtn);
    const quickMenu=h("div",{class:"card",hidden:"",style:{position:"absolute",bottom:"100%",left:"0",right:"0",marginBottom:"6px",padding:"6px",zIndex:"5",maxHeight:"220px",overflow:"auto",display:"flex",flexDirection:"column",gap:"2px"}});
    composer.append(tokens,sendRow,quickMenu);
    const effortKey="extensions.leafread.readerEffort";
    const efforts=()=>/deepseek/i.test(profiles().chat?.model||"")?
      [["default","模型默认"],["none","关闭"],["low","低"],["high","高"],["max","最高"]]:
      [["default","模型默认"],["none","关闭"],["low","低"],["medium","中"],["high","高"]];
    function selectedEffort(){
      const value=Services.prefs.getStringPref(effortKey,"default");
      return efforts().find(([k])=>k===value)||efforts()[0];
    }
    function renderTokens(){
      tokens.replaceChildren();
      if(fileID||doc?.id){
        const add=U.button(tokens,"＋",()=>{expanded=!expanded;renderTokens();},"secondary xs");
        add.setAttribute("aria-label","附件选项");
        U.button(tokens,"截图",safe(capture),"secondary xs").disabled=!!memory.job;
        add.title="优先发送完整 PDF，原件未验证时发送全文和全部识别到的图表页";
        if(expanded){
          for(const [key,label] of [["auto","自动 · 原件优先"],["all","全文和全部图表"],["image","指定图表页"],["pdf","发送 PDF 原件"],["text","仅正文"]]){
            U.button(tokens,label,()=>{mode=key;expanded=false;renderTokens();},mode===key?"primary xs":"secondary xs");
          }
        }
      }
      if(memory.crop){
        tokens.append(h("img",{src:memory.crop.url,style:{maxHeight:"54px",maxWidth:"108px"}}));
        U.button(tokens,"仅截图 p."+memory.crop.page+" ×",()=>{memory.crop=null;renderTokens();},"secondary xs");
      }else if(mode==="image"){
        const field=h("input",{class:"input",placeholder:"页码 2,4-5","aria-label":"图表页码",style:{width:"108px",height:"28px"}});
        field.value=pageSpec;
        field.addEventListener("input",()=>{pageSpec=field.value;});
        tokens.append(field,h("span",{class:"small muted"},"正文 + 最多 4 页"));
      }else if(mode==="pdf")tokens.append(h("span",{class:"small muted"},"每轮发送完整文件 · 需 PDF 支持"));
      else if(doc&&!doc.abstractOnly){
        const pin=h("button",{type:"button",class:"btn secondary xs",title:"点此切换。锁定后每轮都发送全文，超出窗口时会提示。","aria-pressed":String(!!memory.pinFull)},memory.pinFull?"已锁定全文":"已附论文 · "+doc.pages.length+" 页");
        pin.addEventListener("click",()=>{memory.pinFull=!memory.pinFull;renderTokens();});
        tokens.append(pin);
      }else tokens.append(h("span",{class:"token"},doc?"题名与摘要":loadError?"未读取论文":"正在读取论文…"));
      if(mode==="all")tokens.append(h("span",{class:"small muted"},"全文和全部图表"));
      if(mode==="text")tokens.append(h("span",{class:"small muted"},"仅正文"));
      if(memory.scope){
        const remove=h("button",{type:"button",title:"移除选区，恢复全文","aria-label":"移除选区"},"×");
        remove.addEventListener("click",()=>{memory.scope=null;renderTokens();});
        tokens.append(h("span",{class:"token accent",title:U.short(memory.scope.text,120)},typeof memory.scope.page==="number"?"p."+memory.scope.page+" 选区":"选区",remove));
      }
      const slash=h("button",{type:"button",class:"btn link"},"/ 提示词");
      slash.addEventListener("click",()=>{
        quickMenu.hidden=!quickMenu.hidden;
        if(quickMenu.hidden)return;
        quickMenu.replaceChildren();
        for(const q of Templates.quick()){
          const b=h("button",{type:"button",class:"btn ghost",style:{justifyContent:"flex-start",textAlign:"left"}},h("span",{class:"semibold"},q.name),h("span",{class:"muted ellipsis"},q.text));
          b.addEventListener("click",()=>{input.value=q.text;memory.draft=q.text;U.autogrow(input,160);quickMenu.hidden=true;input.focus();});
          quickMenu.append(b);
        }
      });
      const effort=U.select("思考强度",efforts(),selectedEffort()[0]);
      effort.style.cssText="width:auto;max-width:112px;height:28px;padding:2px 6px;font-size:12px";
      effort.title="仅影响文献问答。模型默认不发送额外参数，其他档位需要网关支持。";
      effort.disabled=!!memory.job;
      effort.addEventListener("change",()=>Services.prefs.setStringPref(effortKey,effort.value));
      tokens.append(slash,h("label",{class:"row tight small muted",style:{marginLeft:"auto"}},"思考",effort));
    }
    async function send(text){
      const q=String(text||"").trim();
      if(memory.loading||memory.job||dead||!q)return;
      if(!doc&&!memory.crop&&(mode==="text"||(!fileID&&!loadError))){say(loadError||"正在提取文本，请稍候再发送。");return;}
      let route;
      try{route=LR.model("chat");}catch(e){say(e.message);return;}
      const [effort,effortName]=selectedEffort();
      const chatRoute={...route,profile:{...route.profile,readerEffort:effort}};
      const id=doc?.id||fileID;
      let kind=mode,spec=pageSpec;
      const reader=Zotero.Reader.getByTabID(win.Zotero_Tabs.selectedID);
      if(kind==="auto"&&(!id||!win.IOUtils))kind="text";
      if(kind==="auto"&&id&&reader?.itemID!==id){say("请打开对应 PDF 后再发送，或选择仅正文");return;}
      if(!doc&&kind==="text"){say(loadError||"请先打开 PDF");return;}
      if(kind==="image"&&!spec.trim()){say("请填写 PDF 物理页码，例如 2,4-5");return;}
      say("");
      quickMenu.hidden=true;
      const scope=memory.scope;
      const rawCrop=memory.crop;memory.crop=null;
      const crop=rawCrop&&(!rawCrop.fileID||rawCrop.fileID===id)?rawCrop:null;
      if(crop)kind="crop";
      const turn={q,selection:scope?.text,scope,cropped:!!crop};
      memory.scope=null;
      memory.turns.push(turn);
      if(input.value.trim()===q){input.value="";memory.draft="";U.autogrow(input,160);}
      const c=memory.job=new win.AbortController();
      memory.owner=win;persist(memory);
      const notify=partial=>{for(const fn of memory.listeners)fn(partial);};
      turn.started=Date.now();
      const ticker=win.setInterval(()=>{if(!turn.preview&&memory.job===c)notify(true);},1000);
      notify(false);
      try{
        let scheduled=false;
        const onText=value=>{
          turn.preview=value;
          if(scheduled)return;
          scheduled=true;
          win.setTimeout(()=>{
            scheduled=false;
            if(memory.job===c&&!c.signal.aborted)notify(true);
          },35);
        };
        const progress=msg=>{turn.progress=msg;notify(true);};
        const auto=kind==="auto";
        let reason="";
        if(auto){
          progress("校验模型能否读取 PDF 文字和图像…");
          reason=await Paper.probe(win,route.profile,callWith(c,route),c.signal);
          kind=reason?"all":"pdf";
        }
        const run=async()=>{
          if(kind==="all"&&!doc){progress("正在读取全文…");doc=memory.doc=await Paper.load(src);}
          const media=crop?{label:"局部截图 p."+crop.page,parts:[{type:"text",text:"仅提供 PDF 第 "+crop.page+" 页局部截图。"},{type:"image_url",image_url:{url:crop.url}}]}:kind==="text"?null:await Paper.mediaInput(win,id,kind,spec,c.signal,reader,progress);
          if(media&&reason)media.reason=reason+" · ";
          return Paper.respond(doc||{id,pages:[]},memory.turns.slice(-21,-1),q,callWith(c,chatRoute,()=>progress("正在思考…")),c.signal,scope||null,{
          media,pinFull:memory.pinFull,windowSize:route.profile.contextWindow,stream:route.profile.stream,onText,
          onPlan:()=>progress(route.profile.stream===false?"流式已关闭，等待完整回答…":"已发送，等待模型响应…"),
          onProgress:msg=>{turn.progress=msg;notify(true);}
        });
        };
        let result;
        try{result=await run();}
        catch(e){
          if(!auto||kind!=="pdf"||turn.preview||c.signal.aborted||!/HTTP (400|413|415|422|429|5\d\d)|原件超过/.test(e.message))throw e;
          reason="原件发送失败 "+e.message.split(" ·")[0];kind="all";
          result=await run();
        }
        if(effort!=="default")result.label+=" · 请求思考强度："+effortName;
        Object.assign(turn,result);

      }catch(e){
        turn.error=c.timedOut?"请求超时（90 秒），请重试或点 ＋ 选择仅正文":c.signal.aborted?"已停止":e.message+(kind!=="text"&&/HTTP (400|413|415|422)/.test(e.message)?"。请检查文件大小和网关、模型的输入支持，或点 ＋ 选择仅正文。":"");
      }finally{
        win.clearInterval(ticker);persist(memory);delete turn.preview;delete turn.progress;
        if(memory.job===c){memory.job=null;memory.owner=null;notify(false);}
      }
    }
    const stopChat=h("button",{type:"button",class:"btn round secondary","aria-label":"停止",title:"停止"},U.icon("stop",14,2.2));
    stopChat.addEventListener("click",()=>memory.job?.abort());
    function refreshChat(partial=false){
      if(dead)return;
      if(partial&&memory.job&&flow.lastElementChild){
        const atEnd=flow.scrollHeight-flow.scrollTop-flow.clientHeight<70;
        const turn=memory.turns.at(-1);
        flow.lastElementChild.textContent=pendingText(turn);
        if(atEnd)scrollEnd();
        return;
      }
      drawSessions();input.disabled=sendBtn.disabled=!!memory.loading;
      if(input.value!==memory.draft)input.value=memory.draft;
      if(memory.job)sendBtn.replaceWith(stopChat);else stopChat.replaceWith(sendBtn);
      renderChat();renderTokens();scrollEnd();
    }
    memory.listeners.add(refreshChat);
    sendBtn.addEventListener("click",()=>send(input.value));
    input.addEventListener("keydown",e=>{
      if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();send(input.value);}
      else if(e.key==="Escape")quickMenu.hidden=true;
    });
    // ===== deep reading: one extraction, any number of layouts
    const layoutSelect=U.select("笔记排版",Templates.layouts().map(l=>[l.id,l.name]),memory.layout);
    layoutSelect.addEventListener("change",()=>{memory.layout=layoutSelect.value;Templates.setActive(memory.layout);renderDeep();});
    const deepStage=h("div",{class:"stack",style:{marginTop:"12px"}});
    views.deep.append(h("div",{class:"row between",style:{flex:"none"}},h("span",{class:"small muted"},"笔记排版（切换不重调模型）"),layoutSelect),deepStage);
    const describe=()=>doc?(doc.abstractOnly?"题名与摘要 · "+doc.chars+" 字符":"PDF · "+doc.pages.filter(Boolean).length+"/"+doc.pages.length+" 页有文字 · "+doc.chars+" 字符 · "+doc.groups.length+" 段"):"";
    const itemsNow=()=>memory.deep?.data.items||[];
    function variableItems(v){
      if(v==="findings")return itemsNow();
      const topic=Templates.dimensions()[v];
      return topic?itemsNow().filter(f=>Notes.norm(f.topic)===topic):null;
    }
    function findingRow(f){
      const located=typeof f.page==="number";
      const row=h("div",{class:"row top tight"},h("div",{class:"grow wrap"},f.claim));
      const page=h("button",{type:"button",class:"pill solid",title:located?"跳到 PDF p."+f.page:"原句未能在该页核对"},located?"p."+f.page+" ↗":"未定位");
      if(located)page.addEventListener("click",()=>jump(f.page,f.quote));else page.disabled=true;
      row.append(page);
      const edit=h("button",{type:"button",class:"btn secondary xs"},"编辑");
      edit.addEventListener("click",()=>{
        const area=U.area({rows:4,"aria-label":"修订精读要点"});
        area.value=f.claim;
        row.replaceChildren(area);
        U.button(row,"保存修订",()=>{
          if(!area.value.trim())return say("要点不能为空");
          f.claim=area.value.trim();f.edited=true;renderDeep();
        },"primary xs");
        U.button(row,"取消",renderDeep,"secondary xs");
      });
      row.append(edit);
      if(f.edited)row.append(U.pill("已修订","accent"));
      if(f.quote)row.append(h("details",{class:"fold",style:{flexBasis:"100%"}},h("summary",null,"原句"),h("p",{class:"small muted wrap",style:{margin:"4px 0 0"}},"“"+f.quote+"”")));
      return row;
    }
    function introCard(heading,text,action){
      const card=h("div",{class:"card",style:{padding:"18px",display:"flex",flexDirection:"column",gap:"10px"}});
      card.append(h("div",{class:"h2"},heading),h("p",{class:"small muted wrap"},text));
      action(card);
      return card;
    }
    function renderDeep(){
      deepStage.replaceChildren();
      if(deepProgress){deepStage.append(progressCard);return;}
      if(!memory.deep){
        deepStage.append(introCard("AI 精读","按研究问题、方法、关键参数、主要结果、局限和创新点整理全文，每条要点都带可核对的原文和页码。",card=>{
          if(doc)card.append(h("p",{class:"small tertiary"},describe()));
          if(memory.deepError)card.append(h("p",{class:"small amber wrap"},memory.deepError));
          const go=U.button(card,memory.deepError?"重新精读":"发送全文并精读",runDeep,"primary","sparkle");
          go.disabled=!doc;
        }));
        return;
      }
      const bar=h("div",{class:"row between"},h("span",{class:"small tertiary"},memory.deep.model+" · "+memory.deep.data.items.length+" 条要点"));
      U.button(bar,"重新精读",runDeep,"secondary sm","refresh");
      deepStage.append(bar);
      for(const s of Notes.sections(memory.layout)){
        const items=variableItems(s.variable);
        const card=h("div",{class:"inset",style:{display:"flex",flexDirection:"column",gap:"8px"}});
        const head=h("div",{class:"row between"},h("span",{class:"semibold"},s.title));
        if(!items)head.append(U.pill("未知变量 {{"+s.variable+"}}","amber"));
        else if(!items.length)head.append(U.pill("未报告","amber"));
        else{
          // pages of the whole section, as a quick jump; a single page is already on every row
          const pages=[...new Set(items.map(f=>f.page).filter(x=>typeof x==="number"))].slice(0,4);
          if(pages.length>1){
            const box=h("div",{class:"row tight"});
            for(const p of pages){
              const b=h("button",{type:"button",class:"cite"},"p."+p+" ↗");
              b.addEventListener("click",()=>jump(p));
              box.append(b);
            }
            head.append(box);
          }
        }
        card.append(head);
        if(items)for(const f of items)card.append(findingRow(f));
        deepStage.append(card);
      }
    }
    async function runDeep(){
      if(itemsNow().some(f=>f.edited)&&!win.confirm("重新精读会替换本次手工修订。请先保存笔记或导出。继续吗？"))return;
      if(!doc||deepJob){say(deepJob?"正在处理另一项请求，请稍后重试":loadError||"正在加载文献");return;}
      let route;
      try{route=LR.model("chat");}catch(e){say(e.message);return;}
      say("");
      delete memory.deepError;
      const c=deepJob=new win.AbortController();
      const stop=h("button",{type:"button",class:"btn secondary sm"},"停止");
      stop.addEventListener("click",()=>c.abort());
      const text=h("span",{class:"small muted"},"正在精读 0 / "+doc.groups.length+" 段");
      progressCard=h("div",{class:"card",style:{padding:"12px 14px",display:"flex",flexDirection:"column",gap:"8px"}},U.spinner(""),text,stop);
      deepProgress={n:0,total:doc.groups.length};
      if(tab==="map")renderMap();else renderDeep();
      try{
        const data=await Paper.analyze(doc,"",callWith(c,route),(n,total)=>{deepProgress={n,total};text.textContent="正在精读 "+n+" / "+total+" 段";},c.signal);
        if(dead)return;
        memory.deep={data,model:route.profile.model};
        memory.folded=new Set();
        deepProgress=null;
        if(tab==="deep")renderDeep();else if(tab==="map")renderMap();
      }catch(e){
        if(dead)return;
        deepProgress=null;
        memory.deepError=c.timedOut?"精读请求超时（90 秒），请重试":c.signal.aborted?"已取消":e.message;
        if(tab==="deep")renderDeep();else if(tab==="map")renderMap();
        if(tab!=="chat"&&memory.deep)say(memory.deepError);
      }finally{
        if(deepJob===c)deepJob=null;
        progressCard=null;
      }
    }
    // ===== mind map
    const mapBar=h("div",{class:"row tight",style:{flex:"none",flexWrap:"wrap"}});
    U.button(mapBar,"SVG",()=>exportMap("svg"),"secondary sm","external");
    U.button(mapBar,"Markdown",()=>exportMap("md"),"secondary sm","file");
    const mapStage=h("div",{class:"stack",style:{flex:"1",minHeight:"0",marginTop:"12px"}});
    U.button(mapBar,"编辑要点",()=>setTab("deep"),"secondary sm");
    const exportStatus=h("div",{class:"small wrap",role:"status"});
    views.map.append(mapBar,exportStatus,mapStage);
    function renderMap(){
      mapStage.replaceChildren();
      for(const b of mapBar.querySelectorAll("button"))b.disabled=!memory.deep||!!deepProgress;
      if(deepProgress){mapStage.append(progressCard);return;}
      if(!memory.deep){
        mapStage.append(introCard("思维导图",doc?.abstractOnly?"仅有题名和摘要，将据此提取要点。":"仅在点击生成时提取论文要点并绘图。可以同时继续对话。",card=>{
          const message=loadError||memory.deepError;
          if(message)card.append(h("p",{class:"amber wrap"},message));
          const run=U.button(card,doc?(memory.deepError?"重试生成导图":doc.abstractOnly?"发送摘要并生成导图":"发送全文并生成导图"):loadError?"无法读取文献":"读取文献中…",runDeep,"primary");
          run.disabled=!doc;
        }));
        return;
      }
      const canvas=h("div",{class:"inset",style:{position:"relative",overflow:"auto",flex:"1",minHeight:"240px"}});
      mapStage.append(canvas);
      try{Mindmap.draw(canvas,title,memory.deep.data,{folded:memory.folded,U,onLeaf:f=>jump(f.page,f.quote),
        onToggle:t=>{memory.folded.has(t)?memory.folded.delete(t):memory.folded.add(t);renderMap();}});}catch(e){canvas.textContent="导图绘制失败 · "+e.message;}
    }
    async function exportMap(kind){
      if(!memory.deep)return;
      exportStatus.textContent="正在准备导出…";
      try{
      const name=Notes.fileSafe(Notes.context(Zotero.Items.get(src.id),doc,null).citekey||title);
      const path=kind==="svg"?await Notes.exportFile(win,name+".svg",Mindmap.toSvg(title,memory.deep.data,{folded:memory.folded}),["SVG","*.svg"]):
        await Notes.exportFile(win,name+"-导图.md",Notes.outline(title,memory.deep.data));
      exportStatus.textContent=path?"已导出 "+path:"已取消导出";
      }catch(e){exportStatus.textContent="导出失败 · "+e.message;}
    }
    // ===== footer: the same content as a Zotero note or a Markdown file
    const foot=h("div",{class:"topbar row",style:{flex:"none"}});
    // The transcript and the outline open with their own "# title": that line becomes the note heading.
    const split=md=>{const m=md.match(/^# (.+)\r?\n(?:\r?\n)?/);return m?{heading:m[1],body:md.slice(m[0].length)}:{heading:title,body:md};};
    async function content(){
      const parent=Zotero.Items.get(src.id);
      if(tab==="chat"){
        const turns=memory.turns.filter(t=>t.a);
        return turns.length?split(Notes.transcript(title,turns)):null;
      }
      if(!memory.deep)return null;
      if(tab==="map")return split(Notes.outline(title,memory.deep.data));
      const metrics=await Metrics.forItem(parent,win);
      return {heading:"AI 精读 · "+(Templates.layouts().find(l=>l.id===memory.layout)?.name||""),body:Notes.render(memory.layout,Notes.context(parent,doc,memory.deep.data,{model:memory.deep.model,links:true,metrics}))};
    }
    const saveBtn=U.button(foot,src.standalone?"存为 Zotero 笔记":"存为 Zotero 子笔记",safe(async()=>{
      const c=await content();
      if(!c){say(tab==="chat"?"还没有可保存的问答":"还没有可保存的精读结果");return;}
      await LR.save({src,markdown:c.body,heading:c.heading,sub:(doc?.abstractOnly?"题名与摘要":"PDF 全文")+" · "+(memory.deep?.model||LR.model("chat").profile.model)});
      say(src.standalone?"已生成关联此 PDF 的独立笔记":"已保存到原文献的子笔记");
    }),"primary","note");
    saveBtn.style.flex="1";
    U.button(foot,"导出 Markdown",safe(async()=>{
      const c=await content();
      if(!c){say("没有可导出的内容");return;}
      const path=await Notes.exportFile(win,Notes.fileSafe((Notes.context(Zotero.Items.get(src.id),doc,null).citekey||title)+" - "+({chat:"问答",deep:"AI 精读",map:"导图"})[tab])+".md","# "+c.heading+"\n\n"+c.body);
      if(path)say("已导出 "+path);
    }),"secondary","file");
    ui.append(foot);
    function setTab(next){
      tab=memory.tab=next;seg.select(next==="deep"?"map":next,true);
      for(const [k,v] of Object.entries(views))v.hidden=k!==next;
      // every view fills the panel; deep reading and the mind map scroll inside themselves
      sheet.style.overflow="hidden";
      for(const [k,v] of Object.entries(views)){v.hidden=k!==next;v.style.overflowY=k===next&&next!=="chat"?"auto":"hidden";}
      say("");
      if(next==="deep")renderDeep();
      else if(next==="map")renderMap();
      else{renderTokens();scrollEnd();}
    }
    sheet.prepend(status);
    refreshChat();
    U.autogrow(input,160);
    setTab(tab);
    (async()=>{
      try{
        doc=memory.doc=await Paper.load(src);
        if(dead)return;
        stats.textContent=doc.abstractOnly?"题名与摘要":doc.pages.filter(Boolean).length+" 页 · "+(doc.chars/10000).toFixed(1)+" 万字";
        renderTokens();
        if(tab==="deep")renderDeep();else if(tab==="map")renderMap();else renderChat();
      }catch(e){
        if(dead)return;
        if(!fileID){
          try{const file=await Zotero.Items.get(src.id).getBestAttachment();if(file?.isPDFAttachment())fileID=file.id;}catch{}
        }
        loadError=e.message;
        stats.textContent="无法提取文本";renderTokens();
        if(tab==="chat")renderChat();else if(tab==="deep")renderDeep();else if(tab==="map")renderMap();
      }
    })();
  }
  return {open,close,toggle,follow,isOpen,collapsed,mount,unmount,selection,clear,track};
})();
