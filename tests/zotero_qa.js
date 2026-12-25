async function srFixtureSearch(url){
 const host=new URL(url).hostname;
 if(host==="api.semanticscholar.org")return {ok:false,status:429};
 if(host==="www.ebi.ac.uk")return {ok:true,json:async()=>({resultList:{result:[{source:"MED",id:"42",title:"Synthetic mineral",pubYear:"2025"}]}})};
 if(host==="export.arxiv.org")return {ok:true,text:async()=>'<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>https://arxiv.org/abs/2201.12345</id><title>Synthetic preprint</title></entry></feed>'};
 throw Error("unmocked catalog");
}
async function srTestHost(){
 const dir=TESTDIR, log=[];
 if(Zotero.DataDirectory.dir.toLowerCase()!==(dir+"\\data").toLowerCase())return;
 const report=async str=>{log.push(str);await Zotero.File.putContentsAsync(dir+"\\report.txt",log.join("\n"));};
 try{
  if(!Services.prefs.getIntPref("sr.qa.restart",0))await report("started "+Zotero.version);
  await Zotero.uiReadyPromise;
  const win=Zotero.getMainWindow(),d=win.document,wait=n=>new Promise(r=>win.setTimeout(r,n));
  await wait(1300);
  Services.prefs.setStringPref(PREF,JSON.stringify({chat:{model:"qa-model",base:"http://127.0.0.1:48123/v1"}}));
  const again=Services.prefs.getIntPref("sr.qa.restart",0);
  if(again){
   try{
    await Zotero.Reader.open(again);await wait(3500);
    const slot=[...d.querySelectorAll(".sr-native")].find(el=>el.closest("item-details")?.tabID===win.Zotero_Tabs.selectedID);
    if(d.getElementById("leafread-panel"))throw Error("unexpected auto-open");
    slot.shadowRoot.querySelector("button[title='打开文献对话']").click();await wait(800);
    const chat=d.getElementById("leafread-panel")?.shadowRoot;
    if(!chat?.querySelector(".bubble.bot .cite")||chat.querySelector("[aria-label='历史对话']").options.length!==2||!chat.host.offsetWidth)throw Error("history or visible panel missing");
    await Zotero.File.putContentsAsync(dir+"\\restore.txt","PASS process restart, floating chat and two conversations");
   }catch(e){await Zotero.File.putContentsAsync(dir+"\\restore.txt","FAIL "+e.message);}
   win.close();return;
  }
  const it=new Zotero.Item("journalArticle");it.setField("title","ScholarRill QA");it.setField("publicationTitle","Nanoscale");await it.saveTx();
  const pdf=await Zotero.Attachments.importFromFile({file:dir+"\\sample.pdf",parentItemID:it.id});
  await report("fixture "+pdf.id);
  await Zotero.Reader.open(pdf.id);await wait(2300);
  const tab=win.Zotero_Tabs.selectedID,reader=Zotero.Reader.getByTabID(tab);
  await report("tab "+tab+" panel "+Metrics.section()+" context "+!!d.getElementById(tab+"-context"));
  ReaderPanel.open(win,pdf,{tab:"map"});await wait(1800);
  const host=[...d.querySelectorAll(".sr-native")].find(el=>el.closest("item-details")?.tabID===tab);
  await report("native "+d.querySelectorAll(".sr-native").length+" active "+!!host);
  if(!host)return;
  const root=host.shadowRoot,panel=d.getElementById("leafread-panel")?.shadowRoot;
  await report("pane "+root.textContent.slice(-145));
  if(!panel)return;
  const press=(r,text)=>{const b=[...r.querySelectorAll("button")].find(b=>b.textContent.trim()===text&&!b.disabled);if(!b)throw Error("missing "+text);b.click();};
  const info=()=>panel.querySelector(".lr-ui").textContent.slice(-245);
  await report("map "+info());
  await report("size "+host.clientWidth+"x"+host.clientHeight);
  const check=async(label,fn)=>{try{await fn();await report("PASS "+label);}catch(e){await report("FAIL "+label+" "+String(e).slice(0,230));}};
  const ok=(v,err)=>{if(!v)throw Error(err||"assertion");};
  await check("map from PDF",async()=>{
   press(panel,"发送全文并生成导图");await wait(1200);
   const nodes=[...panel.querySelectorAll(".node")];
   await report("nodes "+nodes.map(n=>n.offsetWidth+"x"+n.offsetHeight).join(","));
   ok(nodes.length===5&&nodes.every(n=>n.offsetWidth&&n.offsetHeight),info());
   const leaf=()=>panel.querySelector(".node.leaf");
   ok(leaf().textContent.includes("PDF p.1"),leaf().textContent);
   panel.querySelector(".node.topic").click();ok(!leaf().offsetHeight);
   panel.querySelector(".node.topic").click();ok(leaf().offsetHeight);
   press(panel,"编辑要点");ok(panel.querySelectorAll("button[title='编辑']").length||info().includes("500"),info());
  });
  await check("SVG export using native picker init and test destination",async()=>{
   await report("legacy picker: "+typeof Zotero.FilePicker);
   press(panel,"思维导图");press(panel,"SVG");await wait(450);
   const msg=panel.querySelector(".stack [role=status]")?.textContent||info();
   ok(panel.textContent.includes("已导出"),msg);
   const xml=await win.IOUtils.readUTF8(dir+"\\map.svg");
   const tree=new win.DOMParser().parseFromString(xml,"image/svg+xml");
   ok(tree.documentElement.localName==="svg"&&xml.includes("500 K"),"invalid SVG");
  });
  await check("QA streaming and verified page",async()=>{
   press(panel,"对话问答");const input=panel.querySelector("textarea[aria-label='向这篇文献提问']");
   input.value="Temperature?";panel.querySelector("button[aria-label='发送']").click();for(let tick=0;tick<35&&panel.querySelector(".bubble.bot")?.textContent!=="500 K";tick++)await wait(50);
   ok(panel.querySelector(".bubble.bot")?.textContent==="500 K","no early delta "+panel.querySelector(".bubble.bot")?.textContent);await wait(1250);
   ok(panel.querySelector(".bubble.bot .cite")?.textContent.includes("p.1"),info());
   ok(panel.querySelector(".bubble.bot")?.textContent.includes("500 K"),info());
  });
  await check("same panel, pinned PDF and selection during map generation",async()=>{
   press(panel,"思维导图");press(panel,"编辑要点");
   press(panel,"重新精读");
   const actions=[];
   onSelection({reader,params:{annotation:{text:"prepared at 500 K",position:{pageIndex:0}}},append:b=>actions.push(b)});
   actions.find(b=>b.textContent==="加入对话").click();
   await wait(80);
   ok(panel.host.isConnected&&panel.querySelector("[aria-label='移除选区']"),"panel was replaced");
   press(panel,"已附论文 · 1 页");
   const input=panel.querySelector("textarea[aria-label='向这篇文献提问']");
   input.value="Explain this";panel.querySelector("button[aria-label='发送']").click();
   await wait(1600);
   ok(panel.querySelectorAll(".bubble.bot button.cite").length===2&&!panel.querySelector("[aria-label='移除选区']"),info());
   press(panel,"思维导图");ok(panel.querySelectorAll(".node").length===5&&panel.querySelector(".node.leaf").textContent.includes("第二次"),info());press(panel,"对话问答");
  });
  for(const mode of ["auto","pdf","image"])await check("no prompt, attachment "+mode,async()=>{
   press(panel,"对话问答");
   if(mode!=="auto"){
    panel.querySelector("[aria-label='附件选项']").click();
    press(panel,mode==="pdf"?"发送 PDF 原件":"指定图表页");
   }
   if(mode==="image"){
    const field=panel.querySelector("input[aria-label='图表页码']");
    field.value="1";field.dispatchEvent(new win.Event("input"));
   }
   const old=win.confirm;let prompts=0;
   try{
    win.confirm=()=>{prompts++;return false;};
    panel.querySelector("textarea[aria-label='向这篇文献提问']").value=mode==="auto"?"请分析这张图表":"Test "+mode;
    panel.querySelector("button[aria-label='发送']").click();
   }finally{win.confirm=old;}
   ok(prompts===0,"unexpected send confirmation");
   await wait(2100);
   const answer=[...panel.querySelectorAll(".bubble.bot")].at(-1);
   ok(answer.textContent.includes(mode==="pdf"?"PDF 原件":"图表页 p.1")&&answer.querySelector("[title='复制回答']")&&panel.querySelector("[title='复制问题']"),answer.textContent);
  });
  await check("Alt selection",async()=>{
   const select=text=>onSelection({reader,params:{annotation:{text,position:{pageIndex:0}}},append:()=>{}});
   select("The sample");win.dispatchEvent(new win.KeyboardEvent("keydown",{key:"Alt",altKey:true}));select("stable activity");win.dispatchEvent(new win.KeyboardEvent("keyup",{key:"Alt"}));
   const input=root.querySelector("textarea");
   ok(input.value==="The sample\nstable activity",input.value);ReaderPanel.selection(win,reader,"stable activity","translate");await wait(900);ok(input.value.startsWith("The sample"),"lost first fragment");
   ok(root.querySelector("[aria-live]").textContent.includes("稳定"),root.querySelector("[aria-live]").textContent);
  });
  await check("save translation note",async()=>{
   press(root,"存笔记");await wait(650);
   ok(it.getNotes().some(id=>Zotero.Items.get(id).getNote().includes("活性稳定")),"no translated note");
  });
  await check("native folding",async()=>{
   const detail=root.querySelector("details");detail.open=false;await wait(100);ok(!root.querySelector("textarea").offsetWidth,"closed "+root.querySelector("textarea").offsetWidth);
   detail.open=true;await wait(100);ok(root.querySelector("textarea").offsetWidth,"open");
   ok(!root.querySelector("#leafread-panel")&&panel.host.offsetWidth>Math.min(500,win.innerWidth*.6),"floating width");
   press(panel,"放大");await wait(100);ok(panel.host.offsetWidth>=win.innerWidth-18,"maximize");
   press(panel,"还原");await wait(100);
   ok(panel.querySelector(".papers .current"),"paper list");
  });
  await check("template preview",async()=>{
   const m=d.createElementNS("http://www.w3.org/1999/xhtml","div");d.documentElement.append(m);
   try{Settings.render(win,m);const r=m.shadowRoot;ok(r.querySelector(".note-preview h2")&&r.querySelector(".note-preview li"),r.querySelector(".note-preview")?.textContent||r.textContent.match(/预览失败.{1,120}/)?.[0]);}
   finally{m.remove();}
  });
  await check("custom provider settings and translation",async()=>{
   const m=d.createElementNS("http://www.w3.org/1999/xhtml","div");d.documentElement.append(m);
   try{
    Settings.render(win,m);const r=m.shadowRoot;
    const kind=r.querySelector('[aria-label="翻译引擎"]');
    kind.value="libre";kind.dispatchEvent(new win.Event("change"));
    r.querySelector('[aria-label="翻译服务地址"]').value="http://127.0.0.1:48124/translate";
    press(r,"保存设置");await wait(400);
    ok(profiles().translator?.kind==="libre","save");
    press(root,"翻译");await wait(500);
    ok(root.querySelector("[aria-live]").textContent.includes("Libre"),root.querySelector("[aria-live]").textContent);
   }finally{m.remove();}
  });
  await check("catalog fusion, Atom decoding, 429 isolation",async()=>{
   const res=await Discover.run({q:"synthetic mineral",sources:["PubMed","arXiv","Semantic Scholar"],controller:()=>new win.AbortController(),parser:()=>new win.DOMParser()},new win.AbortController().signal);
   ok(res.rows.length===2&&res.rows.some(p=>p.recordURL?.includes("arxiv.org/abs/"))&&res.warnings.some(t=>t.includes("429")),JSON.stringify(res.warnings));
  });
  await check("temporary quote highlight",async()=>{
   panel.querySelector(".bubble.bot .cite").click();await wait(850);
   const frame=reader._internalReader._primaryView._iframeWindow;
   ok(frame.document.querySelector(".sr-quote")?.firstChild,"missing quote "+panel.querySelector("[role=status]")?.textContent);
  });
  await check("local crop attaches a region and sends just that region",async()=>{
   press(panel,"截图");await wait(1200);
   const dlg=d.querySelector(".sr-crop"),im=dlg?.querySelector("img");ok(im,"no image "+panel.querySelector("[role=status]")?.textContent);
   const r=im.getBoundingClientRect();ok(r.width>0,"image width");
   for(const [name,x,y] of [["pointerdown",.22,.4],["pointerup",.56,.48]])im.dispatchEvent(new win.PointerEvent(name,{clientX:r.left+x*r.width,clientY:r.top+y*r.height}));
   press(dlg,"使用选区");ok(panel.textContent.includes("仅截图 p.1"),"missing region");
   panel.querySelector("textarea[aria-label='向这篇文献提问']").value="crop";
   panel.querySelector("[aria-label='发送']").click();await wait(1600);
   ok([...panel.querySelectorAll(".bubble.bot")].at(-1).textContent.includes("局部截图 p.1"),"no crop reply");
  });
  await check("new conversation and disk restore",async()=>{
   const original=panel.querySelector("[aria-label='历史对话']").value;
   press(panel,"＋ 新对话");ok(!panel.querySelector(".bubble.bot"),"not empty");
   const list=panel.querySelector("[aria-label='历史对话']");list.value=original;list.dispatchEvent(new win.Event("change"));
   ok(panel.querySelector(".bubble.bot"),"lost previous");
   await wait(400);
   const saved=JSON.parse(await win.IOUtils.readUTF8(win.PathUtils.join(Zotero.DataDirectory.dir,"scholarrill-chat-"+pdf.libraryID+"-"+pdf.key+".json")));
   ok(saved.active===original&&saved.chats.length===2&&!JSON.stringify(saved).includes("base64,"),"history");
   ReaderPanel.close(win);paperCache.clear();ReaderPanel.open(win,pdf);await wait(800);
   const restored=d.getElementById("leafread-panel").shadowRoot;
   ok(restored.querySelector(".bubble.bot .cite")&&restored.querySelector("[aria-label='历史对话']").options.length===2,"not restored");
  });
  await check("two real PDF tabs, parallel replies, return during stream, draft and completed answer",async()=>{
   const b=new Zotero.Item("journalArticle");b.setField("title","Other PDF");await b.saveTx();
   const pdfB=await Zotero.Attachments.importFromFile({file:dir+"\\sample.pdf",parentItemID:b.id});
   await Zotero.Reader.open(pdfB.id);await wait(1600);
   const tabB=win.Zotero_Tabs.selectedID;
   const view=t=>win.Zotero_Tabs.selectedID===t?d.getElementById("leafread-panel")?.shadowRoot:null;
   const send=(t,msg)=>{
     const v=view(t);ok(v,"missing reader "+msg);
     const input=v.querySelector("textarea[aria-label='向这篇文献提问']");
     input.value=msg;v.querySelector("button[aria-label='发送']").click();
     input.value="draft "+msg;input.dispatchEvent(new win.Event("input"));
   };
   ok(view(tabB),"SR not restored on first visit");
   const box=view(tabB).host.getBoundingClientRect();
   ok(box.width>0&&box.top<win.innerHeight&&box.bottom>0,"SR offscreen "+box.top);
   const jump=view(tabB).querySelector('[data-paper="'+pdf.id+'"]');ok(jump,"first paper missing");jump.click();await wait(900);
   ok(win.Zotero_Tabs.selectedID===tab,"paper list did not switch PDF");
   await wait(350);
   send(tab,"background A");await wait(160);
   win.Zotero_Tabs.select(tabB);await wait(600);
   send(tabB,"reply B");await wait(130);
   win.Zotero_Tabs.select(tab);await wait(600);
   ok(view(tab)?.querySelector("button[aria-label='停止']"),"return while streaming");
   await wait(1700);
   for(const [t,msg,other] of [[tab,"background A","reply B"],[tabB,"reply B","background A"]]){
     win.Zotero_Tabs.select(t);await wait(700);
     const v=view(t);
     ok(v?.textContent.includes(msg)&&!v.textContent.includes(other),"questions mixed or missing "+msg);
     ok(v.querySelector("textarea[aria-label='向这篇文献提问']").value==="draft "+msg,"draft "+msg);
     for(let i=0;i<40&&v.querySelector("[aria-label='停止']");i++)await wait(100);
     ok([...v.querySelectorAll(".bubble.bot")].at(-1)?.querySelector(".cite"),"missing completed answer "+msg+" "+[...v.querySelectorAll(".bubble.bot")].at(-1)?.textContent);
   }
  });
  await check("native Zotero feed, keyword screening, checkpoint, unread untouched",async()=>{
   const feed=new Zotero.Feed({name:"SR Test Journal",url:"http://127.0.0.1:48123/fixture-feed",refreshInterval:1440});
   await feed.saveTx();
   const feed2=new Zotero.Feed({name:"SR Acta Biomaterialia",url:"http://127.0.0.1:48123/fixture-feed-2",refreshInterval:1440});
   await feed2.saveTx();
   const makeFeed=async(targetFeed,name,guid,abs="Magnesium doping in hydroxyapatite via first-principles DFT",doiSuffix=guid)=>{
     const article=new Zotero.FeedItem();
     article.guid=guid;article.libraryID=targetFeed.id;
     article.fromJSON({itemType:"journalArticle",title:name,abstractNote:abs,DOI:"10.1234/"+doiSuffix,date:"2026-10-12"});
     await article.saveTx();return article;
   };
   const item=await makeFeed(feed,"First-principles study of Mg-doped hydroxyapatite surfaces","sr1");
   const itemDup=await makeFeed(feed2,"First-principles study of Mg-doped hydroxyapatite surfaces","sr1-dup","Magnesium doping in hydroxyapatite via first-principles DFT","sr1");
   const itemNoAbs=await makeFeed(feed2,"Mg-doped hydroxyapatite brief communication","sr-noabs","","sr-noabs");
   const itemOther=await makeFeed(feed,"First-principles study of Mg-doped TiO2 photocatalyst","sr2","Titanium dioxide anatase doping without apatite","sr2");
   ok(Watch.feeds().some(f=>f.id===String(feed.id))&&Watch.feeds().some(f=>f.id===String(feed2.id)),"native subscription list");
   const rule=Watch.make("feed","HAP",7);
   Object.assign(rule,{feed:"*",onlyUnread:true,groups:[{terms:["HAP","hydroxyapatite"]},{terms:["Mg","magnesium","doped","doping"]}],optional:["DFT","first-principles"],clock:"08:00"});
   Watch.add(rule);await Watch.refresh(win,true);
   const state=Watch.read();
   ok(state.items.length===2&&state.items.some(x=>x.doi==="10.1234/sr1"&&x.feedNames?.length===2)&&!state.items.some(x=>x.doi==="10.1234/sr2"),JSON.stringify(state).slice(0,450));
   ok(!item.isRead&&!itemDup.isRead&&!itemNoAbs.isRead&&!itemOther.isRead,"Watch modified FeedItem.isRead");
   await Watch.refresh(win,true);
   ok(Watch.read().rules[0].added===0&&!item.isRead,"duplicated");
   const rep=await Digest.scan(win,{period:"week"});
   ok(rep.funnel.selected===2&&rep.funnel.duplicates===1&&rep.funnel.filteredOut===1&&rep.funnel.noAbstract===1,JSON.stringify(rep.funnel));
   const aiRes=await Digest.rankAI(win,rep.items,{rules:rep.rules,spec:rep.spec,cap:10});
   const hitFull=rep.items.find(x=>x.doi==="10.1234/sr1"),hitStub=rep.items.find(x=>x.doi==="10.1234/sr-noabs");
   ok(aiRes.rated===2&&hitFull.aiScore>=8&&hitStub.aiScore<=7&&hitStub.needsVerify&&hitStub.abstract==="","digest AI ranking or anti-hallucination failed");
   Digest.setState(hitFull,"later");Digest.setState(hitStub,"read");
   ok(!item.isRead&&!itemDup.isRead&&!itemNoAbs.isRead,"Digest state modified FeedItem.isRead");
   const md=Digest.toMarkdown(rep);
   ok(md.includes("ScholarRill 每周文献简报")&&md.includes("SR Test Journal + SR Acta Biomaterialia"),"digest markdown");
   await Watch.flush();
   ok(await win.IOUtils.exists(win.PathUtils.join(Zotero.DataDirectory.dir,"scholarrill-watch-v2.json")),"watch v2 file missing");
   ok(await win.IOUtils.exists(win.PathUtils.join(Zotero.DataDirectory.dir,"scholarrill-digest-cache.json")),"digest cache file missing");
  });
  await check("manual float close persists across tab switch and crop Escape cancels cleanly",async()=>{
   win.Zotero_Tabs.select(tab);await wait(500);
   const hostA=[...d.querySelectorAll(".sr-native")].find(el=>el.closest("item-details")?.tabID===tab);
   d.getElementById("leafread-panel").shadowRoot.querySelector("[aria-label='收起']").click();await wait(150);
   const otherTab=win.Zotero_Tabs._tabs.find(t=>t.type==="reader"&&t.id!==tab)?.id;
   ok(otherTab,"second reader tab missing");
   win.Zotero_Tabs.select(otherTab);await wait(500);
   win.Zotero_Tabs.select(tab);await wait(550);
   ok(!d.getElementById("leafread-panel"),"closed chat reopened");
   press(hostA.shadowRoot,"打开文献对话");await wait(200);
   const pA=d.getElementById("leafread-panel").shadowRoot;
   press(pA,"截图");await wait(900);
   const dlg=d.querySelector(".sr-crop");ok(dlg,"crop dialog did not open");
   win.dispatchEvent(new win.KeyboardEvent("keydown",{key:"Escape"}));await wait(100);
   ok(!d.querySelector(".sr-crop"),"Escape did not close crop dialog");
  });
  Services.prefs.setIntPref("sr.qa.restart",pdf.id);
  await report("done");
  await wait(500);win.close();
 }catch(e){await report(String(e)+" "+e.stack?.slice(0,400));}
}
