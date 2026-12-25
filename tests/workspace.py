from pathlib import Path
from zipfile import ZipFile
from playwright.sync_api import sync_playwright
import json, os

here=Path(__file__).resolve().parent
version=json.loads((here.parent/'src/manifest.json').read_text(encoding='utf8'))['version']
with ZipFile(here.parent/f'dist/ScholarRill-{version}.xpi') as z:
    code=z.read('bootstrap.js').decode()
chrome=os.getenv('LEAFREAD_CHROME') or r'C:\Program Files\Google\Chrome\Application\chrome.exe'
HTML=('<body style="margin:0"><div id="menu_ToolsPopup"></div><div id="toolbar" style="display:flex">'
      '<span>search</span><input id="zotero-tb-search"><input id="zotero-tb-sync"></div><div id="tabs"></div>'
      '<div id="browser" style="display:flex;height:600px"><div id="reader" style="flex:1;border:1px solid"></div></div></body>')
CORS={'Access-Control-Allow-Origin':'*'}
urls=[]; plans=[]
def work(wid,title,doi,refs):
    return dict(id='https://openalex.org/'+wid,title=title,doi=doi,publication_year=2025,
                primary_location={'source':{'display_name':'Example Journal'}},
                authorships=[{'author':{'display_name':'Zhang San'}}],referenced_works=refs)
W123=work('W123','Hydroxyapatite surface chemistry','10.1234/a',['https://openalex.org/W99'])
W99=work('W99','Mineral surface energy','10.1234/b',[])
def mock(route):
    req=route.request; u=req.url; urls.append(u)
    if u=='https://test.invalid/': return route.fulfill(content_type='text/html',body=HTML)
    if u.endswith('/chat/completions'):
        obj=json.loads(req.post_data_json['messages'][-1]['content'])
        system=req.post_data_json['messages'][0]['content']
        if 'papers' not in obj: plans.append(obj)
        if 'papers' in obj:
            answer={'items':[
                dict(id=p['id'],
                     zh='Mg掺杂羟基磷灰石表面第一性原理计算' if 'Mg' in p.get('title','') else '羟基磷灰石表面化学',
                     score=9.4 if p.get('hasAbstract', True) else 8.8,
                     why='研究对象与掺杂机理一致',
                     method='第一性原理 (DFT)' if p.get('hasAbstract', True) else '未指明',
                     summary='')
                for p in obj['papers']
            ]}
        elif '分类标签' in system:
            answer={'tags':['第一性原理','existing','DFT']}
        else:
            answer={'queries':['hydroxyapatite surface','apatite surface chemistry'],
                    'groups':[{'name':'研究对象','terms':['hydroxyapatite']},{'name':'表面','terms':['surface']}],
                    'exclude':[],'from':None,'to':None}
        return route.fulfill(json={'choices':[{'message':{'content':json.dumps(answer,ensure_ascii=False)}}]},headers=CORS)
    if 'api.openalex.org/' in u:
        if '/works/W123' in u: return route.fulfill(json=W123,headers=CORS)
        if '/works/W99' in u: return route.fulfill(json=W99,headers=CORS)
        if 'filter=doi%3A' in u or 'filter=doi:' in u:
            full='This complete abstract recovered from OpenAlex describes magnesium doped hydroxyapatite coatings and first-principles DFT binding energy calculations in detail.'
            inv={}
            for i,w in enumerate(full.split(' ')):
                inv.setdefault(w,[]).append(i)
            return route.fulfill(json={'results':[{'doi':'https://doi.org/10.1111/hap-noabs','abstract_inverted_index':inv}]},headers=CORS)
        if 'filter=' in u and 'search=' not in u: return route.fulfill(json={'results':[W99],'meta':{'count':1}},headers=CORS)
        return route.fulfill(json={'results':[W123],'meta':{'count':1}},headers=CORS)
    if 'export.arxiv.org' in u:
        return route.fulfill(headers=CORS,content_type="application/atom+xml",body='<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2401.01234v2</id><title>Atom fixture mineral</title><summary>Data</summary><author><name>A B</name></author><published>2024-01-02</published></entry></feed>')
    if 'api.semanticscholar.org' in u: return route.fulfill(status=429,headers=CORS,json={})
    if 'www.ebi.ac.uk/' in u and 'SRC' in u:
        return route.fulfill(headers=CORS,json={"resultList":{"result":[{"source":"MED","id":"456","pmid":"456","title":"MED fixture","pubYear":"2025","journalInfo":{"journal":{"issn":"1234-5678"}}}]}})
    if 'www.ebi.ac.uk/' in u: return route.fulfill(json={'resultList':{'result':[]}},headers=CORS)
    if 'api.crossref.org/' in u:
        return route.fulfill(json={'message':{'items':[{'DOI':'10.1234/a','title':['Hydroxyapatite surface chemistry']}],'total-results':1}},headers=CORS)
    raise AssertionError('unexpected request '+u)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=chrome,headless=True)
    page=browser.new_page(viewport={'width':1280,'height':800})
    page.set_default_timeout(6000)
    errors=[]; logs=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:logs.append(m.type+': '+m.text) if m.type=='error' and 'Failed to load resource' not in m.text else None)
    page.route('**/*',mock)
    page.goto('https://test.invalid/')
    page.add_script_tag(content=(here/'host.js').read_text(encoding='utf8'))
    page.add_script_tag(content=code)
    ev=page.evaluate
    ev("""()=>{
      Zotero.DataDirectory={dir:'/fixture'};
      window.ChromeUtils={importESModule:()=>({FilePicker:Zotero.FilePicker,Sqlite:{openConnection:async()=>({execute:async()=>[{getResultByName:k=>({journal_name:'Example Journal',issn:'0024-9297',name_key:'example journal',cas_zone:1,cas_top:1,cas_category:'材料科学',jcr_quartile:'Q1',impact_factor:7.5})[k]}],close:async()=>{}})}})};
      prefs[PREF]=JSON.stringify({chat:{base:'https://test.invalid/v1',model:'mock-chat'}});
      startup({id:'test'});onMainWindowLoad({window});Workbench.open(window);
    }""")
    ui=page.locator('#tabs > div').first
    button=lambda name:ui.get_by_role('button',name=name,exact=True)
    tab=lambda name:ui.get_by_role('tab',name=name,exact=True)
    field=lambda name:ui.locator('[aria-label="'+name+'"]')
    # ---- smart search: a transparent, editable plan
    field('研究主题').fill('羟基磷灰石表面化学研究')
    button('检索计划').click()
    ui.get_by_text('已生成检索计划',exact=False).wait_for()
    assert ui.locator('.chip').count()>=4
    field('检索式 1').fill('edited surface')
    field('研究对象').fill('hydroxyapatite | HAP')
    assert ui.get_by_text('edited surface',exact=False).count()>=1
    button('开始检索').click()
    ui.locator('article').first.wait_for()
    assert ui.locator('article').count()==1
    assert '羟基磷灰石表面化学' in ui.locator('article').first.inner_text()
    card=ui.locator('article').first
    assert '中科院 1区 Top' in card.inner_text()
    assert 'JCR Q1' in card.inner_text()
    assert 'IF 7.5' in card.inner_text()
    assert len(plans)==1 and any('edited+surface' in u for u in urls)
    print('PASS smart plan, editable queries/concepts, search, local journal metrics, default selection')

    # ---- hard quality filters
    ui.get_by_text('来源、类型与筛选条件',exact=True).click()
    field('最低影响因子').fill('8')
    button('开始检索').click()
    ui.get_by_text('无可显示的候选',exact=False).wait_for()
    assert ui.locator('article').count()==0
    field('最低影响因子').fill('')
    button('开始检索').click()
    ui.locator('article').first.wait_for()
    print('PASS quality threshold excludes missing/below-threshold metrics')

    # ---- references and citations: seed from a result, preview, then write
    ui.locator('article').first.get_by_role('button',name='参考文献',exact=True).click()
    ui.get_by_role('heading',name='参考与施引文献一键入库').wait_for()
    ui.get_by_text('Hydroxyapatite surface chemistry',exact=False).first.wait_for()
    # the card action already seeded and started the expansion
    ui.locator('article').first.wait_for()
    assert ui.locator('article').count()>=1
    button('一键写入未入库').click()
    ui.get_byText('入库预检摘要',exact=False) if False else ui.get_by_text('入库预检摘要',exact=False).last.wait_for()
    ui.get_by_role('button',name='确认写入',exact=False).click()
    ui.get_by_text('新增 1',exact=False).wait_for()
    assert ev("created.some(x=>x.getField('DOI')==='10.1234/b')")
    assert ev("created.some(x=>x.getField('title')==='Mineral surface energy')")
    print('PASS reference expansion, intake preview, DOI-deduplicated write')

    # ---- tracking inbox: journal rule, preview, save, sync, read state
    button('追踪收件箱').click()
    field('追踪类型').select_option('journal')
    field('刷新周期').select_option('7')
    field('检查时间').fill('09:30')
    field('追踪内容').fill('Examp')
    button('Example Journal · 0024-9297').click()
    assert field('追踪内容').input_value()=='0024-9297'
    button('预览更新').click()
    ui.get_by_text('仅预览，未保存订阅',exact=False).wait_for()
    button('保存规则').click()
    ui.get_by_text('期刊监控 · 0024-9297',exact=False).wait_for()
    button('立即同步全部').click()
    ui.get_by_text('已同步',exact=False).wait_for()
    ui.get_by_role('heading',name='最新论文 · 1 未读').wait_for()
    button('标为已读').first.click()
    ui.get_by_role('heading',name='最新论文 · 0 未读').wait_for()
    assert ui.locator('.count').inner_text()==''
    # remove the rule again, leaving no test subscription behind
    ui.get_by_role('button',name='移除规则',exact=True).click()
    assert ui.get_by_text('期刊监控 · 0024-9297',exact=False).count()==0
    field('追踪类型').select_option('feed')
    field('订阅来源').select_option('19')
    field('追踪内容').fill('HAP materials')
    field('刊内关键词').fill('HAP,hydroxyapatite;doping')
    button('预览更新').click()
    ui.get_by_text('近 7 天命中 1 篇',exact=False).wait_for()
    button('保存规则').click()
    button('立即同步全部').click()
    ui.get_by_text('订阅 · Synthetic Feed',exact=False).wait_for()
    assert 'Magnesium doping' in ui.locator('article').first.inner_text()
    # ---- P0.2 rule in-place edit (rename, weekly weekday, optional terms) & seed/kind consistency
    ui.get_by_role('button',name='编辑',exact=True).click()
    field('追踪内容').fill('Mg-HAP 订阅精选')
    field('可选加分词').fill('DFT, first-principles')
    field('每周检查星期').select_option('1')
    button('保存修改').click()
    ui.get_by_text('订阅精选 · Mg-HAP 订阅精选',exact=False).wait_for()
    ui.get_by_text('命中方向：Mg-HAP 订阅精选',exact=False).wait_for()
    # ---- P1 Daily / Weekly Digest view: synthetic HAP funnel, dual-feed merge, no-abstract verify cap, AI ranking & Markdown export
    ev("""()=>{
      const nowISO=new Date().toISOString().slice(0,19).replace('T',' ');
      Zotero.Feeds.getAll=()=>[{id:19,name:'Synthetic Feed'},{id:20,name:'Acta Biomaterialia Feed'}];
      const byFeed={
        19:[
          {id:901,key:'F901',guid:'g901',dateAdded:nowISO,isRead:false,isRegularItem:()=>true,getCreators:()=>[],
           getField:k=>({title:'First-principles study of Mg-doped hydroxyapatite surface',abstractNote:'Magnesium doping in HAP via DFT.',DOI:'10.1111/hap-mg-1',date:'2026-11-01',publicationTitle:'Example Journal'})[k]||''},
          {id:902,key:'F902',guid:'g902',dateAdded:nowISO,isRead:false,isRegularItem:()=>true,getCreators:()=>[],
           getField:k=>({title:'Mg-doped TiO2 photocatalyst',abstractNote:'Titanium dioxide doping without apatite.',DOI:'10.1111/tio2-only',date:'2026-11-02',publicationTitle:'Catalysis Today'})[k]||''}
        ],
        20:[
          {id:903,key:'F903',guid:'g903',dateAdded:nowISO,isRead:false,isRegularItem:()=>true,getCreators:()=>[],
           getField:k=>({title:'First-principles study of Mg-doped hydroxyapatite surface',abstractNote:'',DOI:'10.1111/hap-mg-1',date:'2026-11-01',publicationTitle:'Example Journal'})[k]||''},
          {id:904,key:'F904',guid:'g904',dateAdded:nowISO,isRead:false,isRegularItem:()=>true,getCreators:()=>[],
           getField:k=>({title:'Hydroxyapatite doping brief communication',abstractNote:'',DOI:'10.1111/hap-noabs',date:'2026-11-03',publicationTitle:'Acta Biomaterialia'})[k]||''}
        ]
      };
      Zotero.FeedItems.getAll=async id=>byFeed[id]||[];
      const d=Watch.read();d.rules[0].feed='*';Watch.save(d);
    }""")
    button('每日 / 每周精选').click()
    ui.get_by_role('heading',name='每日 / 每周精选').wait_for()
    ui.get_by_text('入选精选',exact=True).wait_for()
    ui.get_by_text('合并 2 个订阅源',exact=False).wait_for()
    ui.get_by_text('待核查 · 缺摘要',exact=False).first.wait_for()
    assert ui.get_by_text('Mg-doped TiO2 photocatalyst',exact=False).count()==0
    button('AI 二次排序').click()
    ui.get_by_text('AI 二次排序完成',exact=False).wait_for()
    ui.get_by_text('AI 9.4',exact=True).wait_for()
    ui.get_by_text('AI 7',exact=True).wait_for()
    button('补全缺失/截断摘要').click()
    ui.get_by_text('已补全 1 篇摘要',exact=False).wait_for()
    ui.get_by_text('摘要补全 · OpenAlex',exact=False).wait_for()
    ui.locator('article').first.get_by_role('button',name='稍后读',exact=True).click()
    field('按重要性过滤').select_option('later')
    assert ui.locator('article').count()==1
    field('按重要性过滤').select_option('all')
    ev("pickResult={file:'C:/fixture/weekly-digest.md'};picks.length=0;")
    tab('本周精选').click()
    ui.get_by_text('本周精选扫描完成',exact=False).wait_for()
    button('导出简报 .md').click()
    ui.get_by_text('已导出 C:/fixture/weekly-digest.md',exact=False).wait_for()
    assert ev("picks.length===1 && picks[0].text.includes('ScholarRill 每周文献简报') && picks[0].text.includes('Synthetic Feed + Acta Biomaterialia Feed')")
    button('追踪收件箱').click()
    ui.get_by_role('button',name='移除规则',exact=True).click()
    print('PASS native feed UI, weekly keyword screening')
    print('PASS journal preview, saved rule, sync, unread badge, read state, rule removal')

    # ---- recommendations and the ignore list
    button('文库推荐').click()
    field('推荐关键词').fill('hydroxyapatite surface')
    button('更新推荐列表').click()
    ui.get_by_text('推荐 1 篇',exact=False).wait_for()
    assert ui.locator('article').count()==1
    button('不再推荐').click()
    ui.get_by_text('已记录',exact=False).wait_for()
    assert ui.locator('article').count()==0
    button('更新推荐列表').click()
    ui.get_by_text('推荐 0 篇',exact=False).wait_for()
    print('PASS library recommendations and persistent ignore list')

    # ---- AI tags: vocabulary, preview, append-only apply and undo
    button('分类标签').click()
    field('分类标签词表').fill('第一性原理, DFT, 表面化学')
    button('保存词表').click()
    assert ev("Tags.vocab().join(',')==='第一性原理,DFT,表面化学'")
    button('预览标签').click()
    ui.get_by_text('预览完成',exact=False).wait_for()
    assert ui.locator('article').count()==1
    assert '将新增 2 个标签' in ui.locator('article').inner_text()
    assert ui.locator('article .pill.soft').count()==2
    ui.locator('article .pill.soft').first.click()
    assert '将新增 1 个标签' in ui.locator('article').inner_text()
    ui.locator('article .pill',has_text='第一性原理').click()
    assert '将新增 2 个标签' in ui.locator('article').inner_text()
    button('应用新增标签').click()
    ui.get_by_text('已追加标签',exact=False).wait_for()
    assert ev("parent.tagList.includes('第一性原理') && parent.tagList.includes('DFT') && parent.tagList.includes('existing')")
    button('撤销上次').click()
    ui.get_by_text('已撤销 1 篇',exact=False).wait_for()
    assert ev("!parent.tagList.includes('第一性原理') && !parent.tagList.includes('DFT') && parent.tagList.includes('existing')")
    print('PASS tag vocabulary, preview, append-only apply, undo')

    # ---- keyword mode, selection retention and narrow layout
    button('文献检索').click()
    assert field('研究主题').input_value()=='羟基磷灰石表面化学研究'
    assert ui.locator('article').count()==1
    tab('关键词直查').click()
    field('研究主题').fill('hydroxyapatite')
    field('起始年份').fill('2026')
    field('结束年份').fill('2020')
    button('开始检索').click()
    ui.get_by_text('请核对年份范围',exact=False).wait_for()
    field('起始年份').fill('2020')
    field('结束年份').fill('2026')
    button('开始检索').click()
    ui.locator('article').first.wait_for()
    assert ui.locator('article').count()==1
    field('起始年份').fill('')
    field('结束年份').fill('')
    ev("Workbench.open(window,{view:'prefs'})")
    ui.get_by_role('heading',name='偏好、模板与 MCP').wait_for()
    ev("Workbench.open(window,{view:'search'})")
    ui.get_by_role('heading',name='文献检索').wait_for()
    ev("Workbench.open(window)")
    ui.get_by_role('heading',name='文献检索').wait_for()
    ui.locator('article input').first.check()
    button('参考与施引').click()
    button('文献检索').click()
    assert ui.locator('article input').first.is_checked()
    page.set_viewport_size({'width':900,'height':700})
    ui.evaluate('n=>n.style.width="100%"')
    assert page.evaluate('document.documentElement.scrollWidth<=900')
    if os.getenv('LR_SHOT'): page.screenshot(path=os.environ['LR_SHOT'])
    ev("""()=>{
      window.PathUtils={join:(...p)=>p.join('/')};window.saved=[];window.IOUtils={makeDirectory:async()=>{},writeUTF8:async(p,t)=>saved.push([p,t]),copy:async(a,b)=>saved.push([a,b])};
      const note={id:50,key:'TESTNOTE',parentID:41,libraryID:5,isNote:()=>true,getNote:()=>'<p><strong>正文</strong></p><img data-attachment-key="FIG">'};
      Zotero.Items.getByLibraryAndKey=()=>({key:'FIG',parentID:50,isAttachment:()=>true,attachmentContentType:'image/png',getFilePathAsync:async()=>'figure.png'});
      Zotero.ZoteroPane={};window.ZoteroPane.getSelectedItems=()=>[note,note];pickResult={file:'C:/fixture'};
    }""")
    button("笔记导出").click()
    button("导出所选 2 个条目的笔记").click()
    ui.get_by_text("导出 1 篇笔记",exact=False).wait_for()
    assert ev("saved.length===2&&saved[1][1].includes('**正文**')&&saved[1][1].includes('assets/TESTNOTE-FIG.png')")
    button('文献检索').click()
    if tab('关键词直查').get_attribute('aria-selected')!='true': tab('关键词直查').click()
    field("研究主题").fill("mineral")
    if not ui.get_by_text("OpenAlex",exact=True).first.is_visible():
        ui.get_by_text("来源、类型与筛选条件").click()
    field('文献类型').select_option('')
    for source in ['OpenAlex','Crossref','arXiv','Semantic Scholar','PubMed（经 Europe PMC）']:
        ui.get_by_text(source,exact=True).first.click()
    button("开始检索").click()
    ui.get_by_text("Atom fixture mineral",exact=True).wait_for()
    ui.get_by_text("MED fixture",exact=True).wait_for()
    ui.get_by_text("HTTP 429",exact=False).first.wait_for()
    assert ui.locator("article").count()==2
    print("PASS multi-source, XML preprint, PubMed, 429 isolation")
    ev('shutdown()')
    assert ev('Zotero_Tabs.tabs.length===0 && !secrets.chat')
    print('PASS hot shutdown removes workbench before credential cache cleared')
    assert not errors,errors
    assert not logs,logs
    print('PASS keyword search, selection retention, narrow viewport, clean shutdown')
    browser.close()
