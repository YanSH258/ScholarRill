// Reading notes (W2/W3): layout rendering, a small safe Markdown renderer, Zotero notes and file export.
const Notes=(()=>{
  const esc=s=>String(s??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  const safeUrl=u=>/^(https?:\/\/|zotero:\/\/)/i.test(u)?u:"";
  function inline(s){
    return esc(s).replace(/`([^`\n]+)`/g,"<code>$1</code>")
      .replace(/\*\*([^*\n]+)\*\*/g,"<strong>$1</strong>")
      .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g,"$1<em>$2</em>")
      .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g,(m,t,u)=>{const url=safeUrl(u);return url?"<a href=\""+esc(url)+"\""+(/^zotero:/.test(url)?"":" target=\"_blank\" rel=\"noopener\"")+">"+t+"</a>":t;});
  }
  // Markdown subset: headings, lists, quotes, paragraphs. Everything is escaped first.
  function toHtml(markdown,{heading="ScholarRill",sub=""}={}){
    const lines=String(markdown??"").split(/\r?\n/),out=[];
    let list="",quote=false;
    const close=()=>{if(list){out.push("</"+list+">");list="";}if(quote){out.push("</blockquote>");quote=false;}};
    for(const raw of lines){
      const line=raw.replace(/\s+$/,"");
      let m;
      if(!line.trim()){close();continue;}
      if((m=line.match(/^(#{1,4})\s+(.*)$/))){close();const l=Math.min(6,m[1].length+1);out.push("<h"+l+">"+inline(m[2])+"</h"+l+">");continue;}
      if((m=line.match(/^>\s?(.*)$/))){
        if(list){out.push("</"+list+">");list="";}
        if(!quote){out.push("<blockquote>");quote=true;}
        out.push("<p>"+inline(m[1])+"</p>");continue;
      }
      if((m=line.match(/^\s*(?:([-*])|(\d+)\.)\s+(.*)$/))){
        const kind=m[2]?"ol":"ul";
        if(list!==kind){if(list)out.push("</"+list+">");out.push("<"+kind+">");list=kind;}
        out.push("<li>"+inline(m[3])+"</li>");continue;
      }
      close();out.push("<p>"+inline(line)+"</p>");
    }
    close();
    return (heading?"<h2>"+esc(heading)+"</h2>":"")+(sub?"<p><em>"+esc(sub)+"</em></p>":"")+out.join("");
  }
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  // layout body → ordered sections [{title,variable}]
  function sections(layoutId){
    const all=Templates.layouts(),layout=all.find(l=>l.id===layoutId)||all[0];
    const out=[];let title="";
    for(const line of layout.body.split(/\r?\n/)){
      const h=line.match(/^#{1,4}\s+(.*)$/);
      if(h){title=h[1].trim();continue;}
      for(const m of line.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g))out.push({title,variable:m[1]});
    }
    return out;
  }
  const norm=t=>Object.values(Templates.dimensions()).find(x=>x===String(t||"").trim())||Templates.topics.find(x=>String(t||"").includes(x))||"主要结果";
  // Metadata and evidence values available to a layout. `links` adds zotero:// jump links.
  function context(parent,doc,data,extra={}){
    const get=k=>{try{return parent?.getField?.(k)||"";}catch{return "";}};
    const library=parent?.libraryID===Zotero.Libraries.userLibraryID?"library":"groups/"+parent?.libraryID;
    const m=extra.metrics;
    const values={
      title:get("title")||doc?.name||"",doi:get("DOI"),year:(get("date")||"").match(/\d{4}/)?.[0]||"",journal:get("publicationTitle")||get("publisher")||"",
      authors:(parent?.getCreators?.()||[]).slice(0,8).map(c=>[c.firstName,c.lastName,c.name].filter(Boolean).join(" ")).join(", "),
      citekey:get("citationKey")||get("extra").match(/^\s*Citation Key:\s*([^\s]+)/im)?.[1]||parent?.key||"",url:get("DOI")?"https://doi.org/"+get("DOI"):"",
      zotero:parent?"zotero://select/"+library+"/items/"+parent.key:"",date:new Date().toLocaleDateString("zh-CN"),
      model:extra.model||"",language:"简体中文",
      cas_rank:m?.cas?(m.cas+"区"+(m.top?" Top":"")):"",jcr:m?.jcr?"Q"+m.jcr:"",jif:m?.impact!=null?String(m.impact):"",
      summary:data?.summary||""
    };
    const pageLink=p=>doc?.key&&typeof p==="number"?" [跳回 PDF p."+p+"](zotero://open-pdf/"+(doc.libraryID===Zotero.Libraries.userLibraryID?"library":"groups/"+doc.libraryID)+"/items/"+doc.key+"?page="+p+")":"";
    const list=items=>items.length?items.map(f=>"- "+f.claim+(typeof f.page==="number"?"（PDF p."+f.page+"）"+(extra.links?pageLink(f.page):""):"")+(f.quote?"\n  > "+f.quote:"")).join("\n"):"*未报告*";
    values.findings=list(data?.items||[]);
    for(const [v,t] of Object.entries(Templates.dimensions()))values[v]=list((data?.items||[]).filter(f=>norm(f.topic)===t));
    values.pdf_page=p=>typeof p==="number"?String(p):"";
    return values;
  }
  // Unreplaced variables stay visible so a preview shows what is missing.
  const renderBody=(body,ctx)=>String(body).replace(/\{\{\s*([a-z_]+)\s*\}\}/g,(m,v)=>own(ctx,v)&&typeof ctx[v]==="string"?ctx[v]:m);
  function render(layoutId,ctx){
    const all=Templates.layouts(),layout=all.find(l=>l.id===layoutId)||all[0];
    if(!layout)throw Error("没有可用的笔记版式");
    return renderBody(layout.body,ctx);
  }
  // A fixed example, so the template studio can preview before any deep reading exists.
  function sampleContext(){
    const ctx=context(null,{key:null,libraryID:null,name:""},Templates.sample,{model:"示例数据"});
    Object.assign(ctx,{title:"Mg 掺杂羟基磷灰石表面吸附的第一性原理研究",doi:"10.1016/j.actbio.2024.08.019",year:"2024",journal:"Acta Biomaterialia",
      authors:"Zhang Y., Li X.",citekey:"zhangMgDoped2025",cas_rank:"1区 Top",jcr:"Q1",jif:"9.4",zotero:"",url:"https://doi.org/10.1016/j.actbio.2024.08.019"});
    return ctx;
  }
  const fileSafe=s=>String(s||"paper").replace(/[\\/:*?"<>|\r\n]+/g," ").replace(/\s+/g," ").trim().slice(0,60)||"paper";
  function pickerForExport(){
    const Picker=typeof ChromeUtils!=="undefined"?ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs").FilePicker:Zotero.FilePicker;
    return new Picker();
  }
  async function exportFile(win,name,text,filter=["Markdown","*.md"]){
    const fp=pickerForExport();
    fp.init(win,"导出",fp.modeSave);
    fp.defaultString=name;
    fp.appendFilter(...filter);
    fp.appendFilter("所有文件","*.*");
    const rv=await fp.show();
    if(rv!==fp.returnOK&&rv!==fp.returnReplace)return "";
    await Zotero.File.putContentsAsync(fp.file,text);
    return fp.file;
  }
  // Conversation as Markdown: every turn with the evidence it cited.
  function transcript(title,turns){
    return "# 对话问答 · "+title+"\n\n"+turns.map(t=>"## 问："+t.q+"\n\n"+t.a.replace(/\[\[(\d+)\]\]/g,(m,n)=>{const f=t.evidence?.[n-1];return f&&typeof f.page==="number"?"（PDF p."+f.page+"）":"[未定位]";})+
      (()=>{const cited=(t.evidence||[]).filter(f=>typeof f?.page==="number");return cited.length?"\n\n> 原文证据\n"+cited.map(f=>"> PDF p."+f.page+" 「"+f.quote+"」").join("\n"):"";})()).join("\n\n---\n\n");
  }
  function outline(title,data){
    const groups=new Map();
    for(const f of data.items){const t=norm(f.topic);if(!groups.has(t))groups.set(t,[]);groups.get(t).push(f);}
    return "# 思维导图 · "+title+"\n\n- "+title+"\n"+[...groups].map(([t,items])=>"  - "+t+"\n"+items.map(f=>"    - "+f.claim+(typeof f.page==="number"?"（PDF p."+f.page+"）":"")).join("\n")).join("\n");
  }
  async function batch(win,selection){
    const notes=new Map();
    for(const it of selection){
      if(it.deleted)continue;
      if(it.isNote?.())notes.set(it.id,it);
      if(it.isRegularItem?.())for(const id of it.getNotes())notes.set(id,Zotero.Items.get(id));
    }
    if(!notes.size)throw Error("请在文库选择带有子笔记的文献或笔记。");
    const picker=pickerForExport();
    picker.init(win,"选择 Markdown 导出目录",picker.modeGetFolder);
    if(await picker.show()!==picker.returnOK)return "已取消";
    const io=win.IOUtils,paths=win.PathUtils;
    const root=paths.join(picker.file,"ScholarRill-"+Date.now());
    await io.makeDirectory(root,{ignoreExisting:false});
    let count=0,missing=0,failed=0;
    for(const note of notes.values()){
      try{
        const parent=note.parentID?Zotero.Items.get(note.parentID):note;
        const ctx=context(parent,null,null);
        const t=win.document.createElementNS("http://www.w3.org/1999/xhtml","template");
        t.innerHTML=note.getNote();
        for(const img of t.content.querySelectorAll("img")){
          try{
            const k=img.getAttribute("data-attachment-key");
            const file=k&&Zotero.Items.getByLibraryAndKey(note.libraryID,k);
            if(!file||file.parentID!==note.id||!file.isAttachment()||!/^image\/(png|jpeg|gif|webp)$/i.test(file.attachmentContentType))throw Error();
            const name=note.key+"-"+file.key+"."+file.attachmentContentType.split("/")[1];
            await io.makeDirectory(paths.join(root,"assets"),{ignoreExisting:true});
            await io.copy(await file.getFilePathAsync(),paths.join(root,"assets",name));
            img.replaceWith("![](assets/"+name+")");
          }catch{missing++;img.replaceWith("[图片未导出]");}
        }
        function md(n){
          if(n.nodeType===3)return n.nodeValue;
          const tag=n.localName;
          if(["style","script","iframe","object"].includes(tag))return "";
          const v=Array.from(n.childNodes,md).join("");
          if(/^h[1-6]$/.test(tag))return "#".repeat(Number(tag[1]))+" "+v+"\n\n";
          if(tag==="br")return "\n";
          if(tag==="li")return "- "+v.trim()+"\n";
          if(tag==="strong"||tag==="b")return "**"+v+"**";
          if(tag==="em"||tag==="i")return "*"+v+"*";
          if(tag==="a"&&/^(https?|zotero):\/\//.test(n.getAttribute("href")))return "["+v+"]("+n.getAttribute("href")+")";
          if(tag==="td"||tag==="th")return v.trim()+" | ";
          return v+(["div","p","tr","ul","ol","blockquote"].includes(tag)?"\n\n":"");
        }
        const text="# "+(ctx.title||note.getNoteTitle())+"\n\n引用键 · "+ctx.citekey+"\n\n"+ctx.zotero+"\n\n"+md(t.content).trim()+"\n";
        await io.writeUTF8(paths.join(root,fileSafe(ctx.citekey)+"-"+note.key+".md"),text,{mode:"create"});
        count++;
      }catch{failed++;}
    }
    return "导出 "+count+" 篇笔记 · 失败 "+failed+" · 缺图 "+missing+" · "+root;
  }
  return {pickerForExport,batch,esc,inline,toHtml,sections,context,render,renderBody,sampleContext,exportFile,fileSafe,transcript,outline,norm};
})();
