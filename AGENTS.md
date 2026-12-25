# AGENTS.md — 知溯 · ScholarRill 开发与协作规范

本文件是 **知溯 · ScholarRill for Zotero**（仓库：`https://github.com/YanSH258/ScholarRill`）的全局 AI Agent 协作与工程规范。任何 AI 助手（Codex / GPT / Gemini / Claude / Cursor 等）在本仓库新增模块、修复缺陷或准备发版前，**必须完整阅读并严格遵守以下规则**。

---

## 1. 版本控制与发版铁律（禁止擅自升版）

> [!IMPORTANT]
> 日常开发通过 **Git Commit** 记录演进，**严禁每做一个小模块或修一个 Bug 就递增版本号**。

1. **禁止擅自改版本号**：未经用户明确下达“发版 / Release”指令，不得修改 `src/manifest.json`、`src/mcp.js`、`tests/zotero_qa.py` 中的版本号。
2. **语义化版本（SemVer，自 `1.0.0` 起）**：
   - `MAJOR`（`x.0.0`）：Zotero 主版本跨代适配或重大架构变更。
   - `MINOR`（`1.x.0`）：完整的新功能模块（多个子需求开发测试完毕后合并发布一次）。
   - `PATCH`（`1.0.x`）：面向已发布版本的缺陷修复与稳定性加固。
3. **构建产物与 Release 机制**：
   - `dist/`（含 `*.xpi` 与 `update.json`）通过 `.gitignore` 排除，**二进制安装包不提交进 Git 历史**。
   - 正式发版时由 `python build.py` 一并生成 `dist/ScholarRill-<version>.xpi` 与包含真实 `sha256` 校验值的 `dist/update.json`，通过 Git Tag `v<version>` 上传至 **GitHub Releases**，配合 `manifest.json` 的 `update_url`（`https://github.com/YanSH258/ScholarRill/releases/latest/download/update.json`）支持 Zotero 自动检测更新。
4. **文档维护与文案规范**：
   - `README.md` 始终只维护**当前正式版的功能手册、架构说明与安装配置指南**，禁止按小版本号在顶部堆砌流水账。
   - 版本变更记录与验收摘要统一归档至 `CHANGELOG.md`（历史 `tests/acceptance-0.*.txt` 合并归档后不再零散新增）。
   - **禁止使用内部代号**：在 `README.md`、`CHANGELOG.md`、GitHub Release 说明、Commit 信息及用户界面文案中，**严禁出现 `P0`/`P1`/`P2`、`R1`–`R4`、`S1`–`S6`、`L1`/`L2`、`W1`–`W4` 等内部阶段、优先级或需求编号**；一律改用直白清晰的功能名称（如“稳定性与自动更新”“原生期刊订阅筛选”“AI 文献阅读”），确保日后回看一目了然。

---

## 2. 模块架构与新增模块标准

本项目为 **Zotero 10 无外部打包器（Zero-Bundler）原生插件**，`build.py` 按固定依赖顺序将 `src/*.js` 拼接为单一 `bootstrap.js`（头部开启 `"use strict";`）。

### 2.1 模块拼接顺序与职责
在 `build.py` 中注册新模块时，必须放在其依赖模块之后、`workbench` / `reader` / `lifecycle` 之前：
- **基础层**：`theme`（Apple 风格样式与 SVG 图标） → `dom`（`LRUI` DOM 构造器） → `templates` → `vault` → `core`（`LR` 模型路由、流式请求与笔记保存）
- **领域层**：`notes` → `paper` → `mindmap` → `discovery` → `quality` → `metrics` → `smart` → `explore` → `watch` → `digest` → `library` → `tags` → `mcp` → `journal`
- **视图与生命周期层**：`popup` → `reader` → `settings` → `workbench` → `lifecycle`

### 2.2 IIFE 与静态检查约束（`tests/undef.py`）
1. 每个 `src/<module>.js` 必须使用顶层 `const ModuleName = (() => { ... return { ... }; })();` 封装，避免污染插件全局作用域。
2. **禁止裸用浏览器全局变量**：插件作用域顶层没有全局 `document`、`window`、`IOUtils`、`PathUtils`、`DOMParser`。必须通过传入的 `win` 访问（如 `win.document`、`win.IOUtils`、`win.PathUtils`、`new win.DOMParser()`）。
3. **显式字面量导出**：`tests/undef.py` 会静态解析每个模块末尾 `return { ... }` 中的键名来校验跨模块调用（如 `Watch.foo()`）。新增跨模块方法必须写进 `return { ... }` 字面量中。

### 2.3 Apple 风格 UI 与安全渲染规范
1. **统一组件**：所有界面必须通过 `LRTheme.attach(host)` 挂载 Shadow DOM，并使用 `LRUI.for(win)` 提供的 `h`、`button`、`seg`、`flip`、`pill`、`field` 等辅助函数构建，自动适配浅色/深色外观。
2. **零 AI 味与零 Emoji**：界面文案简洁克制，图标统一使用 `LRTheme.icon(name)` 线性 SVG（如需新图标先在 `src/theme.js` 的 `paths` 中注册），**严禁在 UI 中使用 Emoji**。
3. **防 XSS 注入**：来自论文题录、RSS 订阅或大模型输出的文本，**严禁直接赋给 `innerHTML`**；必须使用 DOM 文本节点或经 `Notes.toHtml` / `LR.escape` 转义。

---

## 3. 数据安全与向后兼容红线

> [!CAUTION]
> 严禁在任何代码或测试中触碰、修改用户的**主 Zotero 配置目录与主文库**。

1. **历史标识兼容（禁止改名）**：
   - 插件对外名称统一为 **知溯 · ScholarRill**，但以下内部标识必须永久保留以兼容老用户数据与凭据：
     - 插件 ID：`leafread@local.research`
     - 偏好设置前缀：`extensions.leafread.*`
     - Zotero 登录管理器凭据域与本地期刊库路径：`<DataDir>/LeafRead/journals.sqlite`
     - MCP 端点：主路径 `/scholarrill/mcp`（工具前缀 `scholarrill_`），同时保留旧路径与旧前缀别名兼容。
2. **原生数据零侵入**：
   - **绝不直接读写 `zotero.sqlite`**；所有文库写入必须经由 Zotero 官方 JS API，且入库前必须走 `Intake.preview` 预检（已存在 DOI 仅补分类，不覆盖已有笔记、标签或附件）。
   - 插件内部的追踪/精选“已读、稍后读、忽略”状态存储在插件私有 JSON 文件中，**不得修改 Zotero 原生 `FeedItem.isRead` 或删除原生订阅条目**。
3. **大容量数据存储**：
   - 超过偏好设置安全体积的数据（如检索历史 `scholarrill-explorations.json`、追踪收件箱 `scholarrill-watch-v2.json`、PDF 会话历史 `scholarrill-chat-*.json`、精选缓存）必须存放在 Zotero 数据目录下，使用 `IOUtils.writeUTF8(path, data, { tmpPath: path + ".tmp" })` **原子写入**；读写失败时必须显式提示并保留原文件，不得静默清空或覆盖。
4. **隐私与凭据红线**：
   - API Key 与 MCP Bearer Token 仅允许存入 `Zotero.Passwords`（登录管理器）或内存会话，严禁写入普通 `prefs.js`、JSON 状态文件、控制台日志、测试报告或 Git 仓库。
   - 未经用户主动触发或明确开启开关，后台定时任务不得自动向付费大模型发送请求。

---

## 4. 测试门禁与 QA 锚点保护

### 4.1 提交前必跑流水线
每次完成功能修改或新增模块后，必须在 `scholarrill/` 根目录按顺序全部跑通（退出码均为 `0`）：

```powershell
$env:PYTHONUTF8 = '1'
# 1. 语法拼接与打包校验
python build.py
# 2. 未声明标识符与跨模块导出静态检查
python -I tests/undef.py
# 3. Node 单元测试（新增模块须在 tests/ 下补充对应测试脚本并加入列表）
Get-ChildItem tests/*.js | Where-Object { $_.Name -notin @('zotero_qa.js','explore_qa.js','host.js','replay.js') } | ForEach-Object {
  node $_.FullName; if ($LASTEXITCODE) { throw $_.Name }
}
# 4. Playwright 离线阅读器与工作台 UI 测试
python -B tests/ui.py
python -B tests/workspace.py
# 5. 独立临时 Zotero 配置真机回归（严禁两个 Zotero 验收同时并发运行！）
python -B tests/zotero_qa.py
python -B tests/zotero_qa.py --explore
```

### 4.2 禁止破坏的 QA 注入锚点
`tests/zotero_qa.py` 会在隔离临时副本中对 `bootstrap.js` 做精确字符串替换以挂载本机 Mock 服务与自动化探针。修改相关源码时**不得改动以下原样语句**：
- `src/lifecycle.js`：`for (const win of Zotero.getMainWindows()) attach(win);`
- `src/notes.js`：`const rv=await fp.show();`
- `src/discovery.js`：`const res=await fetch(u.href,{headers,signal:c.signal,`

---

## 5. Git 提交与开源合规规范

1. **开发先对齐方案**：涉及新增模块、跨 3 个以上文件修改或调整持久化数据结构前，先输出简明方案与涉及文件清单，用户确认后再动手。
2. **Commit 规范**：使用清晰的中文或 Conventional Commits 前缀（如 `feat(digest): 新增原生订阅每日精选与每周简报`、`fix(reader): 修复切换标签页时手动折叠状态丢失`），一次 Commit 聚焦一个完整逻辑单元。
3. **外部项目参考原则**：`Daily_Paper_Digest` 与 `PaperNexus` 为作者自有项目，可直接复用其代码与工作流设计；参考第三方开源项目（如 `llm-for-zotero`）时，仅学习交互与工作流设计并在 `README.md` 致谢/参考小节说明，严禁直接复制受 AGPL/GPL 或未授权约束的代码片段。
