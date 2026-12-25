# 知溯 · ScholarRill for Zotero

面向 **Zotero 10** 的独立科研文献阅读、检索、追踪与写作插件。采用原生 Apple 风格界面（自动跟随深浅外观），所有模型请求均直连用户自行配置的 OpenAI 兼容端点；无外部后台进程、无遥测，不捆绑第三方插件源码或受限期刊数据库。

- **当前正式版本**：`1.1.0`（变更记录与验收摘要见 [CHANGELOG.md](CHANGELOG.md)）
- **仓库与发布**：[GitHub Releases](https://github.com/YanSH258/ScholarRill/releases)（支持 Zotero 通过 `update.json` 自动检测更新）
- **协作者与 AI 开发规范**：[AGENTS.md](AGENTS.md)

---

## 核心功能

### 1. AI 文献阅读（对话浮窗与侧栏翻译）
- **划词翻译**：PDF 选区菜单提供「SR 翻译」「追加 · Alt」「浮窗」「加入对话」。支持按住 `Alt` 多次框选追加、自定义术语表与可选语境；可独立配置大语言模型、小牛翻译或本地 LibreTranslate（`/translate`），默认不开启自动发送。
- **文献对话浮窗**：在阅读器点击 SR 或在划词翻译下方点击「打开文献对话」。拖动标题栏移动，拖动右下角调整大小。左侧可搜索已打开或有本地历史的文献，切换论文及本篇历史对话。浮窗在 Zotero 主窗口内显示。
- **思考强度**：在输入框上方选择档位。默认沿用模型设置，DeepSeek 可请求关闭、低、高或最高。选择会在本机保留，仅影响文献问答。网关需支持对应参数，收到推理信号后才显示思考状态，不保存推理内容。
- **单篇文献对话**：按附件隔离会话、多会话新建/改名/删除与草稿持久化（`<DataDir>/scholarrill-chat-<库ID>-<附件key>.json`，原子写入，不存截图或 PDF）。支持流式 SSE 输出、首轮优先全文、后续按需 BM25 检索定位、手动锁定全文、自动图文/指定图表页/PDF 原件（≤25 MiB）/局部截图框选发送，以及可核实页码的临时原文高亮跳转（约 9 秒）。
- **AI 精读与思维导图**：按研究问题、方法、关键参数、主要结果、局限、创新点等维度提取带页码和原句的要点，支持手动编辑与多版式切换（切换不重复调用模型）。本地 HTML/SVG 绘制可折叠思维导图，支持节点回跳 PDF 以及导出 SVG、Markdown 或 Zotero 子笔记/关联笔记。

### 2. 多库文献检索与引文扩展
- **语义规划与关键词直查**：支持 OpenAlex、Crossref、Semantic Scholar、Europe PMC、PubMed（经 Europe PMC MED 子集）及 arXiv。语义规划先生成可编辑的英文检索式与必需概念胶囊，再分批评分；关键词直查不调用模型。支持来源、类型、语言、年份、作者、期刊/ISSN、排除词、中科院/JCR/IF/被引门槛与多级排序。
- **自适应补搜与跨篇摘要统读**：可选最多 3 轮自适应补搜（上限 100 篇送评），并支持对勾选的 2–20 篇有摘要题录执行摘要级统读、原句核查、对比表与 Markdown 导出；历史版本自动保存至 `<DataDir>/scholarrill-explorations.json`（最多 30 版），支持恢复与双版本差异对比。
- **参考与施引一键入库**：从任意种子文献或文库选中条目扩展参考文献、施引文献与 OpenAlex 关联论文。写入前通过入库预检展示新增、复用与冲突数；已存在 DOI 仅补目标分类，不覆盖原有笔记、标签或附件，可选抓取 OA 全文。

### 3. 原生期刊订阅「每日 / 每周精选」与追踪收件箱
- **每日 / 每周精选**：只读筛选 Zotero 原生期刊订阅（选择「全部订阅」后新增订阅自动参与），缺失期刊可按需填写 ISSN 走 OpenAlex 补缺。卡片直接展示摘要预览，支持按公开 DOI 一键补全缺失或疑似截断的摘要（不覆盖完整摘要）；引入英文词干匹配与多维综合排序（相关性 + 新鲜度 + 期刊分区/IF）。按 Zotero `dateAdded`（UTC 转本地日历）统计今日/本周到达窗口，区分论文发表日期与订阅到达日期，展示漏斗汇总（到达、跨源去重、筛掉、入选、缺摘要待核查、库内已有）。
- **可选 AI 二次排序**：先执行本地必需/可选/排除概念粗筛，仅在用户主动点击并确认后发送公开标题与摘要分批评分。支持中文研究方向生成英文词组、`[条目键, 摘要哈希, 主题签名, 模型]` 四元组本地缓存、HTTP 429/5xx 指数退避重试与按批断点续跑。无摘要条目强制标记「待核查」且评分硬封顶 `≤ 7.0` 分，绝不编造摘要；模型失败仍保留本地结果。
- **零侵入状态与简报导出**：插件私有的已读、稍后读、忽略状态与 Zotero 原生 `FeedItem.isRead` 完全隔离；支持一键跳转原订阅、批量入库预览与导出 Markdown 日报/周报。
- **追踪收件箱与文库推荐**：收件箱卡片直接展示摘要并支持一键补全；支持 Zotero 订阅、研究方向与期刊 ISSN 规则的就地编辑、每周指定星期与不漂移的 `scheduledAt` 周期锚点、关闭期间重启补查、跨源去重合并以及基于 `<DataDir>/scholarrill-watch-v2.json` 的原子存储（兼容旧版分片偏好备份迁移）。文库推荐支持分类本地关键词提取与最多 3 个 DOI 的共引/关联推荐，并维护本地忽略列表。

### 4. 文库管理、模板与只读 MCP
- **期刊指标列**：主文库提供「中科院 / JCR / IF」三列懒加载显示与条目详情检查器，读取用户本机 `<DataDir>/LeafRead/journals.sqlite`，支持 CSV 预览导入与事务化更新，不随 XPI 捆绑数据库。
- **AI 分类标签**：支持规范词表与同义词归并（如 `HAP = hydroxyapatite, 羟基磷灰石`），预览勾选后仅追加、不删除手工标签，支持撤销上次批量应用（最近 1000 篇）。右键分类选择「批量分类标签」，默认跳过已有手动或自动标签的文献，可包含子分类。每批 20 篇，最多同时请求 2 篇。默认仅预览，勾选「本次生成后自动应用」才会逐批写入。中途停止保留已写入结果。
- **提示词与笔记模板**：集中管理各任务提示词、快捷提问、术语表、译文语言与自定义精读笔记版式（仅做 `{{变量}}` 替换，缺失变量在请求前报错）；支持批量导出 Markdown 笔记及内嵌图片相对路径，导出模板 JSON 不含任何密钥。
- **只读 MCP 端点**：注册在 Zotero loopback 服务 `/scholarrill/mcp`（兼容旧路径 `/leafread/mcp`），使用 Bearer 令牌鉴权（存入 Zotero 登录管理器）。仅提供只读工具：`scholarrill_health`、`scholarrill_search`、`scholarrill_get`、`scholarrill_fulltext`、`scholarrill_metrics`、`scholarrill_collections`、`scholarrill_unread`。无写库、删条目或脚本执行能力。

---

## 安装与配置

1. 前往 [Releases](https://github.com/YanSH258/ScholarRill/releases/latest) 下载 `ScholarRill-1.1.0.xpi`。
2. 在 Zotero 10 中打开 **工具 → 插件**，点击右上角齿轮选择 **从文件安装附加组件**，选中下载的 `.xpi` 并重启 Zotero。
3. 点击文库搜索框左侧的 **SR** 按钮打开「ScholarRill · 文献工作台」，进入 **偏好设置**：
   - 填写 OpenAI 兼容对话服务的 API 根地址、模型 ID 与密钥（远程须 HTTPS，本机 HTTP 直接支持，内网 IPv4 需显式确认）。
   - 可选配置轻量模型（用于翻译与标签）、小牛翻译 / LibreTranslate 以及 OpenAlex Key。
   - 密钥仅保存在 Zotero 登录管理器或当前会话，不写入普通偏好、日志、导出文件或 Git 仓库。

> 升级提醒：若从早期 `0.15.x` 内存临时会话版升级，升级前请将需要保留的阅读器问答手动存为 Zotero 笔记。

---

## 隐私、兼容性与边界

- 插件对外名称为 **知溯 · ScholarRill**，为兼容既有用户配置与凭据，保留插件 ID `leafread@local.research`、偏好前缀 `extensions.leafread.*` 及本地期刊库路径 `<DataDir>/LeafRead/journals.sqlite`。
- 选文翻译默认仅发送选区；全文问答、精读与订阅 AI 二次评分均只在用户主动触发后发送对应内容。
- 插件不执行 OCR，扫描件需先自行 OCR；引文原句匹配仅验证文字存在，不替代人工科研核查。
- 期刊指标本地库不进入安装包，也绝不发送给对话模型；指标年份需结合自身数据来源核实。

---

## 架构与本地开发

本项目为 **Zero-Bundler** 原生 JavaScript 插件，`build.py` 按固定依赖顺序将 `src/*.js` 拼接为单一 `bootstrap.js`，并同步生成包含真实 SHA-256 校验值的 `dist/update.json`：

```text
scholarrill/
├── build.py          # 语法检查、打包 XPI 与生成 update.json
├── src/              # 模块源码、manifest.json 与中英文 Fluent 文案
├── tests/            # undef.py、Node 单元测试、Playwright UI 测试与独立 Zotero 验收脚本
├── AGENTS.md         # 工程规范与 AI 协作准则
├── CHANGELOG.md      # 版本变更与验收摘要
└── README.md         # 当前正式版手册
```

常用构建与回归命令（完整门禁见 [AGENTS.md](AGENTS.md)）：

```powershell
$env:PYTHONUTF8 = '1'
python build.py
python -I tests/undef.py
Get-ChildItem tests/*.js | Where-Object { $_.Name -notin @('zotero_qa.js','explore_qa.js','host.js','replay.js') } | ForEach-Object {
  node $_.FullName; if ($LASTEXITCODE) { throw $_.Name }
}
python -B tests/ui.py
python -B tests/workspace.py
python -B tests/zotero_qa.py
python -B tests/zotero_qa.py --explore
```

---

## 参考与致谢

以下项目仅作为功能与工作流设计参考，本仓库源码不包含其代码或运行时依赖：

- [llm-for-zotero](https://github.com/yilewang/llm-for-zotero)：参考单篇论文对话上下文、缓存与阅读笔记组织。
- [Zotero Feeds & Plugin Docs](https://www.zotero.org/support/dev/start)：依赖 Zotero 原生订阅与插件 API。
