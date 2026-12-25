// Journal database CSV import: parse and preview first, then upsert in one transaction.
const Journal=(()=>{
  const fields=["journal_name","name_key","issn","eissn","cas_zone","jcr_quartile","impact_factor","cas_top","cas_category"];
  const aliases={
    journal_name:["journal_name","name","期刊名","期刊"],
    name_key:["name_key","键"],
    issn:["issn","issn号"],
    eissn:["eissn","电子issn"],
    cas_zone:["cas_zone","cas","中科院分区","分区"],
    jcr_quartile:["jcr_quartile","jcr","jcr分区"],
    impact_factor:["impact_factor","if","影响因子"],
    cas_top:["cas_top","top","中科院top"],
    cas_category:["cas_category","category","大类","学科"]
  };
  function parse(text){
    const rows=[];let row=[],value="",quoted=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(quoted){if(c==='"'){if(text[i+1]==='"'){value+='"';i++;}else quoted=false;}else value+=c;}
      else if(c==='"')quoted=true;
      else if(c===","){row.push(value);value="";}
      else if(c==="\n"){row.push(value);rows.push(row);row=[];value="";}
      else if(c!=="\r")value+=c;
    }
    if(value||row.length){row.push(value);rows.push(row);}
    return rows.filter(r=>r.some(c=>String(c).trim()));
  }
  const normName=s=>String(s||"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
  const normISSN=s=>{const x=String(s||"").toUpperCase().replace(/[\s-]/g,"");return /^\d{7}[\dX]$/.test(x)?x.slice(0,4)+"-"+x.slice(4):String(s||"").trim();};
  function zone(v){
    const s=String(v||"").trim();const map={"一":1,"二":2,"三":3,"四":4,"1":1,"2":2,"3":3,"4":4};
    return map[s]&&map[s]>=1&&map[s]<=4?map[s]:null;
  }
  function quartile(v){const s=String(v||"").trim().toUpperCase().replace(/^Q/,"");return /^[1-4]$/.test(s)?"Q"+s:"";}
  function preview(text){
    const table=parse(String(text).replace(/^\uFEFF/,""));
    if(table.length<2)throw Error("CSV 至少需要一行表头和一行数据。");
    const headers=table[0].map(h=>String(h).trim().toLowerCase());
    const index={};for(const [key,names] of Object.entries(aliases))index[key]=headers.findIndex(h=>names.includes(h));
    if(index.journal_name<0)throw Error("CSV 表头缺少期刊名（journal_name / name / 期刊名）。");
    const rows=[],errors=[];
    for(let i=1;i<table.length;i++){
      const raw=table[i],get=k=>index[k]>=0?String(raw[index[k]]??"").trim():"";
      const name=get("journal_name");if(!name)continue;
      const impact=get("impact_factor"),cas=zone(get("cas_zone"));
      if(impact&&(!Number.isFinite(Number(impact))||Number(impact)<0)){errors.push("第 "+(i+1)+" 行影响因子无效");continue;}
      rows.push({journal_name:name,name_key:get("name_key")?normName(get("name_key")):normName(name),issn:normISSN(get("issn")),eissn:normISSN(get("eissn")),
        cas_zone:cas,jcr_quartile:quartile(get("jcr_quartile")),impact_factor:impact?Number(impact):null,
        cas_top:/^(1|true|yes|top)$/i.test(get("cas_top"))?1:0,cas_category:get("cas_category")});
      if(rows.length>=5000){errors.push("一次最多导入 5000 行，其余已忽略");break;}
    }
    return {rows,errors:errors.slice(0,20)};
  }
  async function importRows(win,rows){
    if(!rows.length)throw Error("没有可导入的数据。");
    const base=Zotero.DataDirectory?.dir;if(!base)throw Error("无法定位 Zotero 数据目录。");
    const dir=[base,"LeafRead"].join(base.includes("\\")?"\\":"/"),file=[dir,"journals.sqlite"].join(base.includes("\\")?"\\":"/");
    try{Zotero.File.createDirectoryIfMissing?.(dir);}catch{}
    try{
      const io=win?.IOUtils||globalThis.IOUtils;
      if(io?.exists&&await io.exists(file))await io.copy(file,file+".bak");
      else{
        const src=Zotero.File.pathToFile?.(file),bak=Zotero.File.pathToFile?.(file+".bak");
        if(src?.exists?.()){if(bak?.exists?.())bak.remove(false);src.copyTo(src.parent,"journals.sqlite.bak");}
      }
    }catch{}
    const {Sqlite}=(win.ChromeUtils||ChromeUtils).importESModule("resource://gre/modules/Sqlite.sys.mjs");
    let db;
    try{
      db=await Sqlite.openConnection({path:file});
      await db.execute("CREATE TABLE IF NOT EXISTS journal_ranking(journal_name,name_key text primary key,issn,eissn,cas_zone,jcr_quartile,impact_factor,cas_top,cas_category)");
      await db.execute("CREATE INDEX IF NOT EXISTS ix_serial ON journal_ranking(issn,eissn)");
      await db.execute("BEGIN TRANSACTION");
      let added=0,updated=0;
      for(const r of rows){
        const old=await db.execute("SELECT name_key FROM journal_ranking WHERE name_key=?",[r.name_key]);
        if(old.length)updated++;else added++;
        await db.execute("INSERT OR REPLACE INTO journal_ranking("+fields.join(",")+") VALUES("+fields.map(()=>"?").join(",")+")",fields.map(k=>r[k]));
      }
      await db.execute("COMMIT");
      return {added,updated,total:rows.length};
    }catch(e){
      try{if(db)await db.execute("ROLLBACK");}catch{}
      throw Error("导入失败："+(e?.message||String(e)));
    }finally{if(db)await db.close().catch(()=>{});}
  }
  return {parse,preview,importRows,normName,normISSN};
})();
