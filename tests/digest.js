const fs=require("fs"),assert=require("node:assert/strict");
const load=n=>fs.readFileSync(__dirname+"/../src/"+n+".js","utf8");

// Virtual atomic filesystem + prefs stand-in for testing backup-first migration, write failures, and caching
const prefsDisk=new Map();
const vfs=new Map();
let failWrite=false;

const ioMock={
  async exists(p){return vfs.has(p);},
  async readUTF8(p){
    if(!vfs.has(p))throw Error("ENOENT: "+p);
    return vfs.get(p);
  },
  async writeUTF8(p,content,opts={}){
    if(failWrite)throw Error("模拟磁盘空间不足 EIO");
    if(opts.tmpPath){
      vfs.set(opts.tmpPath,content);
      vfs.delete(opts.tmpPath);
    }
    vfs.set(p,content);
  }
};
const pathMock={join:(...parts)=>parts.join("/")};

const secrets={chat:"sk-never-leak"};
const Services={
  prefs:{
    getStringPref:(k,d)=>prefsDisk.has(k)?prefsDisk.get(k):d,
    setStringPref:(k,v)=>prefsDisk.set(k,String(v)),
    clearUserPref:k=>prefsDisk.delete(k)
  }
};

let feedList=[],feedItemsByFeed=new Map(),libraryItems=[],launchedURLs=[],oaPage2Fail=false;
const Zotero={
  DataDirectory:{dir:"/zotero-data"},
  Libraries:{userLibraryID:1},
  Feeds:{getAll:()=>feedList},
  FeedItems:{getAll:async id=>feedItemsByFeed.get(Number(id))||[]},
  Items:{
    get:id=>null,
    getAll:async()=>libraryItems
  },
  launchURL:u=>launchedURLs.push(u)
};
const win={AbortController,IOUtils:ioMock,PathUtils:pathMock,Zotero_Tabs:{select(){}}};

async function fetch(url,opts){
  const u=new URL(url);
  if(u.hostname==="api.openalex.org"){
    const filter=u.searchParams.get("filter")||"";
    const cursor=u.searchParams.get("cursor")||"*";
    if(filter.startsWith("doi:")){
      if(filter.includes("10.1016/j.apsusc.2026.12.777")){
        const full="This complete abstract recovered from OpenAlex explains hydrothermal synthesis and DFT interfacial bonding of magnesium doped hydroxyapatite coatings in detail.";
        const inv={};full.split(" ").forEach((w,i)=>{(inv[w] ||= []).push(i);});
        return Response.json({results:[{doi:"https://doi.org/10.1016/j.apsusc.2026.12.777",abstract_inverted_index:inv}]});
      }
      return Response.json({results:[]});
    }
    if(filter.includes("0024-9297")){
      if(cursor==="*"){
        return Response.json({
          results:[{
            id:"https://openalex.org/W701",
            doi:"https://doi.org/10.1021/acs.macromol.5c001",
            title:"First-principles study of Mg-doped hydroxyapatite polymer interface",
            publication_year:2026,
            publication_date:"2026-12-25",
            primary_location:{source:{display_name:"Macromolecules",issn:["0024-9297"]}},
            abstract_inverted_index:{DFT:[0],calculation:[1],of:[2],"Mg-doped":[3],hydroxyapatite:[4],surface:[5]}
          }],
          meta:{next_cursor:"page2"}
        });
      }
      if(oaPage2Fail)return new Response(null,{status:503});
      return Response.json({
        results:[{
          id:"https://openalex.org/W702",
          doi:"https://doi.org/10.1021/acs.macromol.5c002",
          title:"Pure polystyrene rheology without mineral fillers",
          publication_year:2026,
          publication_date:"2026-12-25",
          primary_location:{source:{display_name:"Macromolecules",issn:["0024-9297"]}},
          abstract_inverted_index:{Rheology:[0],of:[1],polystyrene:[2]}
        }],
        meta:{next_cursor:null}
      });
    }
    return Response.json({results:[]});
  }
  throw Error("Unexpected network fetch: "+url);
}

const bundle=eval(
  load("templates")+"\n"+
  load("core")+"\n"+
  load("discovery")+"\n"+
  load("quality")+"\n"+
  load("smart")+"\n"+
  load("watch")+"\n"+
  load("digest")+"\n"+
  "({Templates,LR,Discover,Quality,Smart,Watch,Digest})"
);
const {Watch,Digest}=bundle;

function makeFeedItem({id,key,guid,dateAdded,pubDate="2026-11-15",title,abstractNote="",DOI="",url="",publicationTitle="",isRead=false,creators=[]}){
  const item={
    id,key,guid,dateAdded,deleted:false,
    _isRead:isRead,
    get isRead(){return this._isRead;},
    set isRead(v){throw Error("禁止修改 Zotero 原订阅 FeedItem.isRead!");},
    isRegularItem:()=>true,
    getCreators:()=>creators,
    getField:k=>({title,abstractNote,DOI,url,publicationTitle,date:pubDate})[k]||""
  };
  return item;
}

(async()=>{
  // =========================================================================
  // 1. P0.3: Legacy chunked prefs -> atomic JSON backup-first migration & write-failure safety
  // =========================================================================
  const legacyRules=[{id:"r-legacy",kind:"topic",value:"hydroxyapatite",days:1,queries:["hydroxyapatite"],groups:[{terms:["hydroxyapatite"]}],exclude:[],enabled:true,last:1700000000000}];
  const chunk0=Array.from({length:3},(_,i)=>({id:"W10"+i,doi:"10.1000/leg"+i,title:"Legacy HAP paper "+i,tags:["hydroxyapatite"],status:"new"}));
  const chunk1=Array.from({length:2},(_,i)=>({id:"W20"+i,doi:"10.1000/legb"+i,title:"Legacy HAP paper B"+i,tags:["hydroxyapatite"],status:"read"}));
  Services.prefs.setStringPref("extensions.leafread.watch.v1",JSON.stringify({rules:legacyRules,slot:"a",chunks:2}));
  Services.prefs.setStringPref("extensions.leafread.watch.v1.a.0",JSON.stringify(chunk0));
  Services.prefs.setStringPref("extensions.leafread.watch.v1.a.1",JSON.stringify(chunk1));

  await Watch.init(win);
  assert.equal(Watch.storageError(),"");
  assert(vfs.has("/zotero-data/scholarrill-watch-v1.backup.json"),"必须先写入 v1 备份文件");
  assert(vfs.has("/zotero-data/scholarrill-watch-v2.json"),"必须写入 v2 主存储文件");
  const migrated=JSON.parse(vfs.get("/zotero-data/scholarrill-watch-v2.json"));
  assert.equal(migrated.rules.length,1);
  assert.equal(migrated.items.length,5,"迁移后条数必须严格一致");

  // Simulate write failure: old file on disk MUST remain intact and storageError MUST surface
  const snapshotBeforeFail=vfs.get("/zotero-data/scholarrill-watch-v2.json");
  failWrite=true;
  const d1=Watch.read();
  d1.items.push({id:"W999",title:"Unsaved on disk",tags:["hydroxyapatite"],status:"new"});
  Watch.save(d1);
  await new Promise(r=>setTimeout(r,20));
  assert.match(Watch.storageError(),/写入失败.*保留旧文件/);
  assert.equal(vfs.get("/zotero-data/scholarrill-watch-v2.json"),snapshotBeforeFail,"写失败不得破坏磁盘原文件");
  failWrite=false;
  Watch.save(Watch.read());
  await new Promise(r=>setTimeout(r,20));
  assert.equal(Watch.storageError(),"","恢复可写后清除错误状态");
  console.log("PASS P0.3 backup-first chunked prefs migration, count verification, write-failure preservation");

  // =========================================================================
  // 2. P0.2: Feed + rule name identity, in-place editing, stable rule.id rename, weekly anchor
  // =========================================================================
  Watch.save({rules:[],items:[]});
  await new Promise(r=>setTimeout(r,10));
  const rFeedA={...Watch.make("feed","HAP 追踪",7),feed:"101",name:"Acta Biomaterialia",clock:"08:00",weekday:1,
    filter:"hydroxyapatite,HAP;Mg,magnesium,doped,doping",groups:Watch.parseFilter("hydroxyapatite,HAP;Mg,magnesium,doped,doping"),
    optional:["DFT","first-principles","VASP"],exclude:["clinical trial","traffic"]};
  const rFeedB={...Watch.make("feed","HAP 追踪",7),feed:"102",name:"Applied Surface Science",clock:"08:00",weekday:1,
    filter:"hydroxyapatite,HAP;doped,doping",groups:Watch.parseFilter("hydroxyapatite,HAP;doped,doping")};
  Watch.add(rFeedA);
  Watch.add(rFeedB); // Same rule name on different feed IDs MUST succeed!
  assert.throws(()=>Watch.add({...rFeedA,id:"dup"}),/已存在/,"同订阅源同规则名应阻止重复");

  // Verify weekly specific weekday & non-drifting manual sync anchor
  const wedAfternoon=new Date(2026,11,23,15,0,0).getTime(); // Wed Dec 23, 2026 15:00 local
  rFeedA.last=wedAfternoon;rFeedA.scheduledAt=wedAfternoon;
  const nextMon=Watch.next(rFeedA);
  const nextMonDate=new Date(nextMon);
  assert.equal(nextMonDate.getDay(),1,"weekday=1 应指向周一");
  assert.equal(nextMonDate.getHours(),8);
  // Manual force sync on Thu Dec 24 10:00 (not yet due) preserves scheduledAt -> next run STILL Mon Dec 28 08:00!
  const thuMorning=new Date(2026,11,24,10,0,0).getTime();
  rFeedA.last=thuMorning; // scheduledAt stays wedAfternoon
  assert.equal(Watch.next(rFeedA),nextMon,"手动同步不得导致周计划漂移");

  // Stable rule.id propagation across rule rename
  const stateForRename=Watch.read();
  Watch.put(stateForRename,{id:"W500",doi:"10.1016/j.actbio.2026.01",title:"Mg-doped HAP DFT",matches:["HAP","Mg"]},stateForRename.rules[0]);
  Watch.save(stateForRename);
  Watch.update(rFeedA.id,{value:"Mg-HAP 第一性原理",clock:"09:15"});
  const afterRename=Watch.read();
  const mappedRules=Watch.itemRules(afterRename.items[0],afterRename);
  assert.equal(mappedRules[0].id,rFeedA.id);
  assert.equal(mappedRules[0].label,"Mg-HAP 第一性原理","重命名规则后旧收件箱条目通过稳定 rule.id 自动显示新名称");
  console.log("PASS P0.2 feed+name rule identity, in-place Watch.update, stable rule.id rename, non-drifting weekly weekday schedule");

  // =========================================================================
  // 3. P1: Synthetic HAP Samples, Multi-Feed Deduplication, No-Abstract Anti-Hallucination,
  //        Today vs Week Windows, Multi-Day Power-Off Catch-Up, FeedItem.isRead Untouched
  // =========================================================================
  const simNow=new Date(2026,11,25,14,30,0).getTime(); // Fri Dec 25, 2026 14:30 local
  const todayUTC=new Date(simNow-2*3600000).toISOString().slice(0,19).replace("T"," "); // 2 hours ago today (UTC string as Zotero stores dateAdded)
  const threeDaysAgoUTC=new Date(simNow-3*86400000).toISOString().slice(0,19).replace("T"," "); // 3 days ago (in week, not today)

  feedList=[
    {id:101,name:"Acta Biomaterialia",url:"https://example.org/actbio.rss"},
    {id:102,name:"Applied Surface Science",url:"https://example.org/apsusc.rss"},
    {id:103,name:"Journal of Physical Chemistry C",url:"https://example.org/jpcc.rss"} // Newly added subscription!
  ];

  // Personal library already contains 1 HAP paper -> must be flagged inLibrary without altering library
  libraryItems=[{
    isRegularItem:()=>true,deleted:false,
    getField:k=>k==="DOI"?"10.1016/j.actbio.2024.08.019":k==="title"?"Existing Mg-doped hydroxyapatite paper":""
  }];

  const fi1=makeFeedItem({
    id:1001,key:"FI1001",guid:"tag:actbio,2026:1",dateAdded:todayUTC,
    title:"<b>First-principles</b> study of Mg<sup>2+</sup>-doped hydroxyapatite (001) surface hydration",
    abstractNote:"<p>Spin-polarized density functional theory (DFT) calculations in VASP reveal energetics of Mg substitution at Ca sites in HAP.</p>",
    DOI:"10.1016/j.actbio.2026.12.001",publicationTitle:"Acta Biomaterialia"
  });
  // Same paper (identical DOI) also arrives via Applied Surface Science topical feed -> must merge into 1 entry with BOTH sources!
  const fi1Dup=makeFeedItem({
    id:2001,key:"FI2001",guid:"https://doi.org/10.1016/j.actbio.2026.12.001?utm_source=rss",dateAdded:todayUTC,
    title:"First-principles study of Mg2+-doped hydroxyapatite (001) surface hydration",
    abstractNote:"",
    url:"https://www.sciencedirect.com/science/article/pii/S01?utm_campaign=rss",publicationTitle:"Acta Biomaterialia"
  });
  // Title-only HAP paper (NO abstract in RSS!) -> must match, mark noAbstract & needsVerify, cap AI score <= 7.0, never fabricate abstract
  const fiNoAbs=makeFeedItem({
    id:2002,key:"FI2002",guid:"https://apsusc.example.org/articles/hap-brief?utm_medium=feed#top",dateAdded:todayUTC,
    title:"Mg-doped hydroxyapatite coatings via hydrothermal deposition",
    abstractNote:"",DOI:"",url:"https://apsusc.example.org/articles/hap-brief?utm_source=zotero",publicationTitle:"Applied Surface Science"
  });
  // Duplicate of DOI-less fiNoAbs with tracking query params -> canonical URL dedup must merge them!
  const fiNoAbsUrlDup=makeFeedItem({
    id:3001,key:"FI3001",guid:"guid-different-3001",dateAdded:todayUTC,
    title:"Mg-doped hydroxyapatite coatings via hydrothermal deposition",
    abstractNote:"",DOI:"",url:"https://apsusc.example.org/articles/hap-brief?fbclid=12345&ref=rss",publicationTitle:"Applied Surface Science"
  });
  // Paper on ANOTHER material (TiO2, no HAP) -> MUST NOT be selected!
  const fiOtherMat=makeFeedItem({
    id:2003,key:"FI2003",guid:"tag:apsusc,2026:tio2",dateAdded:todayUTC,
    title:"First-principles DFT study of Mg-doped TiO2 anatase for photocatalytic water splitting",
    abstractNote:"We investigate magnesium doping in titanium dioxide anatase lattices using VASP.",
    DOI:"10.1016/j.apsusc.2026.12.099",publicationTitle:"Applied Surface Science"
  });
  // Completely unrelated / excluded paper -> MUST NOT be selected!
  const fiUnrelated=makeFeedItem({
    id:1002,key:"FI1002",guid:"tag:actbio,2026:unrel",dateAdded:todayUTC,
    title:"Deep learning for urban traffic flow prediction",
    abstractNote:"Graph neural networks for highway sensor traffic forecasting.",
    DOI:"10.1016/j.trc.2026.05",publicationTitle:"Transportation Research"
  });
  // Earlier paper from 3 days ago in newly added feed #103 (also already in personal library!)
  const fiEarlierInLib=makeFeedItem({
    id:3002,key:"FI3002",guid:"https://pubs.acs.org/doi/10.1016/j.actbio.2024.08.019?af=R",dateAdded:threeDaysAgoUTC,
    title:"Ab initio water adsorption on Mg-substituted hydroxyapatite",
    abstractNote:"DFT calculations on magnesium doped HAP surfaces.",
    DOI:"",url:"https://pubs.acs.org/doi/10.1016/j.actbio.2024.08.019?utm_source=feed",publicationTitle:"Journal of Physical Chemistry C"
  });

  feedItemsByFeed.set(101,[fi1,fiUnrelated]);
  feedItemsByFeed.set(102,[fi1Dup,fiNoAbs,fiOtherMat]);
  feedItemsByFeed.set(103,[fiNoAbsUrlDup,fiEarlierInLib]);

  // Configure wildcard rule (`feed: "*"`) so newly added feed #103 automatically participates
  const wildRule={
    ...Watch.make("feed","Mg掺杂HAP第一性原理",7),
    feed:"*",name:"全部订阅",onlyUnread:false,clock:"08:00",
    filter:"hydroxyapatite,HAP;Mg,magnesium,doped,doping,substituted,substitution",
    groups:Watch.parseFilter("hydroxyapatite,HAP;Mg,magnesium,doped,doping,substituted,substitution"),
    optional:["first-principles","DFT","density functional theory","VASP","ab initio"],
    exclude:["clinical trial","traffic"]
  };
  Watch.save({rules:[wildRule],items:[]});

  // 3a. Daily Digest (`today`): should include fi1 (merged from 101+102) & fiNoAbs (merged from 102+103), exclude TiO2 & traffic, and exclude 3-days-ago item
  const todayRep=await Digest.scan(win,{period:"today",now:simNow});
  assert.equal(todayRep.funnel.rawArrived,6,"今日原始到达 6 条");
  assert.equal(todayRep.funnel.duplicates,2,"相同 DOI 与相同规范 URL 各合并 1 条重复");
  assert.equal(todayRep.funnel.arrived,4,"今日去重后到达 4 篇");
  assert.equal(todayRep.funnel.filteredOut,2,"TiO2 其他材料与完全无关文章共筛掉 2 篇");
  assert.equal(todayRep.funnel.selected,2,"今日入选 2 篇 HAP 相关文章");
  assert.equal(todayRep.funnel.noAbstract,1,"入选中 1 篇无摘要标为待核查");

  const hit1=todayRep.items.find(x=>x.doi==="10.1016/j.actbio.2026.12.001");
  assert(hit1,"Mg 掺杂 HAP 第一性原理文章必须命中");
  assert(!hit1.title.includes("<b>"),"HTML 标签必须清理干净");
  assert.deepEqual(hit1.feedNames.sort(),["Acta Biomaterialia","Applied Surface Science"],"跨订阅源相同 DOI 必须保留两个来源");
  assert.notEqual(hit1.pubDate,hit1.arrivedDay,"必须区分论文发表日期与订阅到达日期");

  const hitNoAbs=todayRep.items.find(x=>!x.doi);
  assert(hitNoAbs&&hitNoAbs.noAbstract&&hitNoAbs.needsVerify,"无摘要条目必须标记 noAbstract 与 needsVerify");
  assert.equal(hitNoAbs.abstract,"","本地筛选绝不编造摘要");
  assert(hitNoAbs.localScore<=7.0,"无摘要条目本地粗筛分封顶");
  assert(!todayRep.items.some(x=>/TiO2|traffic/i.test(x.title)),"其他材料与无关文章绝不入选");

  // 3b. Weekly Briefing (`week`): catches up the 3-days-ago paper from newly added feed #103 and detects `inLibrary`!
  const weekRep=await Digest.scan(win,{period:"week",now:simNow});
  assert.equal(weekRep.funnel.selected,3,"本周精选含 3 天前到达的新增订阅源条目共 3 篇");
  assert.equal(weekRep.funnel.inLibrary,1,"准确识别个人文库已有条目");
  const hitInLib=weekRep.items.find(x=>x.doi==="10.1016/j.actbio.2024.08.019");
  assert(hitInLib&&hitInLib.inLibrary,"从 RSS 链接自动提取 DOI 并匹配个人文库");

  // 3c. Simulated multi-day power-off catch-up via Watch.refresh + repeated runs idempotency
  wildRule.last=simNow-5*86400000; // Zotero was closed for 5 days
  Watch.save({rules:[wildRule],items:[]});
  await Watch.refresh(win,true);
  assert.equal(Watch.read().items.length,3,"关机 5 天后重启补查应完整找回 3 篇且跨源去重");
  await Watch.refresh(win,true);
  assert.equal(Watch.read().rules[0].added,0,"重复运行幂等，新增为 0");
  assert.equal(Watch.read().items.length,3);

  // =========================================================================
  // 4. P1: Optional AI Secondary Ranking — Chinese Topic Expansion, 429 Backoff,
  //        Per-Batch Breakpoint Resume, 4-Tuple Cache, Anti-Hallucination Cap
  // =========================================================================
  const expanded=await Digest.expandTopic("Mg掺杂羟基磷灰石表面水合的第一性原理研究",win,null,async()=>JSON.stringify({
    groups:[{name:"研究对象",terms:["hydroxyapatite","HAP"]},{name:"掺杂修饰",terms:["Mg","magnesium","doped","doping"]}],
    optional:["first-principles","DFT","VASP","hydration"],
    exclude:["clinical trial"]
  }));
  assert.match(expanded.keywordsText,/hydroxyapatite, HAP; Mg/);
  assert.match(expanded.optionalText,/first-principles/);

  let aiCalls=0,transient429=true,failBatch2=true;
  const mockChat=async(turns)=>{
    aiCalls++;
    const userObj=JSON.parse(turns[1].content);
    // Simulate HTTP 429 on very first call -> exponential backoff must retry and succeed!
    if(transient429){
      transient429=false;
      throw Error("HTTP 429 · 请求受限或额度不足");
    }
    // Simulate outage on batch 2 (when evaluating the lower-localScore items) -> batch 1 must already be persisted!
    if(failBatch2&&aiCalls>=3){
      throw Error("HTTP 503 · 服务暂时不可用");
    }
    return JSON.stringify({
      items:userObj.papers.map(p=>({
        id:p.id,
        score:p.title.includes("First-principles")?9.6:9.3, // Intentionally send 9.3 even for no-abstract item to test code cap!
        zh:p.hasAbstract?"DFT揭示Mg取代HAP表面Ca位并增强水合吸附":"仅凭标题提示水热法制备Mg掺杂HAP涂层",
        why:p.hasAbstract?"研究对象、Mg掺杂与DFT方法完全吻合":"订阅源缺摘要，需核查具体表征与机理",
        method:p.hasAbstract?"第一性原理 (DFT/VASP)":"未指明",
        uncertain:!p.hasAbstract
      }))
    });
  };

  await Digest.clearCache();
  // Run with batchSize=2 on 3 items: Batch 1 (2 items, with 1 retry on 429) succeeds & saves checkpoint; Batch 2 (1 item) fails 503!
  const rank1=await Digest.rankAI(win,weekRep.items,{
    rules:weekRep.rules,spec:weekRep.spec,batchSize:2,cap:20,retryDelayMs:10,maxRetries:2,
    modelKey:"mock://v1|test-llm",modelLabel:"test-llm",chat:mockChat
  });
  assert.equal(rank1.rated,2,"第 1 批 2 篇在 429 退避重试后成功评分");
  assert.equal(rank1.failed,1,"第 2 批 1 篇中断");
  assert(weekRep.items.every(x=>Number.isFinite(x.localScore)),"模型中断后未评条目仍完整保留本地结果");

  // Resume (`断点续跑`): Batch 1 MUST come from 4-tuple disk cache (0 re-requests), ONLY Batch 2 (1 item) is sent!
  failBatch2=false;
  const callsBeforeResume=aiCalls;
  const rank2=await Digest.rankAI(win,weekRep.items,{
    rules:weekRep.rules,spec:weekRep.spec,batchSize:2,cap:20,retryDelayMs:10,
    modelKey:"mock://v1|test-llm",modelLabel:"test-llm",chat:mockChat
  });
  assert.equal(rank2.cachedHits,2,"断点续跑直接命中已完成批次缓存");
  assert.equal(rank2.rated,1,"仅补评剩余 1 篇");
  assert.equal(aiCalls-callsBeforeResume,1,"仅发起 1 次补评请求");

  // Verify anti-hallucination enforcement on title-only item even though mock LLM returned 9.3!
  const rankedNoAbs=weekRep.items.find(x=>x.noAbstract);
  assert(rankedNoAbs.aiScore<=7.0,"缺摘要条目即使模型返回 9.3 分也必须硬件封顶 <= 7.0");
  assert.equal(rankedNoAbs.needsVerify,true,"缺摘要条目评分后仍必须保留待核查标记");
  assert.equal(rankedNoAbs.abstract,"","评分后绝不伪造摘要");
  assert.match(rankedNoAbs.method,/待核查/);

  // Verify abstract-version cache invalidation: when abstract arrives later, 4-tuple cache key updates and allows full score
  rankedNoAbs.abstract="DFT and XPS characterization of hydrothermal Mg-doped hydroxyapatite.";
  rankedNoAbs.noAbstract=false;
  const rank3=await Digest.rankAI(win,[rankedNoAbs],{
    rules:weekRep.rules,spec:weekRep.spec,batchSize:2,cap:20,retryDelayMs:10,
    modelKey:"mock://v1|test-llm",modelLabel:"test-llm",chat:mockChat
  });
  assert.equal(rank3.cachedHits,0,"摘要版本变化后自动失效旧缓存并重评");
  assert.equal(rankedNoAbs.aiScore,9.3);
  assert.equal(rankedNoAbs.needsVerify,false);

  // Restore noAbstract state for Markdown briefing export test & verify SR-private states never touch FeedItem.isRead
  rankedNoAbs.abstract="";rankedNoAbs.noAbstract=true;rankedNoAbs.needsVerify=true;rankedNoAbs.aiScore=7.0;
  Digest.setState(hit1,"later");
  Digest.setState(hitInLib,"read");
  assert.equal(Digest.getState(hit1),"later");
  assert.equal(fi1.isRead,false);
  assert.equal(fiEarlierInLib.isRead,false,"SR 的已读/稍后读/忽略绝不修改原生 FeedItem.isRead");

  const md=Digest.toMarkdown(weekRep);
  assert.match(md,/ScholarRill 每周文献简报/);
  assert.match(md,/重点必读/);
  assert.match(md,/待核查（缺摘要或仅标题）/);
  assert.match(md,/Acta Biomaterialia \+ Applied Surface Science/);
  assert.match(md,/发表日期.*订阅到达/);
  assert(!md.includes(secrets.chat),"导出周报严禁泄露任何密钥");

  // =========================================================================
  // 5. P1: Missing-Journal OpenAlex Fallback + Page-2 Network Disconnect Resilience
  // =========================================================================
  const fallbackRule={
    ...wildRule,
    id:"r-fallback",
    fallbackISSN:"0024-9297" // Macromolecules is NOT in feedList -> triggers OpenAlex fallback!
  };
  oaPage2Fail=true;
  const fbFailRep=await Digest.scan(win,{period:"week",now:simNow,rules:[fallbackRule]});
  assert(fbFailRep.warnings.some(w=>w.includes("0024-9297")),"第二页断网应明确记录警告");
  assert(fbFailRep.items.some(x=>x.doi==="10.1021/acs.macromol.5c001")||fbFailRep.items.some(x=>x.doi==="10.1016/j.actbio.2026.12.001"),"第二页断网不影响原生订阅筛选结果");

  oaPage2Fail=false;
  const fbOkRep=await Digest.scan(win,{period:"week",now:simNow,rules:[fallbackRule]});
  assert.equal(fbOkRep.warnings.length,0);
  assert(fbOkRep.items.some(x=>x.doi==="10.1021/acs.macromol.5c001"),"缺失期刊 OpenAlex 补缺命中 HAP 文章");
  assert(!fbOkRep.items.some(x=>x.doi==="10.1021/acs.macromol.5c002"),"缺失期刊中的纯聚苯乙烯无关文章被准确筛掉");

  // Fallback openFeedItem when native FeedItem has been purged by Zotero
  const openRes=Watch.openFeedItem(win,hit1);
  assert.equal(openRes.opened,"url");
  assert(launchedURLs.includes("https://doi.org/10.1016/j.actbio.2026.12.001"));

  console.log("PASS P1 synthetic HAP screening, cross-feed DOI & canonical URL dedup, no-abstract anti-hallucination cap");
  console.log("PASS P1 today vs week arrival windows, 5-day power-off catch-up, newly added feed auto-participation");
  console.log("PASS P1 AI secondary ranking 4-tuple cache, HTTP 429 backoff, breakpoint resume, missing-ISSN fallback & Markdown briefing");

  // =========================================================================
  // 6. Stemming, Freshness/Journal Composite Score, and Digest.enrichAbstracts
  // =========================================================================
  assert.equal(bundle.Smart.stem("properties"),"property");
  assert.equal(bundle.Smart.stem("processes"),"process");
  assert.equal(bundle.Smart.stem("alloys"),"alloy");
  assert.equal(bundle.Smart.satisfies({title:"Surface properties of Mg-HAP interfaces",abstract:"Alloy processes studied."},[{terms:["property"]},{terms:["interface"]},{terms:["alloy"]},{terms:["process"]}]),true);

  const nowTs=new Date(2026,11,25,12,0,0).getTime();
  const fToday=Digest.freshnessScore({pubDate:"2026-12-25"},nowTs);
  const fOld=Digest.freshnessScore({pubDate:"2026-11-20"},nowTs);
  assert.equal(fToday,10);
  assert.equal(fOld,0);
  assert.equal(Digest.journalBonus({metrics:{cas:1}}),10);
  assert.equal(Digest.journalBonus({metrics:{cas:3}}),4);
  assert(Digest.journalBonus({metrics:{impact:10}})>6);
  const compSample={localScore:8.5,pubDate:"2026-12-25",metrics:{cas:1},noAbstract:false};
  assert.equal(Digest.computeComposite(compSample,nowTs),9.0);
  const compNoAbs={localScore:8.5,aiScore:7.0,pubDate:"2026-12-25",metrics:{cas:1},noAbstract:true};
  assert.equal(Digest.computeComposite(compNoAbs,nowTs),7.0);

  const truncItem={
    id:"feed-102-t1",doi:"10.1016/j.apsusc.2026.12.777",
    title:"Hydrothermal Mg-doped hydroxyapatite coating",
    abstract:"Hydrothermal synthesis of Mg-doped hydroxyapatite coatings with DFT analysis...",
    noAbstract:false,truncatedAbstract:true,aiScore:6.5,zh:"旧摘要评估",
    matchedRules:[{id:wildRule.id,label:wildRule.value,req:["hydroxyapatite","Mg"],opt:["DFT"]}],
    pubDate:"2026-12-24",arrivedDay:"2026-12-25",arrivedAt:nowTs
  };
  const enrichRes=await Digest.enrichAbstracts(win,[truncItem],{rules:[wildRule],now:nowTs});
  assert.equal(enrichRes.enriched,1);
  assert.equal(truncItem.truncatedAbstract,false);
  assert.equal(truncItem.abstractSource,"OpenAlex");
  assert.equal(truncItem.aiScore,undefined,"补全摘要后应清除旧 AI 分数以便按新摘要重评");
  assert(Number.isFinite(truncItem.finalScore));
  console.log("PASS stemming, freshness/journal composite score, and Digest.enrichAbstracts");
})().catch(e=>{console.error(e);process.exitCode=1;});
