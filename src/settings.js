// Preferences: model endpoints and routing, appearance, the template studio, import and export.
const Settings=(()=>{
  function render(win,mount){
    const U=LRUI.for(win),{h}=U;
    const {ui}=LRTheme.attach(mount);
    ui.style.minHeight="100%";
    const page=h("div",{style:{width:"min(900px,100%)",margin:"0 auto",display:"flex",flexDirection:"column",gap:"16px",padding:"2px 0 28px"}});
    const notice=U.message();
    const say=t=>{notice.textContent=t||"";notice.hidden=!t;};
    ui.append(page);
    page.append(h("h1",null,"偏好、模板与 MCP"),h("p",{class:"small muted"},"模型密钥只保存在本机。模板只做变量替换，导出内容不含密钥。"),notice);
    let stopLook=()=>{};
    page.append(appearance(),endpoints(),templates(),mcp(),journal());
    // ---- read-only MCP endpoint for external AI tools
    function mcp(){
      const card=h("div",{class:"grp",style:{padding:"16px",display:"flex",flexDirection:"column",gap:"10px"}});
      const state=h("span",{class:"pill amber"},"检查中…");
      const notice=U.message(),say=t=>{notice.textContent=t||"";notice.hidden=!t;};
      const tokenInput=U.input({type:"password",readOnly:true,value:"","aria-label":"MCP 访问令牌",style:{flex:"1",minWidth:"0"}});
      const flip=U.flip("显示",false,v=>{tokenInput.type=v?"text":"password";});
      const configArea=h("textarea",{class:"input mono",rows:7,readOnly:true,"aria-label":"MCP 配置 JSON",spellcheck:"false"});
      configArea.style.width="100%";
      const actions=h("div",{class:"row"});
      card.append(h("div",{class:"row between top"},h("div",{class:"grow"},h("div",{class:"h2"},"MCP · 外部 AI 工具"),h("div",{class:"small muted",style:{marginTop:"2px"}},"在 Zotero 的本地回环服务上提供只读文献检索、题录、PDF 文本、期刊指标与未读追踪候选。配置含本机访问令牌，请勿公开。")),state),
        h("div",{class:"row"},tokenInput,flip),configArea,actions,notice);
      async function paint(){
        try{
          const token=await MCP.ensureToken();
          tokenInput.value=token;configArea.value=JSON.stringify(MCP.config(),null,2);
          state.textContent="已启动 · 只读";state.className="pill accent";
        }catch(e){state.textContent="不可用";state.className="pill amber";say(e.message);}
      }
      U.button(actions,"诊断",()=>{const d=MCP.diagnose();say(d.endpoint+" · "+(d.installed?"端点已注册":"端点未注册")+" · "+(d.hasToken?"令牌就绪":"缺少令牌")+" · 只读");},"secondary sm","shield");
      U.button(actions,"重置令牌",async()=>{
        if(!win.confirm("重置后，已复制旧配置的客户端需要更新。继续？"))return;
        try{await MCP.ensureToken(true);await paint();say("令牌已重置。");}catch(e){say(e.message);}
      },"secondary sm","refresh");
      U.button(actions,"复制配置",async()=>{if(await U.copy(configArea.value))say("配置已拷贝，可粘贴到支持 Streamable HTTP 的 MCP 客户端。");else say("拷贝失败，请手动选择配置文本。");},"primary sm","copy");
      paint();
      return card;
    }
    // ---- journal database CSV import
    function journal(){
      const card=h("div",{class:"grp",style:{padding:"16px",display:"flex",flexDirection:"column",gap:"10px"}});
      const notice=U.message(),say=t=>{notice.textContent=t||"";notice.hidden=!t;};
      const summary=h("div",{class:"small muted"}),sample=h("div",{class:"stack small",style:{gap:"3px"}});
      const choose=U.button(null,"选择 CSV 并预览",async()=>{
        const fp=new Zotero.FilePicker();fp.init(win,"导入期刊指标 CSV",fp.modeOpen);fp.appendFilter("CSV","*.csv");
        if(await fp.show()!==fp.returnOK)return;
        try{
          const result=Journal.preview(await Zotero.File.getContentsAsync(fp.file));rows=result.rows;
          summary.textContent="识别 "+rows.length+" 行 · 将新增或更新同名期刊"+(result.errors.length?" · "+result.errors.length+" 行被跳过":"");
          sample.replaceChildren(...result.errors.map(e=>h("div",{class:"amber"},e)),...rows.slice(0,5).map(r=>h("div",{class:"tertiary ellipsis"},r.journal_name+" · "+[r.cas_zone?r.cas_zone+" 区":"",r.jcr_quartile,r.impact_factor??""].filter(Boolean).join(" · "))));
          write.disabled=!rows.length;say("预览完成，尚未写入。确认前会先备份当前 journals.sqlite。");
        }catch(e){say(e.message);}
      },"secondary sm","file");
      const write=U.button(null,"确认导入",async()=>{
        if(!rows.length)return;
        if(!win.confirm("导入 "+rows.length+" 行期刊指标？同名期刊会被更新，建议先备份 journals.sqlite。"))return;
        write.disabled=true;
        try{const r=await Journal.importRows(win,rows);say("导入完成 · 新增 "+r.added+" · 更新 "+r.updated+"。");}
        catch(e){say(e.message);}
        finally{write.disabled=!rows.length;}
      },"primary sm","database");write.disabled=true;
      let rows=[];
      card.append(h("div",{class:"row between top"},h("div",{class:"grow"},h("div",{class:"h2"},"期刊库 CSV 导入"),h("div",{class:"small muted",style:{marginTop:"2px"}},"表头需含 journal_name（或“期刊名”）；可选 issn、eissn、cas_zone、jcr_quartile、impact_factor、cas_top、cas_category。先预览，再事务化写入。")),h("div",{class:"row"},choose,write)),summary,sample,notice);
      return card;
    }
    return ()=>{stopLook();};
    function group(title,hint,control){
      return h("div",{class:"grp"},h("div",null,h("div",{class:"stack",style:{gap:"2px",flex:"1",minWidth:"0"}},h("span",{class:"semibold"},title),hint?h("span",{class:"small muted wrap"},hint):null),control));
    }
    function appearance(){
      const seg=U.seg([["auto","跟随 Zotero"],["light","浅色"],["dark","深色"]],LRTheme.mode(),v=>{LRTheme.setMode(v);LRTheme.apply();});
      // the workbench's own appearance button changes the same setting: keep the segments in step
      stopLook=LRTheme.watch(()=>seg.select(LRTheme.mode(),true));
      return group("外观","跟随 Zotero 的浅色或深色，也可以单独指定。只影响 ScholarRill 自己的界面。",seg);
    }
    // ---- models
    function endpoints(){
      const initial=profiles();
      const card=h("div",{class:"grp"});
      const state=h("span",{class:"row tight",style:{flex:"none"}});
      card.append(group("模型分流与端点","OpenAI 兼容的 Chat Completions。精读、问答、检索规划与评分用对话模型；划词翻译可用更快的轻量模型。",state));
      let writing=false;
      const inputs={};
      function service(name,label,hint,optional){
        const data=initial[name]||{};
        const base=U.input({value:data.base||"",placeholder:optional?"留空则沿用对话服务地址":"https://example.org/v1","aria-label":label+" API 根地址",autocomplete:"off",spellcheck:"false"});
        base.style.flex="1";
        const model=U.input({value:data.model||"",placeholder:optional?"模型 ID（留空则不启用）":"模型 ID","aria-label":label+" 模型 ID",style:{width:"190px"}});
        const key=U.input({type:"password",value:secrets[name]||"",placeholder:secrets[name]?"已设置，留空并保存将清除":"本地免鉴权服务可留空","aria-label":label+" API 密钥",autocomplete:"new-password"});
        key.style.flex="1";
        const remember=h("input",{type:"checkbox"});
        remember.checked=data.remember??!!Services.logins;
        const lan=h("input",{type:"checkbox"});
        lan.checked=!!data.allowLAN;
        const lanLabel=h("label",{class:"row tight",title:"内网地址以 HTTP 明文传输密钥与文献",style:{cursor:"pointer"}},lan,"允许此内网地址以 HTTP 明文传输");
        lanLabel.hidden=!LR.lan(base.value);
        const rememberLabel=h("label",{class:"row tight",style:{cursor:"pointer"}},remember,"使用 Zotero 凭据管理器记住密钥");
        const box=h("div",{style:{flexDirection:"column",alignItems:"stretch",display:"flex",gap:"10px"}},
          h("div",{class:"row between"},h("span",{class:"semibold"},label),h("span",{class:"small tertiary"},hint)),
          h("div",{class:"row"},base,model),
          h("div",{class:"row"},key,rememberLabel,lanLabel));
        card.append(box);
        base.addEventListener("input",()=>{key.value="";lan.checked=false;lanLabel.hidden=!LR.lan(base.value);});
        inputs[name]={base,model,key,lan,remember,optional};
      }
      service("chat","对话服务","精读、问答、检索规划与评分");
      const capacity=U.input({type:"number",min:"4096",max:"2000000",step:"1",value:String(initial.chat?.contextWindow||32768),"aria-label":"对话上下文窗口",style:{width:"110px"}});
      const stream=h("input",{type:"checkbox"});stream.checked=initial.chat?.stream!==false;
      card.append(h("div",{class:"row"},h("label",{class:"row tight"},"上下文窗口（tokens）",capacity),h("label",{class:"row tight"},stream,"问答流式输出")),
        h("p",{class:"small muted"},"按网关支持的窗口填写。对话默认附上整篇论文文字并保留多轮历史。超出预算时使用相关片段，回答下方会标明范围。"));
      service("light","划词轻量模型（可选）","选区翻译；留空模型 ID 则不启用",true);
      const t=initial.translator||{},kind=U.select("翻译引擎",[["llm","大语言模型 · 轻量或对话模型"],["niu","小牛翻译"],["libre","LibreTranslate · 自托管"]],t.kind||"llm");
      const target=U.select("翻译目标语言",[["zh","中文"],["en","英文"],["ja","日文"],["fr","法文"],["de","德文"]],t.target||"zh");
      const address=U.input({"aria-label":"翻译服务地址",value:t.base||"",style:{width:"100%"}});
      const tokenT=U.input({type:"password","aria-label":"翻译服务密钥",value:secrets.translator||"",placeholder:"独立密钥，本地免鉴权服务可留空",style:{flex:"1"}});
      const rememberT=h("input",{type:"checkbox"});rememberT.checked=t.remember??true;
      const auto=h("input",{type:"checkbox"});auto.checked=!!t.auto;
      const creds=h("div",{class:"row"},tokenT,h("label",{class:"row tight"},rememberT,"记住密钥"));
      const hintT=h("p",{class:"small muted"});
      const updateT=()=>{
        const llm=kind.value==="llm",niu=kind.value==="niu";
        address.hidden=target.hidden=creds.hidden=llm;
        address.readOnly=niu;
        address.value=niu?"https://api.niutrans.com/NiuTransServer/translation":t.kind==="libre"?t.base:"http://127.0.0.1:5000/translate";
        tokenT.value=kind.value===t.kind?secrets.translator||"":"";
        hintT.textContent=llm?"优先使用轻量模型，未配置时使用对话模型。可填本机 OpenAI 兼容服务。":niu?"需自行申请小牛 API 密钥，按服务额度计费。":"填写完整 /translate 地址。可使用本机自托管服务，需自行运行。";
      };
      kind.addEventListener("change",updateT);address.addEventListener("input",()=>tokenT.value="");updateT();
      card.append(h("div",{class:"stack"},h("div",{class:"semibold"},"划词翻译"),h("div",{class:"row"},kind,target),hintT,address,creds,
        h("label",{class:"row tight"},auto,"选中后自动发送给所选翻译服务（Alt 追加时不自动发送）")));
      const oaKey=U.input({type:"password",value:secrets.openalex||"",placeholder:"留空使用公共额度","aria-label":"OpenAlex API Key"});
      oaKey.style.flex="1";
      const oaRemember=h("input",{type:"checkbox"});
      oaRemember.checked=!!initial.openalex?.remember;
      const applyKey=h("button",{type:"button",class:"btn secondary"},"申请 ↗");
      applyKey.addEventListener("click",()=>Zotero.launchURL("https://openalex.org/settings/api-key"));
      card.append(h("div",{style:{flexDirection:"column",alignItems:"stretch",display:"flex",gap:"10px"}},
        h("div",{class:"row between"},h("span",{class:"semibold"},"OpenAlex · 文献检索"),h("span",{class:"small tertiary"},"仅向 OpenAlex 发送此密钥，不能替代对话模型密钥")),
        h("div",{class:"row"},oaKey,h("label",{class:"row tight",style:{cursor:"pointer"}},oaRemember,"记住密钥"),applyKey)));
      const actions=h("div",{class:"row",style:{justifyContent:"flex-end"}});
      card.append(actions);
      async function persist(){
        if(writing)throw Error("正在保存设置");
        const next={},keys={};
        for(const [name,f] of Object.entries(inputs)){
          const key=f.key.value.trim(),hasModel=!!f.model.value.trim();
          // an optional service with no model is off: do not even validate its blank address
          if(f.optional&&!hasModel){keys[name]="";continue;}
          if(!f.base.value.trim()&&!hasModel&&!key)continue;
          keys[name]=key;
          const inherit=f.optional&&!f.base.value.trim()?{...LR.profile(inputs.chat.base.value,inputs.chat.model.value,inputs.chat.lan.checked),model:f.model.value.trim()}:null;
          next[name]=inherit||LR.profile(f.base.value,f.model.value,f.lan.checked);
          next[name].remember=!!key&&f.remember.checked;
          if(key&&(f.base.value.includes(key)||f.model.value.includes(key)))throw Error("地址或模型中不能包含密钥");
        }
        if(next.chat){
          const n=Number(capacity.value);
          if(!Number.isInteger(n)||n<4096||n>2000000)throw Error("上下文窗口须为 4096 至 2000000 的整数");
          Object.assign(next.chat,{contextWindow:n,stream:stream.checked});
        }
        keys.translator=kind.value==="llm"?"":tokenT.value.trim();
        const base=kind.value==="llm"?"":LR.endpoint(address.value,false);
        if(keys.translator&&base.includes(keys.translator))throw Error("请勿把密钥写入地址");
        next.translator={kind:kind.value,base,target:target.value,auto:auto.checked,remember:!!keys.translator&&rememberT.checked};
        keys.openalex=oaKey.value.trim();
        if(keys.openalex)next.openalex={base:"https://api.openalex.org",remember:oaRemember.checked};
        const prior=profiles();
        writing=true;
        try{
          for(const name of Object.keys(keys))await Vault.update(name,prior[name],next[name],keys[name]);
          Services.prefs.setStringPref(PREF,JSON.stringify(next));
          secrets=keys;
        } finally {writing=false;}
        paint();
      }
      function paint(){
        const p=profiles();
        state.replaceChildren();
        state.append(U.pill(p.chat?.model?"对话 · "+p.chat.model:"对话服务未配置",p.chat?.model?"accent":"amber"));
        state.append(U.pill(p.translator?.kind==="niu"?"小牛翻译":p.translator?.kind==="libre"?"LibreTranslate":p.light?.model?"划词 · "+p.light.model:"划词翻译使用对话模型"));
      }
      U.button(actions,"保存设置",async()=>{
        try{await persist();say("设置已保存。勾选记住的密钥可在重启后使用。");}catch(e){say(e.message);}
      });
      const test=U.button(actions,"保存并测试对话",async()=>{
        test.disabled=true;
        try{
          await persist();
          const p=profiles().chat;
          if(!p)throw Error("请先填写对话服务");
          say("正在发送固定测试句…");
          await LR.chat(p,secrets.chat,[{role:"user",content:"Reply only OK."}],(new win.AbortController()).signal);
          say("对话服务已返回文本。");
        }catch(e){say(e.message);}
        finally{test.disabled=false;}
      },"primary");
      paint();
      return card;
    }
    // ---- template studio
    function templates(){
      const card=h("div",{class:"card",style:{padding:"18px",display:"flex",flexDirection:"column",gap:"14px"}});
      const seg=U.seg([["layouts","精读笔记版式"],["prompts","AI 提取提示词"],["translate","翻译指令"],["quick","快捷提问"],["glossary","术语表"]],"layouts",k=>show(k));
      card.append(h("div",{class:"row between top"},h("div",{class:"grow"},h("div",{class:"h2"},"提示词与精读笔记模板"),h("div",{class:"small muted",style:{marginTop:"2px"}},"任务提示词决定提取字段，笔记模板决定子笔记与 Markdown 导出版式。")),seg));
      const body=h("div");
      card.append(body);
      const foot=h("div",{class:"row",style:{justifyContent:"flex-end"}});
      U.button(foot,"导入模板",async()=>{
        const fp=new Zotero.FilePicker();
        fp.init(win,"导入模板",fp.modeOpen);
        fp.appendFilter("JSON","*.json");
        if(await fp.show()!==fp.returnOK)return;
        try{Templates.importBundle(await Zotero.File.getContentsAsync(fp.file));show(current);say("模板已导入。");}
        catch(e){say("导入失败："+e.message);}
      },"secondary sm","file");
      U.button(foot,"导出模板",async()=>{
        const path=await Notes.exportFile(win,"ScholarRill 模板.json",Templates.bundle(),["JSON","*.json"]);
        if(path)say("已导出 "+path);
      },"secondary sm","external");
      card.append(foot);
      let current="layouts";
      const chips=(t,names)=>{const row=h("div",{class:"row tight"});for(const v of names){const c=h("button",{type:"button",class:"chip",title:"插入 "+v},h("span",{class:"label mono"},"{{"+v+"}}"));c.addEventListener("click",()=>{const s=t.selectionStart??t.value.length,e=t.selectionEnd??s;t.setRangeText("{{"+v+"}}",s,e,"end");t.dispatchEvent(new win.Event("input"));t.focus();});row.append(c);}return row;};
      const meta=["title","citekey","doi","year","journal","authors","cas_rank","jcr","jif","zotero","model","date"];
      function previewBox(caption){
        const box=h("div",{class:"inset",style:{display:"flex",flexDirection:"column",gap:"8px"}},h("div",{class:"small tertiary"},caption));
        return {box,show:(html,caption2)=>{if(caption2)box.firstChild.textContent=caption2;box.replaceChildren(box.firstChild);if(html)box.append(h("div",{class:"small wrap",style:{maxHeight:"420px",overflow:"auto"}},html));}};
      }
      function layoutsPanel(){
        const wrap=h("div",{class:"stack"});
        let list=Templates.layouts(),key=list.some(l=>l.id===Templates.active())?Templates.active():list[0].id;
        const pick=U.select("笔记版式",list.map(l=>[l.id,l.name]),key);
        const name=U.input({"aria-label":"版式名称",placeholder:"版式名称",style:{flex:"1"}});
        const area=h("textarea",{class:"input mono",rows:13,spellcheck:"false","aria-label":"版式内容",placeholder:"## 标题\n{{methods}}"});
        area.style.width="100%";
        const pv=previewBox("实时导出预览 · zhangMgDoped2025.md");
        const cols=h("div",{class:"cols"},
          h("div",{class:"stack"},h("div",{class:"row"},pick,name),area,chips(area,[...meta,...Object.keys(Templates.topicVars),"findings"])),
          h("div",{class:"stack"},pv.box,h("div",{class:"small tertiary"},"自定义提取维度：在 ## 反应条件 下一行写 {{topic_conditions}}，每个维度使用唯一英文小写变量名，保存后重新精读。所有已保存版式共用最多 20 个自定义维度。标题下的 {{变量}} 会展开为对应类别的要点；没有要点的分组显示“未报告”。")));
        wrap.append(cols);
        const bar=h("div",{class:"row"});
        const dirty=()=>{const l=list.find(x=>x.id===pick.value);return l&&(l.name!==name.value.trim()||l.body!==area.value);};
        function load(){
          const l=list.find(x=>x.id===pick.value)||list[0];
          key=l.id;pick.value=key;name.value=l.name;area.value=l.body;
          preview();
        }
        function preview(){
          try{
            const preview=h("div",{class:"note-preview"});
            const html=Notes.toHtml(Notes.renderBody(area.value,Notes.sampleContext()),{heading:name.value||"未命名版式"});
            const node=new win.DOMParser().parseFromString(html,"text/html");
            for(const a of node.querySelectorAll("a"))a.removeAttribute("href");
            for(const child of [...node.body.childNodes])preview.append(win.document.importNode(child,true));
            pv.show(preview);
          }
          catch(e){pv.show("预览失败："+e.message);}
          save.disabled=!dirty();reset.disabled=!dirty();
        }
        const save=U.button(bar,"保存版式",()=>{list=list.map(l=>l.id===key?{id:l.id,name:name.value.trim()||"未命名版式",body:area.value}:l);Templates.setLayouts(list);list=Templates.layouts();fill();say("版式已保存。");},"primary sm");
        const reset=U.button(bar,"放弃修改",load,"secondary sm");
        U.button(bar,"设为默认",()=>{Templates.setActive(key);say("新精读默认使用「"+name.value+"」。");},"secondary sm");
        U.button(bar,"新建副本",()=>{
          const base=list.find(x=>x.id===key),id=(base.id+"-copy-"+Date.now().toString(36)).slice(0,32);
          list=[...list,{id,name:base.name+" 副本",body:base.body}];
          Templates.setLayouts(list);list=Templates.layouts();fill(id);say("已新建版式，编辑后点击保存。");
        },"secondary sm","plus");
        U.button(bar,"删除",()=>{
          if(list.length<2)return say("至少保留一个版式");
          if(!win.confirm("删除版式「"+name.value+"」？"))return;
          list=list.filter(l=>l.id!==key);Templates.setLayouts(list);list=Templates.layouts();fill();say("版式已删除。");
        },"ghost sm","trash");
        function fill(select){
          select=select||pick.value;
          pick.replaceChildren();
          for(const l of list)pick.append(h("option",{value:l.id},l.name));
          pick.value=list.some(l=>l.id===select)?select:list[0].id;
          load();
        }
        pick.addEventListener("change",load);
        name.addEventListener("input",preview);
        area.addEventListener("input",preview);
        area.addEventListener("keydown",e=>{if(e.key==="Tab"){e.preventDefault();const s=area.selectionStart;area.setRangeText("  ",s,area.selectionEnd,"end");}});
        wrap.append(bar);
        fill();
        return wrap;
      }
      function promptsPanel(initial){
        const wrap=h("div",{class:"stack"});
        const defs=Templates.prompts;
        const pick=U.select("提示词",defs.map(p=>[p.key,p.label]),initial||defs[0].key);
        const hint=h("span",{class:"small muted grow"});
        const area=h("textarea",{class:"input mono",rows:10,spellcheck:"false","aria-label":"提示词内容"});
        area.style.width="100%";
        const pv=previewBox("实时预览 · 填入示例值后的提示词");
        let key=pick.value;
        const known=()=>defs.find(p=>p.key===key).vars;
        function preview(){
          const unknown=Templates.names(area.value).filter(v=>!known().includes(v));
          const caption="实时预览 · 填入示例值后的提示词";
          pv.show(unknown.length?h("span",{class:"amber wrap"},"无法保存：未知变量 "+unknown.join("、")+"。这个提示词可用的变量只有 "+(known().join("、")||"无")+"。"):
            area.value.replace(/\{\{language\}\}/g,Templates.language()).replace(/\{\{fields\}\}/g,Templates.fieldList()).replace(/\{\{glossary\}\}/g,Templates.glossaryLines(Templates.glossary())||"").replace(/\{\{vocab\}\}/g,"〔词表〕"),caption);
          save.disabled=!!unknown.length||Templates.get(key)===area.value;
        }
        function load(){
          key=pick.value;hint.textContent=defs.find(p=>p.key===key).hint;area.value=Templates.get(key);preview();
        }
        const save=U.button(null,"保存",()=>{Templates.set(key,area.value);preview();say("提示词已保存。提取类提示词需保持 JSON 输出格式。");},"primary sm");
        const defaults=U.button(null,"恢复默认",()=>{Templates.set(key,"");load();say("已恢复默认提示词。");},"secondary sm");
        const lang=U.input({value:Templates.language(),"aria-label":"译文与回答语言",style:{width:"150px"}});
        lang.addEventListener("change",()=>{Templates.setLanguage(lang.value);preview();});
        wrap.append(h("div",{class:"row"},pick,hint),h("div",{class:"cols"},
          h("div",{class:"stack"},area,h("div",{class:"row"},save,defaults,h("span",{class:"small muted"},key==="translate"?"译文语言":""),key==="translate"?lang:null)),
          h("div",{class:"stack"},pv.box)));
        pick.addEventListener("change",load);
        area.addEventListener("input",preview);
        load();
        return wrap;
      }
      function quickPanel(){
        const wrap=h("div",{class:"stack"});
        const rows=h("div",{class:"stack sm"});
        let list=Templates.quick();
        const row=q=>{
          const name=U.input({value:q.name,placeholder:"名称","aria-label":"快捷提问名称",style:{width:"130px"}});
          const text=U.input({value:q.text,placeholder:"问题","aria-label":"快捷提问内容"});
          text.style.flex="1";
          const r=h("div",{class:"row"},name,text);
          U.iconButton(r,"trash","删除",()=>{r.remove();},"ghost");
          name.addEventListener("input",()=>{q.name=name.value;});
          text.addEventListener("input",()=>{q.text=text.value;});
          return r;
        };
        for(const q of list)rows.append(row(q));
        const bar=h("div",{class:"row"});
        U.button(bar,"添加",()=>rows.append(row({name:"",text:""})),"secondary sm","plus");
        const save=U.button(bar,"保存",()=>{
          const items=[...rows.children].map(r=>{const [n,t]=r.querySelectorAll("input");return {name:n.value,text:t.value};}).filter(q=>q.name.trim()&&q.text.trim());
          if(!items.length)return say("至少保留一条快捷提问");
          Templates.setQuick(items);list=Templates.quick();say("快捷提问已保存。");
        },"primary sm");
        U.button(bar,"恢复默认",()=>{Templates.setQuick(null);list=Templates.quick();rows.replaceChildren(...list.map(row));say("已恢复默认快捷提问。");},"secondary sm");
        wrap.append(h("p",{class:"small muted"},"在阅读侧栏的输入框点“/ 提示词”即可选用。名称不超过 24 字，问题会填入输入框，可修改后再发送。"),rows,bar);
        return wrap;
      }
      function glossaryPanel(){
        const wrap=h("div",{class:"stack"});
        const area=h("textarea",{class:"input mono",rows:10,spellcheck:"false","aria-label":"术语表",placeholder:"cutoff energy=截断能\nsupercell=超胞"});
        area.style.width="100%";
        area.value=Services.prefs.getStringPref("extensions.leafread.glossary","");
        const count=h("span",{class:"small tertiary"});
        const paint=()=>{count.textContent="已识别 "+Templates.glossary().length+" 条术语";}
        const save=U.button(null,"保存术语表",()=>{Templates.setGlossary(area.value);paint();say("术语表已保存，下一次划词翻译时生效。");},"primary sm");
        wrap.append(h("p",{class:"small muted"},"每行一条“原文=译文”，# 后为注释。划词翻译时作为必须遵守的对照发给模型，最多 300 条。"),area,h("div",{class:"row"},save,count));
        paint();
        return wrap;
      }
      function show(k){
        current=k;
        body.replaceChildren();
        body.append(k==="layouts"?layoutsPanel():k==="prompts"?promptsPanel("deep"):k==="translate"?promptsPanel("translate"):k==="quick"?quickPanel():glossaryPanel());
      }
      show("layouts");
      return card;
    }
  }
  return {render};
})();
