# Changelog

所有正式版本演进与验收摘要均归档于此。自 `1.0.0` 起遵循语义化版本（SemVer），日常开发通过 Git Commit 记录。

---

## [1.1.0] - 2026-12-25

- 文献对话改为 Zotero 窗口内可移动、缩放的浮窗。侧栏保留翻译，浮窗左侧可搜索论文和切换历史会话。切换 PDF 后保留草稿和后台回答。
- 输入框增加思考强度选择，默认沿用模型设置。收到推理信号后显示思考状态，正文到达后流式展示。可用档位取决于模型和网关。
- 分类标签支持跨批次预览和自动追加，每批 20 篇。默认跳过已有标签的文献，可包含子分类并去重。修复标签已保存但界面仍显示写入中的问题。
- 修复宽屏思维导图折叠后连线坐标异常。
- 验收覆盖离线流式响应、独立 Zotero 10.0.11 双 PDF 切换、重启恢复、导图导出和分类批处理。真实网关测试中，低强度问答曾返回不符合格式的响应，重试后成功。若出现 JSON 格式提示，可手动重试。

## [1.0.0] - 2026-12-25

首个正式定版发布（合并 `0.16.0` 候选版的全部稳定性修复、原生期刊订阅精选与摘要增强功能），配置 GitHub Releases 自动更新源（`update.json`）。

### 新增功能
- **原生期刊订阅精选与摘要增强**：新增独立侧栏视图与 `src/digest.js` 引擎，只读筛选 Zotero 原生 `Zotero.Feeds` / `Zotero.FeedItems`（全选时新增订阅自动纳入），缺失期刊按需填 ISSN 走 OpenAlex 补缺。
  - **摘要直接展示与一键补全**：精选视图与追踪收件箱卡片均直接显示摘要预览并标出疑似截断提示；支持按公开 DOI 从 OpenAlex / Europe PMC / Crossref 批量补全缺失或疑似截断的摘要，不覆盖已有完整摘要，补全后自动刷新评分并清除旧 AI 评分待重评。
  - **英文词干匹配与多维综合评分**：增强词形还原匹配（如 `property` / `properties`、`interface` / `interfaces`、`alloy` / `alloys`、`process` / `processes`）；引入确定性综合分 `0.70 × 相关性 + 0.20 × 新鲜度 + 0.10 × 期刊分区/IF`。
  - 按 UTC `dateAdded` 转本地日历日统计今日 / 本周到达窗口，区分论文发表日期与订阅到达日期。
  - 提供到达、跨源去重、筛掉、入选、缺摘要待核查、库内已有六项漏斗统计，支持按期刊 / 主题规则 / 状态过滤、一键打开原订阅、批量入库预览与导出 Markdown 日报 / 周报。
  - 可选显式 AI 二次排序：支持中文研究方向生成英文必需 / 可选 / 排除词、`[条目键, 摘要哈希, 主题签名, 模型]` 四元组本地缓存、HTTP 429/5xx 指数退避重试与按批断点续跑。无摘要条目强制标记「待核查」且硬封顶 `≤ 7.0` 分，绝不编造摘要；模型失败保留本地筛选结果。
  - 插件私有阅读状态（已读 / 稍后读 / 忽略）与 Zotero 原生 `FeedItem.isRead` 完全隔离。
- **GitHub Releases 自动更新支持**：`src/manifest.json` 的 `update_url` 指向 `https://github.com/YanSH258/ScholarRill/releases/latest/download/update.json`；`build.py` 打包时自动生成包含真实 `sha256` 校验值与下载链接的 `dist/update.json`。
- **工程规范化**：落地 `AGENTS.md`、`.gitignore` 与重构后的 `README.md`，归档历史版本安装包与验收碎片。

### 修复与加固
- **Zotero 10 无窗口沙箱兼容**：修复 `src/watch.js` 与 `src/digest.js` 裸引用 `AbortController` / `setTimeout` / `clearTimeout` 导致 `bootstrap.js` 在无窗口作用域加载中断的问题，并新增 `Watch.flush()` 消除原子落盘竞态。
- **追踪收件箱原子存储与规则管理**：由偏好分片升级为先备份（`scholarrill-watch-v1.backup.json`）、再迁移并校验条数的原子 JSON 文件（`scholarrill-watch-v2.json`），写失败显式提示并保留旧文件；内存 `Map` 索引去重与分页渲染；支持稳定 `rule.id` 重命名同步显示、规则就地编辑（含每周指定星期与不漂移的 `scheduledAt` 周期锚点）及检索计划类型一致性校验。
- **阅读器体验与稳定性加固**：修复手动折叠跨标签页保持、90 秒超时与主动停止区分、截图弹层 `Escape` 取消与防串图，修复 `reader.js` 失效 CSS 变量 `var(--line)`。
- **DOI 与跨源去重**：提取 DOI 前剥离链接查询串与锚点，支持 DOI / 规范 URL（去除追踪参数）/ GUID / OpenAlex ID / 规范化标题多级去重并合并多来源。
- **可访问性与侧栏角标**：未读数角标标记 `aria-hidden="true"`，避免干扰按钮名称匹配。

### 1.0.0 验收摘要
- **构建产物**：`dist/ScholarRill-1.0.0.xpi`（SHA-256：`47d0b84f42b1b34260f5dc6a414bc1a2fcd0d53f796d930c4eee34706d003334`）及 `dist/update.json`。
- **离线静态与模拟回归**：`build.py`、`undef.py`、16 组 Node 逻辑测试（含截断摘要补全、词干匹配、新鲜度/期刊综合分及合成 HAP 样本）、Playwright `tests/ui.py` 与 `tests/workspace.py` 均通过（退出码 0，无浏览器报错）。
- **独立 Zotero 10.0.11 真机验收**（全新临时配置与 `-no-remote`，本地模拟 HTTP 服务）：
  - `tests/zotero_qa.py`（`ScholarRill-QA-8okzcx0r`）：19 项 `PASS` 全部通过（含 PDF 导图与 SVG 导出、流式问答与临时原文高亮、自动图文/原件/图表页/局部截图、Alt 追加选段、多 PDF 标签并行问答与草稿保留、双原生 Feed HAP 精选与 AI 二次评分防幻觉封顶、`FeedItem.isRead` 未被修改、`scholarrill-watch-v2.json` 与 `scholarrill-digest-cache.json` 落盘、手动折叠跨标签保持、截图 `Escape` 取消），跨进程重启恢复 `PASS`。
  - `tests/zotero_qa.py --explore`（`ScholarRill-QA-4dcaqren`）：首轮 7 项 `PASS`、重启恢复 5 项 `PASS`（自适应补搜、证据回跳、对比矩阵、版本持久化、工作台生命周期清理、旧页防提交）。
- **未验证范围**：尚未覆盖主 Zotero 配置（保留 `0.15.1` 供用户自行升级），未调用真实付费模型网关，未进行真实多日跨天挂钟运行观察；高 DPI 外接屏真实鼠标框选拖拽待人工体验。

---

## 历史演进摘要（0.1.0 – 0.16.0 候选版）

早期版本已完成从 `LeafRead` 到 `知溯 · ScholarRill` 的品牌演进与核心能力建设（原始 `acceptance-0.*.txt` 已移出仓库归档）：

- **0.16.0（候选，已合入 1.0.0）**：新增 `digest.js` 原生期刊订阅每日/每周精选、原子存储迁移与 Zotero 10 沙箱修复。
- **0.15.1 / 0.15.0**：PDF 原件能力校验、全文与图表页回退（修正页眉蒙版与行内图号误选）、跨 PDF 跟随 SR 面板；独立 Zotero 与实机论文 23 页图文问答验证通过。
- **0.14.2 / 0.14.1 / 0.14.0**：多 PDF 并行问答/流式输出/草稿隔离；热升级旧工作台锁止与鉴权区分；取消阅读器问答逐轮弹窗确认；新增自适应补搜、跨篇摘要统读、历史版本恢复与双版本对比。
- **0.13.0**：多库文献检索融合（OpenAlex、Crossref、Semantic Scholar、Europe PMC、PubMed、arXiv）、三页分页扩展、综合调研、期刊范围过滤与次级排序。
- **0.12.0 / 0.11.0**：自动图文问答、PDF 原件与指定图表页模式、消息复制移至下方；修复 Zotero 10 原生 `FilePicker` 调用。
- **0.10.1 / 0.10.0**：以当前论文为上下文的对话流、本地 BM25 证据检索、SSE 流式输出与单轮选区引用。
- **0.9.0**：划词翻译、问答、精读与导图整合进 Zotero 原生条目栏；支持 `Alt` 追加选段、小牛翻译与 LibreTranslate。
- **0.8.2 / 0.8.1**：更名为 `知溯 · ScholarRill`（保留历史 ID 与路径兼容）；DOI 种子共引推荐、刊名联想、引文分页、OA 附件可选下载、标签词表归并、精读维度编辑与批量笔记导出；MCP 升级为 `/scholarrill/mcp` 与 `scholarrill_` 前缀并新增未读查询。
- **0.8.0 – 0.1.0**：完成 Apple 风格 Shadow DOM 工作台与阅读器、划词翻译、多轮问答、AI 精读与思维导图、语义规划检索、参考/施引入库预检、追踪收件箱、本地期刊指标列（`journals.sqlite`）、AI 标签预览撤销、模板工作室与只读 MCP 端点原型。
