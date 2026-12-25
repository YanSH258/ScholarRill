from pathlib import Path
from zipfile import ZipFile
from playwright.sync_api import sync_playwright
import json, os

here=Path(__file__).resolve().parent
version=json.loads((here.parent/'src/manifest.json').read_text(encoding='utf8'))['version']
with ZipFile(here.parent/f'dist/ScholarRill-{version}.xpi') as z:
    assert {'bootstrap.js','manifest.json','locale/zh-CN/leafread.ftl','locale/en-US/leafread.ftl'} <= set(z.namelist())
    code=z.read('bootstrap.js').decode()
assert 'daily_paper_digest' not in code.lower()
assert 'tailwind' not in code.lower()
chrome=os.getenv('LEAFREAD_CHROME') or r'C:\Program Files\Google\Chrome\Application\chrome.exe'
HTML=('<body style="margin:0"><div id="menu_ToolsPopup"></div><div id="toolbar" style="display:flex">'
      '<span>search</span><input id="zotero-tb-search"><input id="zotero-tb-sync"></div><div id="tabs"></div>'
      '<div id="browser" style="display:flex;height:600px"><div id="reader" style="flex:1;border:1px solid"></div></div></body>')
calls=[]
def content(payload):
    system=payload['messages'][0]['content']; body=payload['messages'][-1]['content']
    if len(payload["messages"])>=3 and "question" in json.loads(body):
        return json.dumps({"answer":"结论一 [[1]]，越界 [[40]]，普通 [12] 保持。","quotes":[{"page":2,"quote":"density was 3.12 g/cm3"}]},ensure_ascii=False)
    if '"pages"' in body:
        data=json.loads(body); rows=[]
        if data.get('question'):
            # question answering: only the page that actually answers the question
            rows=[dict(topic='主要结果',claim='密度为 3.12 g/cm3',page=p['page'],quote='density was 3.12 g/cm3')
                  for p in data['pages'] if 'density was 3.12 g/cm3' in p['text']]
            if not rows:
                rows=[dict(topic='方法',claim='采用示例方法',page=data['pages'][0]['page'],quote=data['pages'][0]['text'][:6])]
        else:
            # deep reading: one point per page, with a quote that is really on that page
            for p in data['pages']:
                if 'density was 3.12 g/cm3' in p['text']:
                    rows.append(dict(topic='主要结果',claim='密度为 3.12 g/cm3',page=p['page'],quote='density was 3.12 g/cm3'))
                else:
                    rows.append(dict(topic='方法',claim='采用示例方法',page=p['page'],quote=p['text'][:6]))
        return json.dumps({'findings':rows},ensure_ascii=False)
    if '{"answer"' in system:
        return json.dumps({'answer':'结论一 [[1]]，越界 [[40]]，普通 [12] 保持。'},ensure_ascii=False)
    return '模拟译文 <script>x()</script> Mg²⁺ 520 eV'

def mock(route):
    req=route.request; url=req.url
    if url=='https://test.invalid/':
        return route.fulfill(content_type='text/html',body=HTML)
    if url!='https://test.invalid/proxy/v1/chat/completions':
        raise AssertionError('unexpected request '+url)
    payload=req.post_data_json; calls.append(payload)
    assert payload['model'] in ('mock-chat','mock-light') and payload['stream']==(len(payload['messages'])>=3)
    assert req.headers.get('authorization')=='Bearer synthetic-token'
    text=payload['messages'][-1]['content']
    for status in (401,403,404,429,500):
        if str(status) in text:
            return route.fulfill(status=status,body='private-error')
    if 'BADJSON' in text: return route.fulfill(body='not json')
    if 'EMPTY' in text: return route.fulfill(json={})
    return route.fulfill(json={'choices':[{'message':{'content':content(payload)}}]})

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=chrome,headless=True,args=['--disable-background-networking'])
    page=browser.new_page(viewport={'width':1280,'height':800})
    page.set_default_timeout(5000)
    errors=[]; logs=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:logs.append(m.type+': '+m.text) if m.type=='error' and 'Failed to load resource' not in m.text else None)
    page.route('**/*',mock)
    page.goto('https://test.invalid/')
    page.add_script_tag(content=(here/'host.js').read_text(encoding='utf8'))
    page.add_script_tag(content=code)
    ev=page.evaluate
    ev("startup({id:'test'});onMainWindowLoad({window})")
    assert ev('listeners.size')==1
    assert ev('registeredColumns.length===3 && registeredSections.length===1')
    # the toolbar opens the workbench; preferences live in their own shadow root
    page.locator('#zotero-tb-search').evaluate('n=>n.previousElementSibling.click()')
    page.get_by_role('heading',name='文献检索').wait_for()
    page.get_by_role('button',name='偏好设置',exact=True).first.click()
    page.get_by_role('heading',name='偏好、模板与 MCP').wait_for()
    page.get_by_text('MCP · 外部 AI 工具',exact=True).wait_for()
    page.get_by_role('button',name='诊断',exact=True).click()
    page.get_by_text('端点已注册',exact=False).wait_for()
    page.get_by_role('button',name='复制配置',exact=True).click()
    page.get_by_text('配置已拷贝',exact=False).wait_for()
    assert 'mcpServers' in ev('clipboard') and '127.0.0.1:23119/scholarrill/mcp' in ev('clipboard')
    page.get_by_text('期刊库 CSV 导入',exact=True).wait_for()
    ev("Zotero.File.getContentsAsync=async()=>['期刊名,ISSN,CAS,JCR,IF','\"Example, Journal\",1234-5678,一,Q1,7.5','Another Journal,0000-0000,2,Q2,5'].join(String.fromCharCode(10))")
    ev("pickResult={file:'C:/tmp/journals.csv'}")
    page.get_by_role('button',name='选择 CSV 并预览',exact=True).click()
    page.get_by_text('识别 2 行',exact=False).wait_for()
    page.get_by_role('button',name='确认导入',exact=True).click()
    page.get_by_text('导入完成',exact=False).wait_for()
    print('PASS lifecycle, workbench, settings page')

    # ---- endpoint validation and the credential vault
    base=page.get_by_role('textbox',name='对话服务 API 根地址'); model=page.locator('[aria-label="对话服务 模型 ID"]'); key=page.locator('[aria-label="对话服务 API 密钥"]')
    base.fill('http://192.168.10.12:8765/v1'); model.fill('mock-chat')
    page.get_by_role('button',name='保存设置',exact=True).click()
    page.get_by_text('请确认该内网',exact=False).wait_for()
    page.locator('label:has-text("允许此内网地址以 HTTP 明文传输") input').first.check()
    key.fill('fixture-only')
    page.get_by_role('button',name='保存设置',exact=True).click()
    page.get_by_text('设置已保存',exact=False).wait_for()
    assert ev("profiles().chat.allowLAN && !JSON.stringify(prefs).includes('fixture-only')")
    assert ev("logins.some(l=>l.password==='fixture-only')")
    base.fill('http://10.0.1.2/v1')
    assert not key.input_value() and not page.locator('label:has-text("允许此内网地址以 HTTP 明文传输") input').first.is_checked()
    assert not calls
    base.fill('https://test.invalid/proxy/v1/chat/completions/'); key.fill('synthetic-token')
    page.get_by_role('button',name='保存并测试对话',exact=True).click()
    page.get_by_text('对话服务已返回文本',exact=False).wait_for()
    assert calls[-1]['messages']==[{'role':'user','content':'Reply only OK.'}]
    assert 'synthetic-token' not in ev('JSON.stringify(prefs)')
    # a separate lightweight model is optional and inherits the chat address when its address is blank
    page.locator('[aria-label="划词轻量模型（可选） 模型 ID"]').fill('mock-light')
    page.locator('[aria-label="划词轻量模型（可选） API 密钥"]').fill('synthetic-token')
    page.get_by_role('button',name='保存设置',exact=True).click()
    page.wait_for_timeout(300)
    assert ev("profiles().light.base===profiles().chat.base && profiles().light.model==='mock-light'")
    print('PASS LAN opt-in, key vault, address-change clearing, fixed test sentence, light-model inheritance')

    # ---- appearance is shared between the settings segments and the workbench top bar
    page.get_by_role('tab',name='深色',exact=True).click()
    assert ev('LRTheme.dark()')
    assert page.get_by_role('button',name='深色外观',exact=True).count()==1
    page.get_by_role('button',name='深色外观',exact=True).click()
    assert ev("LRTheme.mode()==='auto'")
    assert page.get_by_role('tab',name='跟随 Zotero',exact=True).get_attribute('aria-selected')=='true'
    # ---- template studio
    page.get_by_role('tab',name='AI 提取提示词',exact=True).click()
    area=page.locator('[aria-label="提示词内容"]'); area.fill('只返回 JSON {{fields}}')
    page.get_by_role('button',name='保存',exact=True).click()
    assert ev("Templates.get('deep').includes('{{fields}}')")
    page.get_by_role('tab',name='翻译指令',exact=True).click()
    page.locator('[aria-label="译文与回答语言"]').fill('English'); page.locator('[aria-label="译文与回答语言"]').press('Tab')
    assert ev("Templates.language()==='English'")
    page.locator('[aria-label="译文与回答语言"]').fill('简体中文'); page.locator('[aria-label="译文与回答语言"]').press('Tab')
    page.get_by_role('tab',name='术语表',exact=True).click()
    page.locator('[aria-label="术语表"]').fill('cutoff energy=截断能\nx=y=z')
    page.get_by_role('button',name='保存术语表',exact=True).click()
    assert ev("JSON.stringify(Templates.glossary())==='[{\"src\":\"cutoff energy\",\"dst\":\"截断能\"},{\"src\":\"x\",\"dst\":\"y=z\"}]'")
    page.get_by_role('tab',name='精读笔记版式',exact=True).click()
    page.locator('[aria-label="版式内容"]').fill('## 方法\n{{methods}}\n\n## 结果\n{{results}}')
    page.get_by_role('button',name='保存版式',exact=True).click()
    assert ev("Templates.layouts()[0].body.includes('{{results}}')")
    ev("pickResult={file:'C:/tmp/templates.json'}")
    page.get_by_role('button',name='导出模板',exact=True).click()
    page.get_by_text('已导出',exact=False).wait_for()
    assert 'synthetic-token' not in ev('picks.at(-1).text')
    ev('Templates.set("deep","");Templates.setLayouts(Templates.layoutDefault);Templates.setActive("general")')
    print('PASS appearance sync, prompt/translation/glossary/layout studio, key-free template export')

    # ---- reader: multi-turn Q&A with verified page citations
    ev("""()=>{const body=document.createElement("div");body.id="native";body.style.width="420px";document.body.prepend(body);registeredSections[0].onRender({item:parent,body});}""")
    ev("Zotero_Tabs.selectedID='pdf';ReaderPanel.open(window,attachment)")
    panel=page.locator('#leafread-panel')
    panel.get_by_role("button",name="已附论文 · 3 页").wait_for()
    box=panel.locator('[aria-label="向这篇文献提问"]')
    before=len(calls)
    panel.get_by_role('button',name='发送',exact=True).click()
    assert panel.locator('.bubble').count()==0 and len(calls)==before
    box.fill('测得的密度是多少？'); panel.get_by_role('button',name='发送',exact=True).click()
    panel.get_by_text('全文问答 · 3 页',exact=False).wait_for()
    assert panel.locator('.bubble.user').count()==1
    assert panel.locator('.bubble.bot .cite').first.inner_text()=='p.2 ↗'
    panel.get_by_role('button',name='复制问题',exact=True).click()
    assert ev('clipboard')=='测得的密度是多少？'
    panel.get_by_role('button',name='复制回答',exact=True).click()
    assert '普通 [12] 保持' in ev('clipboard') and 'PDF p.2' in ev('clipboard') and '[[' not in ev('clipboard')
    print('PASS copy question and answer with page')
    assert 'density was 3.12 g/cm3' in panel.locator('.evidence').text_content()
    body=json.loads(calls[-1]['messages'][-1]['content'])
    assert len(calls)==before+1 and len(json.loads(calls[-1]['messages'][1]['content'])['pages'])==3
    box.fill('那方法呢？'); panel.get_by_role('button',name='发送',exact=True).click()
    panel.get_by_text('复用本地上下文',exact=False).last.wait_for()
    assert panel.locator('.bubble.user').count()==2
    body=json.loads(calls[-1]['messages'][-1]['content'])
    assert len(calls)==before+2 and calls[-1]['messages'][:2]==calls[-2]['messages'][:2]
    assert calls[-1]["messages"][3]["role"]=="assistant" and json.loads(calls[-1]["messages"][2]["content"])["question"]=="测得的密度是多少？"
    panel.locator('.bubble.bot .cite').first.click()
    assert ev('JSON.stringify(Zotero.Reader.lastOpen)')=='[42,1]'
    panel.get_by_role('button',name='/ 提示词',exact=True).click()
    panel.get_by_role('button',name='核心结论',exact=False).click()
    assert box.input_value().startswith('这篇论文的核心结论')
    print('PASS multi-turn Q&A, quote verification, citation bounds, page jump, quick prompts')

    # ---- deep reading, layout switching without another model call, local mind map
    before=len(calls)
    assert panel.get_by_role("tab",name="AI 精读").count()==0
    panel.get_by_role("tab",name="思维导图").click()
    panel.get_by_role("button",name="发送全文并生成导图").click()
    panel.get_by_role("button",name="编辑要点").click()
    panel.get_by_text('mock-chat · 3 条要点',exact=True).wait_for()
    assert panel.get_by_text('未报告',exact=True).count()>=1
    assert len(calls)==before+1
    panel.get_by_role("button",name="编辑",exact=True).first.click()
    panel.get_by_label("修订精读要点").fill("人工修订测试")
    panel.get_by_role("button",name="保存修订").click()
    panel.get_by_text("人工修订测试",exact=True).first.wait_for()
    panel.locator('[aria-label="笔记排版"]').select_option('materials')
    assert len(calls)==before+1
    panel.get_by_role('tab',name='思维导图',exact=True).click()
    assert panel.locator('.node').count()>=5
    panel.locator('.node.topic').first.click()
    assert panel.locator('.node.leaf').first.is_hidden()
    panel.locator('.node.topic').first.click()
    ev("pickResult={file:'C:/tmp/map.svg'}")
    panel.get_by_role('button',name='SVG',exact=True).click()
    panel.get_by_text('已导出 C:/tmp/map.svg',exact=True).wait_for()
    assert ev("picks.at(-1).text.startsWith('<?xml')")
    ev("pickResult={file:'C:/tmp/map.md'}")
    panel.get_by_role('button',name='Markdown',exact=True).click()
    panel.get_by_text('已导出 C:/tmp/map.md',exact=True).wait_for()
    assert ev("picks.at(-1).text.startsWith('# 思维导图')")
    assert ev("picks.at(-1).text.includes('人工修订测试')")
    print('PASS deep reading, switchable layouts, local map folding, SVG/Markdown export')

    # ---- Zotero note and Markdown export; read-only denial and retry
    panel.get_by_role('tab',name='对话问答',exact=True).click()
    panel.get_by_role('button',name='存为 Zotero 子笔记',exact=True).click()
    panel.get_by_text('已保存到原文献的子笔记',exact=False).wait_for()
    assert ev("notes.length===1 && notes[0].parentKey==='PARENT' && notes[0].html.includes('测得的密度')")
    ev('editable=false')
    panel.get_by_role('button',name='存为 Zotero 子笔记',exact=True).click()
    panel.get_by_text('不可编辑',exact=False).wait_for()
    ev('editable=true')
    panel.get_by_role('button',name='存为 Zotero 子笔记',exact=True).click()
    panel.get_by_text('已保存到原文献的子笔记',exact=False).wait_for()
    assert ev('notes.length')==2
    ev("pickResult={file:'C:/tmp/qa.md'}")
    panel.get_by_role('button',name='导出 Markdown',exact=True).click()
    panel.get_by_text('已导出 C:/tmp/qa.md',exact=True).wait_for()
    assert ev("picks.at(-1).text.startsWith('# 对话问答')")
    # closing and reopening the same attachment keeps the conversation
    panel.get_by_role('button',name='收起',exact=True).click()
    assert page.locator('#leafread-panel').count()==0
    ev('ReaderPanel.open(window,attachment)')
    page.locator('#leafread-panel .bubble.user').first.wait_for()
    assert page.locator('#leafread-panel .bubble.user').count()==2
    print('PASS note save, escaping, read-only denial/retry, Markdown export, per-attachment memory')

    # ---- R1: in-place translation popover through the reader selection event
    ev("openSelection('Ca²⁺ <x>')")
    pop=page.locator('#leafread-pop')
    pop.get_by_text('模拟译文',exact=False).wait_for()
    assert pop.locator('script').count()==0
    payload=json.loads(calls[-1]['messages'][-1]['content'])
    assert payload=={'text':'Ca²⁺ <x>'}
    assert 'context' not in payload
    pop.get_by_role('button',name='拷贝译文',exact=True).click()
    assert ev("clipboard.includes('Mg²⁺')")
    pop.get_by_role('button',name='存入笔记',exact=True).click()
    pop.get_by_role('button',name='已存入笔记',exact=True).wait_for()
    assert ev("notes.at(-1).html.includes('Ca²⁺ &lt;x&gt;')")
    page.keyboard.press('Escape')
    assert page.locator('#leafread-pop').count()==0
    # a selection that exists in the PDF gets a marked context window around it
    ev("openSelection('density was 3.12')")
    pop.get_by_text('模拟译文',exact=False).wait_for()
    pop.locator('label:has-text("附带上下文")').click()
    page.wait_for_timeout(300)
    payload=json.loads(calls[-1]['messages'][-1]['content'])
    assert '⟦选段⟩' in payload['context']
    page.keyboard.press('Escape')
    for value,expected in [('401','401'),('403','403'),('404','404'),('429','429'),('500','500'),('EMPTY','未收到'),('BADJSON','有效 JSON')]:
        ev("(t)=>openSelection(t)",value)
        pop.locator('.amber').filter(has_text=expected).wait_for()
        assert 'private-error' not in pop.inner_text()
        page.keyboard.press('Escape')
    print('PASS selection popover, context extraction, copy, note save, HTTP/empty/malformed errors')

    # A selected passage becomes a one-turn attachment; chat and map jobs remain independent.
    ev("""()=>{select('density was 3.12');[...document.querySelectorAll('#reader button')].filter(b=>b.textContent==='加入对话').at(-1).click()}""")
    panel.get_by_label("移除选区").wait_for()
    assert panel.locator(".bubble.user").count()==2
    panel.get_by_role("button",name="已附论文 · 3 页").click()
    panel.get_by_role("button",name="已锁定全文").wait_for()
    box.fill("解读这句话")
    panel.get_by_role("button",name="发送",exact=True).click()
    panel.locator(".bubble.bot button.cite").nth(2).wait_for()
    assert json.loads(calls[-1]['messages'][-1]['content'])['selection']=='density was 3.12'
    assert panel.get_by_label("移除选区").count()==0
    print("PASS one-turn attached selection, full-text pin, same paper chat")
    # ---- cancellation in the reader
    ev("() => { window.fetch=(url,init={})=>new Promise((_,reject)=>(init.signal||new AbortController().signal).addEventListener('abort',()=>reject(new Error('abort')))) }")
    box.fill('HOLD'); page.locator('#leafread-panel').get_by_role('button',name='发送',exact=True).click()
    page.locator('#leafread-panel').get_by_role('button',name='停止',exact=True).click()
    page.locator('#leafread-panel').get_by_text('已停止',exact=True).wait_for()
    print('PASS stop aborts an in-flight request')

    ev('onMainWindowUnload({window});shutdown()')
    assert ev('listeners.size===0 && !secrets.chat') and page.locator('#leafread-panel').count()==0
    assert ev('unregisteredColumns.length===3 && unregisteredSections.length===1')
    assert not errors,errors
    assert not logs,logs
    print('PASS unload/shutdown; no browser errors')
    browser.close()
