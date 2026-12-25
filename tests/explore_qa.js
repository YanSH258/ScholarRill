let srGeneration=0;
async function srFixtureSearch(url){
 const u=new URL(url);
 if(u.hostname==="api.crossref.org")return {ok:true,json:async()=>({message:{items:[]}})};
 if(u.hostname!=="api.openalex.org")throw Error("unknown fixture");
 const second=u.searchParams.get("search")==="mineral second";
 const ids=second?[1,srGeneration?3:2]:[1];
 return {ok:true,json:async()=>({results:ids.map(n=>({id:"https://openalex.org/W"+n,doi:"10.1234/test"+n,
    publication_year:2024,title:"Mineral paper "+n,abstract_inverted_index:{Sample:[0],result:[1],[String(n)]:[2]}}))})};
}
async function srTestHost(){
 const dir=TESTDIR;
 if(Zotero.DataDirectory.dir.toLowerCase()!==(dir+"\\data").toLowerCase())return;
 await Zotero.uiReadyPromise;
 const wait=n=>new Promise(r=>setTimeout(r,n));
 for(let i=0;i<100&&!Zotero.getMainWindow();i++)await wait(100);
 const win=Zotero.getMainWindow();
 const fresh=!await win.IOUtils.exists(dir+"\\first.txt");
 const log=["Zotero "+Zotero.version+" "+(fresh?"first":"restart")];
 const ok=(v,msg)=>{if(!v)throw Error(msg);log.push("PASS "+msg);};
 let ui;
 try{
  await wait(1200);
  Services.prefs.setStringPref(PREF,JSON.stringify({chat:{model:"qa-model",base:"http://127.0.0.1:48123/v1"}}));
  Workbench.open(win,{view:"search"});await wait(450);
  ui=[...win.document.querySelectorAll("div")].map(x=>x.shadowRoot).find(r=>r?.querySelector('[aria-label="研究主题"]'));
  const field=name=>ui.querySelector('[aria-label="'+name+'"]');
  const click=(name,tag="button")=>{
    const el=[...ui.querySelectorAll(tag)].find(x=>x.textContent.trim()===name);
    if(!el||el.disabled)throw Error("button "+name);
    el.click();
  };
  const until=async fn=>{for(let i=0;i<100;i++){if(fn())return;await wait(80);}throw Error("timeout "+ui.querySelector("h1").parentNode.parentNode.nextElementSibling?.textContent);};
  const history=async()=>{click("检索历史与版本对比","summary");await until(()=>field("查看版本"));};
  const snap=()=>Explore.store(win).load();
  if(fresh){
    field("研究主题").value="模拟矿物测试";
    click("自适应补搜 · 最多 3 轮","label");
    click("开始检索");
    await until(()=>ui.querySelectorAll("article").length===2);
    const first=(await snap())[0];
    ok(first.rounds.length===2&&first.rounds[1].accepted===1&&first.queries.includes("mineral second"),"adaptive search second round adds one unique hit");
    field("全选可见结果").click();
    const confirm=win.confirm;
    try{win.confirm=()=>true;click("开始 / 继续统读");}finally{win.confirm=confirm;}
    await until(()=>ui.textContent.includes("统读完成"));
    click("[2]");
    ok([...ui.querySelectorAll("details[open]")].some(x=>x.querySelector("blockquote")),"clickable abstract evidence");
    const version=(await snap())[0];
    ok(version.review.cards.length===2&&Explore.markdown(version).includes("Synthetic shared finding"),"two verified abstract cards and Markdown");
    ok(ui.querySelectorAll("table tr").length>=3,"rendered multi-paper comparison matrix");
    srGeneration=1;click("开始检索");
    await until(()=>ui.textContent.includes("Mineral paper 3"));
    await history();click("对比版本");
    ok(ui.textContent.includes("新增 1 · 移出 1 · 共有 1"),"added removed shared");
  }else{
    await history();
    ok(field("查看版本").options.length===2,"two versions persisted across restart");
    field("查看版本").selectedIndex=1;click("恢复版本");
    ok(field("研究主题").value==="模拟矿物测试"&&ui.textContent.includes("Synthetic shared finding")&&ui.querySelectorAll("article").length===2,"restored question, results and synthesis");
    ok(ui.querySelectorAll("article input:checked").length===2&&field("检索式 1").value==="mineral first","restored selection and editable plan");
  }
  const active=win.Zotero_Tabs.selectedID;
  Workbench.close(win);
  await wait(200);
  ok(!win.Zotero_Tabs._tabs.some(t=>t.id===active),"workbench lifecycle removes its own tab");
  const tabs=win.Zotero_Tabs;
  const legacy=tabs.add({type:"leafread",title:"ScholarRill · 文献工作台",data:{},select:true});
  const U=LRUI.for(win),host=U.h("div");legacy.container.append(host);
  const root=host.attachShadow({mode:"open"}),old=U.h("div",{class:"lr-ui"});
  let sent=false;
  const btn=U.button(old,"旧检索",()=>{sent=true;});btn.setAttribute("data-view","search");root.append(old);
  Workbench.retireLegacy(win);btn.click();
  ok(!sent&&root.querySelector("[data-sr-retired]"),"legacy page cannot submit requests after hot upgrade");
  tabs.close(legacy.id);
  log.push("done");
 }catch(e){log.push("FAIL "+e+" "+e.stack?.slice(0,320)+" "+ui?.querySelector(".lr-ui")?.textContent.slice(-300));}
 await win.IOUtils.writeUTF8(dir+(fresh?"\\first.txt":"\\restart.txt"),log.join("\n"));
 win.close();
}