const Intake=(()=>{
  function target(id) {
    const libraryID=Zotero.Libraries.userLibraryID;
    const collection=id?Zotero.Collections.get(Number(id)):null;
    if(!Zotero.Libraries.get(libraryID)?.editable || (id&&(!collection||collection.deleted||collection.libraryID!==libraryID))) throw Error("目标分类已改变或不可写");
    return {libraryID,collection};
  }
  async function preview(rows,id) {
    const {libraryID}=target(id);
    const all=await Zotero.Items.getAll(libraryID,true,false);
    const dois=new Map(),titles=new Map();
    const titleKey=s=>s.normalize("NFKC").toLowerCase().replace(/\s+/g," ").trim();
    for(const item of all.filter(x=>x.isRegularItem())){
      const key=Discover.doi(item.getField("DOI"));
      if(key)dois.set(key,dois.has(key)?null:item);
      const title=titleKey(item.getField("title")||"");
      if(!titles.has(title)) titles.set(title,new Set());
      titles.get(title).add(key);
    }
    return rows.map(p=>{
      const item=dois.get(p.doi),same=titles.get(titleKey(p.title));
      const blocked=!p.doi?"缺少 DOI":p.retracted?"已撤稿":item===null?"库内 DOI 冲突":
        (!item&&same?.has(""))?"同题条目缺 DOI":null;
      return {p,item,blocked};
    });
  }
  let busy=false;
  async function commit(plan,id,download=false) {
    if(busy)throw Error("已有导入任务");
    busy=true;
    try{
      const fresh=await preview(plan.map(r=>r.p),id);
      if(fresh.some((r,i)=>r.item?.id!==plan[i].item?.id||r.blocked!==plan[i].blocked))throw Error("文库发生变化，请重新预览");
      const {libraryID,collection}=target(id);
      let created=0,reused=0,skipped=0;
      const failed=[],pdfFailed=[];let attached=0;
      for(const {p,item,blocked} of fresh){
        if(blocked){skipped++;continue;}
        try{
          if(item){
            if(collection&&!item.inCollection(collection.id)){
              item.addToCollection(collection.id);
              await item.saveTx();
            }
            reused++;continue;
          }
          const kind=({"proceedings-article":"conferencePaper",book:"book","book-chapter":"bookSection",preprint:"preprint","posted-content":"preprint",standard:"standard",dataset:"dataset",report:"report",dissertation:"thesis","reference-entry":"encyclopediaArticle"})[p.type]||"journalArticle";
          const obj=new Zotero.Item(kind);
          obj.libraryID=libraryID;
          const fields={title:p.title,DOI:p.doi,url:"https://doi.org/"+p.doi,abstractNote:p.abstract,
            date:p.date||String(p.year||""),language:p.language,publicationTitle:p.journal};
          for(const [k,v] of Object.entries(fields))if(v&&Zotero.ItemFields.isValidForType(Zotero.ItemFields.getID(k),obj.itemTypeID)) obj.setField(k,v);
          if(!obj.getField("DOI")) throw Error("该类型不支持 DOI");
          obj.setCreators(p.authors.map(a=>Zotero.Utilities.cleanAuthor(a,"author",false)));
          if(collection)obj.setCollections([collection.id]);
          await obj.saveTx();created++;
          if(download&&p.oaURL){
            try{
              const url=new URL(p.oaURL);
              if(url.protocol!=="https:"||url.username||url.password||!url.hostname.includes(".")||/^[0-9.]+$|\.local$|\.localhost$/i.test(url.hostname))throw Error();
              const file=await Zotero.Attachments.addFileFromURLs(obj,[url.href]);
              if(!file)throw Error();
              attached++;
            }catch{pdfFailed.push(p.doi);}
          }
        }catch{failed.push(p.doi);}
      }
      return {created,reused,skipped,failed,...(download?{attached,pdfFailed}:{})};
    }finally{busy=false;}
  }
  return {preview,commit};
})();
