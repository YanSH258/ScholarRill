const Quality=(()=>{
  const key=s=>String(s||"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
  const serial=s=>{
    const x=String(s||"").toUpperCase().replace(/[- ]/g,"");
    return /^\d{7}[\dX]$/.test(x)?x.slice(0,4)+"-"+x.slice(4):"";
  };
  function metric(r,source,via){
    const cas=Number(r.cas_zone),jcr=/^Q[1-4]$/.test(r.jcr_quartile)?Number(r.jcr_quartile[1]):null;
    const impact=/^\d+(\.\d+)?$/.test(String(r.impact_factor))?Number(r.impact_factor):null;
    const zone=[1,2,3,4].includes(cas)?cas:null;
    const top=zone&&/^(1|true|yes|top)$/i.test(String(r.cas_top??"").trim());
    const category=String(r.cas_category??"").trim();
    return zone||jcr||impact!==null?{cas:zone,jcr,impact,...(top?{top:true}:{}),...(category?{category}:{}),source,via}:null;
  }
  function index(rows){
    const names=new Map(),ids=new Map();
    function put(m,k,v){if(k)m.set(k,m.has(k)&&m.get(k)!==v?null:v);}
    for(const r of rows){
      put(names,key(r.name_key),r);
      for(const v of [r.issn,r.eissn])put(ids,serial(v),r);
    }
    return p=>{
      const known=[...new Set((p.issns||[]).map(serial).filter(v=>v&&ids.has(v)).map(v=>ids.get(v)))];
      const r=known.length===1?known[0]:known.length?null:names.get(key(p.journal));
      if(!r)return null;
      if(!known.length&&p.issns?.some(serial)&&[r.issn,r.eissn].some(serial))return null;
      return metric(r,"ScholarRill 本地库",known.length?"ISSN":"刊名");
    };
  }
  async function suggest(text,win){
    const q=key(text),base=Zotero.DataDirectory?.dir;
    if(!base||q.length<2)return [];
    const {Sqlite}=win.ChromeUtils.importESModule("resource://gre/modules/Sqlite.sys.mjs");
    const db=await Sqlite.openConnection({path:[base,"LeafRead","journals.sqlite"].join(base.includes("\\")?"\\":"/"),readOnly:true,sharedMemoryCache:false});
    try{
      const rows=await db.execute("SELECT journal_name,issn,eissn FROM journal_ranking WHERE instr(name_key,?)>0 ORDER BY instr(name_key,?),length(name_key) LIMIT 12",[q,q]);
      return rows.map(r=>({name:r.getResultByName("journal_name"),issn:serial(r.getResultByName("issn"))||serial(r.getResultByName("eissn"))})).filter(r=>r.issn);
    }finally{await db.close();}
  }
  async function local(papers,win,signal){
    if(!papers.length)return;
    const base=Zotero.DataDirectory?.dir;
    if(!base){for(const p of papers)p.metricError=true;return;}
    const file=(...parts)=>[base,...parts].join(base.includes("\\")?"\\":"/");
    let db;
    try{
      const {Sqlite}=(win.ChromeUtils||ChromeUtils).importESModule("resource://gre/modules/Sqlite.sys.mjs");
      db=await Sqlite.openConnection({path:file("LeafRead","journals.sqlite"),readOnly:true,sharedMemoryCache:false});
      let fields=["name_key","issn","eissn","cas_zone","jcr_quartile","impact_factor","cas_top","cas_category"];
      const rows=new Map();
      const query=(col,params)=>db.execute("SELECT "+fields.join(",")+" FROM journal_ranking WHERE "+col+" IN ("+params.map(()=>"?").join(",")+")",params);
      for(const [col,values] of [["name_key",papers.map(p=>key(p.journal))],["issn",papers.flatMap(p=>p.issns||[]).map(serial)],["eissn",papers.flatMap(p=>p.issns||[]).map(serial)]]){
        const v=[...new Set(values.filter(Boolean))];
        for(let offset=0;offset<v.length;offset+=150){
          if(signal.aborted)throw Error("已取消");
          const params=v.slice(offset,offset+150);
          let result;
          try{result=await query(col,params);}
          catch(e){if(fields.length>6){fields=fields.slice(0,6);result=await query(col,params);}else throw e;}
          for(const row of result)rows.set(row.getResultByName("name_key"),Object.fromEntries(fields.map(k=>[k,row.getResultByName(k)])));
        }
      }
      const find=index(rows.values());
      for(const p of papers)p.metrics=find(p);
    }catch{for(const p of papers)p.metricError=true;}finally{if(db)await db.close().catch(()=>{});}
    if(signal.aborted)throw Error("已取消");
  }
  function accepts(p,f={}){
    const m=p.metrics;
    return (!f.abstract||!!p.abstract)&&(!f.cas||!!m?.cas&&m.cas<=f.cas)&&(!f.jcr||!!m?.jcr&&m.jcr<=f.jcr)
      &&(!f.impact||m?.impact!=null&&m.impact>=f.impact)&&(!f.citations||p.citations>=f.citations);
  }
  function weight(p){
    const m=p.metrics,age=p.year?Math.max(2,new Date().getFullYear()-p.year+1):10;
    const venue=(m?.cas?(5-m.cas)/4:0)+(m?.jcr?(5-m.jcr)/4:0)+(m?.impact?Math.min(1,Math.log1p(m.impact)/3):0);
    return (p.abstract?4:0)+Math.min(2,Math.log1p(p.citations/age)/2)+venue*.5;
  }
  function describe(m){
    if(!m)return "期刊指标未匹配";
    return [m.cas?"中科院 "+m.cas+" 区"+(m.top?" Top":""):"",m.category||"",m.jcr?"JCR Q"+m.jcr:"",m.impact!=null?"IF "+m.impact:"",m.source+" · "+m.via+"匹配 · 年份未核实"].filter(Boolean).join("　");
  }
  return {suggest,local,index,accepts,weight,describe};
})();
