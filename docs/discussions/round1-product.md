# Round 1 · 产品方案：SQL Toolkit（格式化 + 语法校验）

> 角色：产品/竞品分析 · 状态：待讨论 · 日期：2026-12-30
> 证据来源：参考仓库 `sql-formatter-org/sql-formatter-vscode` master（`package.json` v4.2.7，`src/*.ts`，README）；Open VSX API `/api/-/search`、`/api/{ns}/{name}`（2026-12-30 检索）；npm registry；`sql-formatter` master 文档。
> 本文假设产品/扩展名 **SQL Toolkit**，设置与命令统一前缀 `sqlkit.`（最终 publisher/扩展 ID 待工程发布角色在 Open VSX 占位后回填）。

## 0. 结论摘要

- 参考插件只是 `sql-formatter` 库的"薄壳"：15 个扁平配置、1 条命令、无诊断、无状态栏、无右键菜单、无快捷键；"auto-detect" 实际只读编辑器 languageId，纯 `.sql` 文件永远落到通用 `sql` 方言。
- Open VSX 空档：**离线、零配置、格式化+语法校验一体**的轻量扩展基本不存在（sqlfluff 需本机 Python + CLI；SQLTools 是数据库客户端；其余多为单一格式化器或需联网/AI）。
- 我们定位：**"打开就能格式化，边写就知道错了"** —— 19 方言格式化 + 实时语法诊断 + 状态栏方言指示 + 分组清晰的 24 项配置，纯离线、零外部依赖。
- 最大产品风险是**校验误报**（解析器方言覆盖远小于格式化器）与**默认大小写改写存量代码**；原则：宁漏勿误、校验不阻断格式化、格式化器不支持则明说"跳过"。

## 1. 参考插件拆解（`ReneSaarsoo.sql-formatter-vsc`，Open VSX v4.2.5 / GitHub master v4.2.7）

### 1.1 配置项全量清单（`package.json` → `contributes.configuration`，共 15 项，全部挂在 `SQL-Formatter-VSCode.` 前缀下）

| # | 配置键（真实前缀 `SQL-Formatter-VSCode.`） | 类型 / 默认值 | 枚举 | 说明（原文要点） |
|---|---|---|---|---|
| 1 | `dialect` | string / `auto-detect` | auto-detect, bigquery, db2, db2i, duckdb, hive, mariadb, mysql, n1ql, plsql, postgresql, redshift, singlestoredb, snowflake, spark, sqlite, tidb, trino, transactsql, sql | 20 项；带 `enumDescriptions`；默认靠 VS Code 语言信息，失败退回 `sql` |
| 2 | `ignoreTabSettings` | boolean / `false` | – | 是否忽略编辑器 `tabSize`/`insertSpaces` |
| 3 | `tabSizeOverride` | number / `2`（min 1） | – | 仅 #2 为 true 时生效 |
| 4 | `insertSpacesOverride` | boolean / `true` | – | 仅 #2 为 true 时生效 |
| 5 | `keywordCase` | string / `preserve` | preserve, upper, lower | 关键字大小写 |
| 6 | `dataTypeCase` | string / `preserve` | preserve, upper, lower | 数据类型大小写 |
| 7 | `functionCase` | string / `preserve` | preserve, upper, lower | 函数名大小写 |
| 8 | `identifierCase` | string / `preserve` | preserve, upper, lower | 标识符大小写（experimental） |
| 9 | `indentStyle` | string / `standard` | standard, tabularLeft, tabularRight | 上游库已标 **DEPRECATED**（tabular 固定 10 空格、忽略 tabWidth） |
| 10 | `logicalOperatorNewline` | string / `before` | before, after | AND/OR 前或后换行 |
| 11 | `expressionWidth` | integer / `50`（min 0） | – | 括号表达式折行宽度 |
| 12 | `linesBetweenQueries` | integer / `1`（min 0） | – | 语句间空行数 |
| 13 | `denseOperators` | boolean / `false` | – | 运算符两侧去空格 |
| 14 | `newlineBeforeSemicolon` | boolean / `false` | – | 分号单独成行 |
| 15 | `paramTypes` | object / 无默认、**无 schema、无描述** | – | 仅能在 settings.json 手写（`positional`/`numbered`/`named`/`quoted`/`custom`） |

依据：`package.json`（master）`contributes.configuration.properties`；`src/config.ts` 逐一 `extensionSettings.get(...)` 透传给 `sql-formatter.format()`。

### 1.2 命名风格与实现事实

- **前缀风格混搭**：设置前缀 `SQL-Formatter-VSCode`（大写+连字符），扩展名 `sql-formatter-vsc`，命令 ID `sql-formatter-vscode.format-selection`，显示名 `SQL Formatter VSCode`，四处不一致；且 `SQL-Formatter-VSCode` 不是合法的小写点分命名惯例。
- **命令仅 1 条**：`sql-formatter-vscode.format-selection`（title `Format Selection (SQL Formatter VSCode)`，shortTitle `Format SQL`）；`package.json` 无 `menus`、无 `keybindings`、无 `configurationDefaults`。
- **格式化入口**：`src/extension.ts` 遍历 `src/sqlDialects.ts`（10 个 languageId：`sql, plsql, mysql, postgres, hql, hive-sql, snowflake, snowflake-sql, sql-bigquery, sqlite`）逐个 `registerDocumentFormattingEditProvider`；**只注册整文档 provider，没有 `DocumentRangeFormattingEditProvider`**，所以编辑器"格式化选定内容"不可用，选区只能靠那条命令（先手工选中，逐个 selection 替换，无默认快捷键）。
- **选区命令**：`src/formatSelection.ts` 用 `editor.selections` 逐个 `replace(sel, format(doc.getText(sel)))`；空选区时为空操作。配置读取用 `getConfiguration('SQL-Formatter-VSCode')`（不传 uri，不吃语言级覆盖）。
- **auto-detect 名不副实**：`createConfig` 中 `dialect === 'auto-detect'` 时取 `detectedDialect`，其值在 provider 构造时由 languageId 静态映射（不在映射表 → `sql`）。`transactsql`/`tidb`/`duckdb` 等不在映射表，纯 `.sql` 文件永远是通用 `sql`。
- **错误处理**：`SqlFormattingProvider` 捕获异常后 `showErrorMessage('Unable to format SQL:\n' + e)` 并返回 `[]`（文档不被改）；**没有诊断、状态栏、输出通道、日志**。
- **激活**：`activationEvents: ["onStartupFinished"]`（常驻启动即激活）；仅贡献 `sql` 语言（`.sql`、`.q`），与内置 `vscode.sql` 同 id 并存。
- 上架信息：Open VSX `Formatters, Other`，27 个关键词（全是方言名+formatter+prettier），带图标、含 `browser` 入口（`__web_extension`），下载 12,305（对比 `vscode.sql` 342,294、`mtxr.sqltools` 1,174,455、`sqlfluff.vscode-sqlfluff` 39,832）。

### 1.3 限制与不足（用户视角）

| 不足 | 依据 | 用户后果 |
|---|---|---|
| 无语法校验/诊断 | 全部 `src/*.ts` 无 `DiagnosticCollection`；库本身只做 token 化排版，非法 SQL 也可能被"格式化成功" | 拼错关键字、漏逗号、括号不配对无人提醒 |
| auto 方言实际失效 | 映射表仅 10 项且只认 languageId | T-SQL/MySQL 用户在 `.sql` 里必须手动设 `dialect`，否则格式错乱 |
| 无默认格式化器声明 | 未设 `configurationDefaults["[sql]"]` | 同时装了其他 SQL 格式化器时要手动选默认 |
| 格式化失败只弹 error，无定位 | `showErrorMessage(e)` 无行列号，无输出通道 | 长文件排错困难 |
| 配置平铺、无分组、无语言覆盖 | 15 项同一层级；`getConfiguration` 不传 scope；依赖三方 languageId 扩展 | `[sql]` 语言级覆盖不生效；`paramTypes` 无法在设置 UI 中编辑 |
| 缩进配置绕 | 3 个设置表达"跟随编辑器/自定义" | 认知成本高 |
| 暴露已废弃选项 | 库文档 `indentStyle (DEPRECATED!)` | 用户选了 tabular 却发现 tabWidth 失效 |
| 无右键菜单、无快捷键、无状态栏 | `package.json` 无 `menus/keybindings`；源码无 statusBar | 发现性差：很多用户不知道有"格式化选区" |
| 无保存时格式化自有开关 | 只能改全局 `editor.formatOnSave` | 只想对 SQL 生效时配置麻烦 |
| 选区能力仅命令 | 未注册 RangeFormattingProvider | Ctrl+K Ctrl+F 不可用；空选区无提示 |

## 2. Open VSX 相邻扩展与我们的定位

| 扩展（Open VSX） | 下载 | 能力 | 空档/局限 |
|---|---|---|---|
| `ReneSaarsoo.sql-formatter-vsc` | 12,305 | 19 方言格式化 | 见 §1.3：无校验、auto 失效、无 UI 入口、14 天前才更新到 4.2.5（master 4.2.7） |
| `sqlfluff.vscode-sqlfluff` | 39,832 | lint + fix + format、诊断严重级别、按规则排除、dbt 集成、项目级 lint | **强依赖本机 Python `sqlfluff`**（`executablePath`/python 环境），首次使用门槛高；不格式化未知方言；`Other` 单分类；无零配置开箱体验 |
| `mtxr.sqltools` | 1,174,455 | 数据库客户端（连接/执行/补全），35 条命令、37 项配置，含 `sqltools.formatSql` | 重：需建连接；格式化只是附属（`formatLanguages/format` 两个配置），不是 SQL 文件级 formatter，无语法校验 |
| `GuTheSoftware.sqlinform` | 95,555 | 商业 SQL 格式化器（26.x 版本号），高级排版 | 闭源商业授权，免费版受限；无语法校验/诊断卖点 |
| `nifty.nifty-sql` | 1,687 | 20 方言 + dbt/Jinja 模板、团队设置 | 无语法校验、无诊断；体量小 |
| `vatsalgandhi93.sql-dialect-formatter` | 2,654 | 多方言 + auto-detect | 单一格式化，无校验/无诊断 |
| `zovo.zovo-sql-formatter` | 2,977 | 离线、保留 `$$`/`DELIMITER`/`N'...'`/`[names]` | 强调"不改变代码"，是格式化器不是校验器 |
| `ppreeper.rusq-sql` / `nagi-sql.nagi-sql` | 1,050 / 951 | LSP 式 lint+format / SQL Language Server | 极早期（0.1.x / 0.4.0），规则覆盖未知，生态未验证 |
| `zecro.sql-format-desk` / `blznworks.tsql-tools` | 689 / 511 | 方言感知格式化 / T-SQL 风险规则 lint | 单点功能，无"格式化+校验"闭环 |
| `vscode.sql`（内置） | 342,294 | 纯语法高亮、括号匹配 | 无格式化、无校验 |

**空档结论**：①"格式化 + 校验"一体的轻量离线扩展几乎空白（sqlfluff 占位但有 Python 门槛；rusq/nagi 太早期）；②主流格式化器都不做状态栏/问题面板/方言可见性；③没有一家把"方言自动识别 + 一键切换 + 校验能力透明度"做成体验。**我们的定位：零配置、纯离线、格式化与校验一体的 SQL 编辑助手**——比 sql-formatter-vscode 多"校验+入口+方言识别"，比 sqlfluff 少"环境依赖"，比 SQLTools 轻"无需连接数据库"。

## 3. 功能清单（MVP vs 后续）与语法校验体验

### 3.1 功能清单

| 模块 | 功能 | 版本 | 取舍理由 |
|---|---|---|---|
| 格式化 | 格式化文档（19 方言，全部注册 DocumentFormattingEditProvider） | MVP | 对齐参考并补齐 `transactsql` 等语言映射 |
| 格式化 | 格式化选区/多选区（注册 `DocumentRangeFormattingEditProvider`，支持内置 Ctrl+K Ctrl+F） | MVP | 参考缺失的显式短板；成本低 |
| 格式化 | 格式化光标所在语句（按 `;`/空行切分，无需先选中） | MVP | 多语句脚本高频场景 |
| 格式化 | 保存时自动格式化（自有开关，不改全局） | MVP | 零配置可用性的关键 |
| 格式化 | 格式化前语法预检 + 不破坏文档（异常→空 edits + 输出通道定位） | MVP | 避免"越格越乱"，但不阻断（见 D2） |
| 格式化 | 格式化 Diff 预览 / 大改动确认 | v0.2 | 降低默认大小写改写的心理门槛 |
| 格式化 | `DELIMITER`、存储过程体、`$$` 保留增强；tabular 风格 | v0.3 | 上游限制，先文档说明 |
| 方言 | auto 识别（内容特征 → 语言 ID → 通用 sql）+ 状态栏常显 + QuickPick 一键切换 | MVP | 直接打参考"auto 失效"痛点 |
| 方言 | 按语言/工作区覆盖、`.sqlkitrc.json` 项目配置与团队预设 | v0.2 | 先避免双配置源（见 D5） |
| 校验 | 实时语法诊断 + 保存时校验 + 手动校验；问题面板；状态栏状态；输出通道 | MVP | 核心差异化 |
| 校验 | 校验能力矩阵与"跳过"降级（不支持的方言不报错） | MVP | 误报是信任杀手（见 D3） |
| 校验 | 代码修复（切换方言重校验、补全括号/补 `;`）、hover 关键字文档 | v0.2 | 依赖解析器能力，先不做承诺 |
| 校验 | 风格规则（关键字一致性、`SELECT *`、笛卡尔积、未使用别名） | v0.2–v0.3 | 需要规则引擎，且与格式化职责分离 |
| 界面 | 状态栏（方言 + ✓/✗ 计数 + 跳过态），点击出 QuickPick（切换方言/重新校验/打开问题/打开设置） | MVP | 低成本高感知 |
| 界面 | 文档大纲（语句级 Symbol） | v0.2（MVP 拉伸项） | 取决于解析器能否给出稳定语句边界（见 §3.2） |
| 嵌入 | Markdown/字符串内嵌 SQL 格式化（`embeddedLanguages`） | v0.3 | 需求真实但复杂度高 |
| 国际化 | 中英双语 UI 文案（`package.nls.json` + `nls.zh-cn.json`）与 README | MVP | Open VSX 中英文用户各半 |

**明确不做**：联网/遥测/AI 建议、数据库连接与查询执行、完整语言服务器（补全/跳转）、依赖本机 Python 或外部 CLI。理由：保持"离线、零依赖、轻"的定位与审核/信任成本最低。

### 3.2 语法校验给用户的体验（结论：诊断为主，状态栏常驻，问题面板承接，大纲降级，不弹窗打扰）

| 通道 | 设计 | 触发/时机 | 备注 |
|---|---|---|---|
| 编辑器波浪线（Diagnostics） | 仅确定性的语法错误报 `Error`（红色波浪线，范围精确到出错 token，至少覆盖到该语句末尾）；消息本地化，如"语法错误：在 `FROM` 之前缺少表名"；`source = "SQL Toolkit"`，`code = "syntax"` | onType（防抖 300ms）/ onSave / 手动 | 不做整文件涂抹式报错；同一错误不重复叠加 |
| 状态栏（左下，语言选择器旁） | `SQL ✓ PostgreSQL`（识别成功且无错）/ `SQL ✗ 2 PostgreSQL`（错误色）/ `SQL ⊘ 校验暂不支持 (MySQL)`（灰色，仅格式化）/ `SQL ? 方言未识别` | 实时 | 点击 → QuickPick：切换方言（写 workspace 设置或仅本次）、重新校验、打开问题面板、打开设置 |
| 问题面板（Problems） | 按文件聚合、按行号定位；每条带 `code`；手动校验结束用 `setDiagnostics` 一次性发布 | 实时/手动 | 不主动弹 notification；仅手动校验时给一条 `showInformationMessage` 摘要（"发现 3 处语法错误"带"查看问题"按钮） |
| 输出通道 "SQL Toolkit" | 方言判定依据（命中哪个特征）、解析器原始报错、耗时、跳过原因 | 每次校验 | 面向排查，不打扰主界面 |
| 文档大纲（Outline） | 仅在解析器稳定产出语句边界时，将每条语句作为 Symbol（首行摘要 + 行列范围） | 保存/切换文档 | v0.2；若解析器无法稳定给出 → 宁可不做，不做"假大纲" |
| 通知 | 仅三类：手动校验摘要、格式化失败（附"查看输出"）、首次进入不支持的方言（一次性、可"不再提示"） | 事件 | 禁止 onType 弹窗 |
| 快速修复（v0.2） | 当错误疑因方言不匹配：`切换为 <候选方言> 并重新校验`；`格式化当前语句` | 光标处 | 与诊断 code 关联 |

## 4. 配置项设计（`sqlkit.` 前缀，4 组、24 项；全部热生效，**无需重启窗口**）

作用域约定：方言/格式化/校验组 `scope: language-overridable`（支持 `"[sql]": { "sqlkit.format.keywordCase": "lower" }` 语言级覆盖）；界面组 `scope: window`。`requiresRestart`：全部为**否**（监听 `onDidChangeConfiguration`，变更即取消在途校验并重算）。

| 配置项 | 类型 | 默认值 | 枚举 / 范围 | 分组 | 语言覆盖 | 说明 |
|---|---|---|---|---|---|---|
| `sqlkit.dialect` | string | `auto` | `auto` + 19 方言：bigquery, db2, db2i, duckdb, hive, mariadb, mysql, n1ql, plsql, postgresql, redshift, singlestoredb, snowflake, spark, sqlite, tidb, transactsql, trino, sql | 方言 | 是 | 主方言开关；每个枚举带 `enumDescriptions` 中文说明 |
| `sqlkit.dialect.autoDetect` | boolean | `true` | – | 方言 | 是 | `auto` 时：内容特征（`LIMIT`、`TOP`、`ILIKE`、`QUALIFY`、`:name`、`#temp`、`$1` 等）→ languageId → 通用 `sql`；关闭后仅按 languageId |
| `sqlkit.dialect.statusBar` | boolean | `true` | – | 界面 | 否 | 状态栏显示方言与校验状态 |
| `sqlkit.format.enable` | boolean | `true` | – | 格式化 | 是 | 关闭后不注册格式化 provider，把 `.sql` 让给其他格式化器 |
| `sqlkit.format.onSave` | boolean | `false` | – | 格式化 | 是 | 保存时自动格式化（等价于仅对本扩展生效的 `editor.formatOnSave`） |
| `sqlkit.format.keywordCase` | string | `upper` | preserve / upper / lower | 格式化 | 是 | 关键字大小写（默认 `upper`，见 D1） |
| `sqlkit.format.dataTypeCase` | string | `upper` | preserve / upper / lower | 格式化 | 是 | 数据类型 |
| `sqlkit.format.functionCase` | string | `preserve` | preserve / upper / lower | 格式化 | 是 | 函数名 |
| `sqlkit.format.identifierCase` | string | `preserve` | preserve / upper / lower | 格式化 | 是 | 标识符；描述标注"实验性，可能影响大小写敏感对象名" |
| `sqlkit.format.indentMode` | string | `editor` | editor / spaces / tabs | 格式化 | 是 | `editor` 跟随编辑器 tabSize/insertSpaces；其余用 `indentSize`（替代参考的 3 个缩进设置） |
| `sqlkit.format.indentSize` | integer | `2` | 1–8 | 格式化 | 是 | `indentMode` 为 spaces/tabs 时生效 |
| `sqlkit.format.expressionWidth` | integer | `50` | 0–500 | 格式化 | 是 | 括号表达式折行阈值 |
| `sqlkit.format.linesBetweenQueries` | integer | `1` | 0–10 | 格式化 | 是 | 语句间空行数 |
| `sqlkit.format.logicalOperatorNewline` | string | `before` | before / after | 格式化 | 是 | AND/OR 换行位置 |
| `sqlkit.format.denseOperators` | boolean | `false` | – | 格式化 | 是 | 运算符去空格 |
| `sqlkit.format.newlineBeforeSemicolon` | boolean | `false` | – | 格式化 | 是 | 分号独占一行 |
| `sqlkit.format.paramTypes` | object | `{}` | 结构：`positional`(bool), `numbered`(`? : $`[]), `named`(`: @ $`[]), `quoted`(同), `custom`(`{regex,key?}`[]) | 格式化 | 是 | 模板/预编译占位符；带 schema+`markdownDescription` 示例；**同一份配置复用于校验器**（校验时占位符不再误报） |
| `sqlkit.lint.enable` | boolean | `true` | – | 校验 | 是 | 诊断总开关 |
| `sqlkit.lint.run` | string | `onType` | onType / onSave / manual | 校验 | 是 | 校验触发时机 |
| `sqlkit.lint.delay` | integer | `300` | 0–2000 | 校验 | 是 | `onType` 防抖毫秒 |
| `sqlkit.lint.severity` | string | `error` | error / warning / information | 校验 | 是 | 语法错误诊断级别 |
| `sqlkit.lint.maxDiagnostics` | integer | `50` | 1–200 | 校验 | 是 | 单文件上限，超出提示"截断" |
| `sqlkit.lint.maxFileSizeKB` | integer | `512` | 16–8192 | 校验 | 是 | 超大文件跳过校验（性能保护） |
| `sqlkit.lint.unsupportedDialect` | string | `skip` | skip / warn | 校验 | 是 | 当前方言无校验器时：静默跳过（状态栏仍显示）或首次一次性提示 |

**兼容/迁移说明**：不暴露上游已废弃的 `indentStyle`（tabularLeft/Right 与 tabWidth 冲突且官方承认"未打磨"），README 的 "Migrating from SQL Formatter VSCode" 小节给出 15→24 的映射表（如 `ignoreTabSettings+tabSizeOverride+insertSpacesOverride` → `indentMode+indentSize`）。不设全局/顶层未分组键，所有键二级分组，设置页可折叠。

## 5. 命令、快捷键、右键菜单与配置入口

| 命令 ID | 标题（zh-CN / en） | 默认快捷键（Win/Linux · macOS） | 右键菜单 | 其他入口 |
|---|---|---|---|---|
| `sqlkit.formatDocument` | SQL: 格式化文档 / SQL: Format Document | `Shift+Alt+F` · `Shift+Option+F`（复用内置 `editor.action.formatDocument`，when: `editorLangId == sql && editorHasDocumentFormattingProvider`） | 编辑器 → `1_modification` | 命令面板、保存时格式化 |
| `sqlkit.formatSelection` | SQL: 格式化选区 / SQL: Format Selection | `Ctrl+K Ctrl+F` · `Cmd+K Cmd+F`（内置 `editor.action.formatSelection`，依赖 RangeFormattingProvider） | 编辑器 → `1_modification`（when: `editorHasSelection`） | 命令面板 |
| `sqlkit.formatStatement` | SQL: 格式化光标所在语句 / SQL: Format Current Statement | `Ctrl+Alt+F` · `Ctrl+Option+F`（when: `editorLangId == sql`） | 编辑器 → `1_modification` | 命令面板 |
| `sqlkit.validateDocument` | SQL: 校验当前 SQL 文件 / SQL: Validate Current SQL File | 无默认（建议用户自配 `Ctrl+Alt+V`） | 编辑器 → `1_modification` | 命令面板、状态栏 QuickPick |
| `sqlkit.selectDialect` | SQL: 切换 SQL 方言 / SQL: Select SQL Dialect | 无 | 不进右键（避免菜单膨胀） | 状态栏点击、命令面板（always） |
| `sqlkit.showOutput` | SQL: 显示输出日志 / SQL: Show Output | 无 | – | 状态栏 QuickPick、出错通知按钮 |

- 命令面板 `when`：前四条 `editorLangId == sql`；`selectDialect` 不设限。空选区执行 `formatSelection` 时提示"请先选择要格式化的 SQL，或使用'格式化光标所在语句'"。
- 状态栏 QuickPick 项：`$(sync) 重新校验`、`$(list-tree) 切换方言（当前：PostgreSQL·自动识别）`、`$(warning) 查看问题`、`$(gear) 打开 SQL Toolkit 设置`（`workbench.action.openSettings` + `@ext:` 过滤）。
- 方言切换 QuickPick：置顶 `auto（自动识别）`，其余按字母序、带一句描述；选中后提供"写入工作区设置 / 仅本次会话"二选一（默认写入工作区 `.vscode/settings.json`）。
- 首次使用引导（一次性，不弹窗轰炸）：首次格式化成功后状态栏轻提示"SQL Toolkit：已用 PostgreSQL 方言格式化"（仅首次）。

## 6. Open VSX 商店页面文案要点

| 项 | 方案 |
|---|---|
| 扩展 ID | publisher 需先在 open-vsx.org 用 GitHub 登录创建 namespace 并生成 token；**发布后不可改名**，先占位再开发包信息 |
| displayName | `SQL Toolkit: SQL Formatter & Syntax Validator` |
| description（一句话） | `Offline SQL formatter + real-time syntax validation for 19 dialects. Zero config, works out of the box.` |
| categories | `Formatters`, `Linters`, `Other`（参考只填 `Formatters, Other`；加 `Linters` 抢"sql lint"检索） |
| keywords（15 个以内） | `sql, sql formatter, format sql, sql lint, sql syntax, sql validator, postgresql, mysql, transactsql, bigquery, snowflake, oracle, plsql, sqlite, offline` |
| README 结构（英文为主 `README.md`，中文 `README.zh-CN.md`，顶部互链） | ① 一句话 + 4 个 badge/要点（19 方言 · 实时校验 · 纯离线 · 零配置）→ ② GIF（15s：乱 SQL → 格式化 → 故意删逗号 → 波浪线 + 状态栏变红）→ ③ 特性表（格式化/校验/方言/隐私）→ ④ 30 秒上手（装完按 `Shift+Alt+F`；开启保存格式化）→ ⑤ 方言支持表 + 校验能力矩阵（明确标注哪些方言"仅格式化"）→ ⑥ 配置（按 4 组折叠表）→ ⑦ 命令/快捷键表 → ⑧ 从 SQL Formatter VSCode 迁移 → ⑨ 限制与 FAQ（模板占位符、存储过程、误报反馈）→ ⑩ Roadmap / License |
| 图标 | 128×128 PNG，深色圆角底 + 等宽 `SQL` 字样 + 对勾/光标元素；在 32px 下可辨认；不放细字 |
| 截图（3–4 张，1280×800，暗色为主、1 张亮色） | ① 格式化前后对比；② 语法错误波浪线 + 问题面板 + 状态栏红叉；③ 状态栏 QuickPick 切换方言；④ 设置页 4 组折叠配置 |
| 合规文案 | 显著写明 "No telemetry, no network requests, no external tools"；License MIT；CHANGELOG 保留每次发布说明 |

## 7. 容易忽略的风险与我的立场

| 角色 | 容易忽略的风险 | 我的立场 / 验收要求 |
|---|---|---|
| 格式化引擎 | ① 幂等性（`format(format(x)) == format(x)`）；② 注释、字符串、`$$...$$`、`DELIMITER`、方括号标识符保真；③ CRLF/BOM/末尾换行/多选区原子性（任一选区失败则全部不改）；④ sql-formatter 只做排版**不做语法校验**，不能把"格式化成功"当"语法正确"；⑤ 上游 `indentStyle` 已废弃，暴露会给用户"选了不生效"；⑥ 超大文件耗时需上限 | 以 golden 测试覆盖幂等与保真；格式化异常一律返回空 edits 并写输出通道；不暴露废弃项 |
| 语法校验 | ① 解析器方言覆盖远小于 19（如 node-sql-parser 覆盖 MySQL/PG/SQLite/T-SQL/BigQuery 等，PL/SQL 存储过程、`DELIMITER`、Spark/Hive 弱）；② 模板占位符（`${}`、`{{ }}`、`:name`）若不复用 `paramTypes` 必误报；③ 不完整语句（用户正在输入）onType 频繁报错；④ 诊断位置在格式化后漂移；⑤ parser 许可证：`sql-parser-cst` 为 **GPL-2.0-or-later**，不建议打进 MIT 扩展；优先 Apache-2.0 的 `node-sql-parser` / MIT 的 `pgsql-ast-parser`（仅 PG） | 维护"方言 × 校验能力"矩阵；不支持即"跳过"不报错；占位符与格式化器共用配置；未闭合/未输入完的语句延迟到保存再报；诊断随文档变更/格式化后重算 |
| 工程发布 | ① publisher/扩展 ID/命令 ID 一旦发布不可改；② `onStartupFinished` 常驻激活（参考做法）拖慢启动 → 改 `onLanguage:sql` + `onCommand`；③ `.vscodeignore` 必须排除 `.tmp-formatter-probe/`、`docs/`、测试快照；④ `engines.vscode` 不宜追新（Open VSX 用户含 VSCodium/Theia，建议 `^1.85.0`）；⑤ 不提供 browser 入口要明确写"仅桌面版"；⑥ README 相对图片在 Open VSX 易挂，用绝对 raw URL；⑦ 发布走 `ovsx publish` + CI，token 不入库 | 发布前 checklist 固化；`LICENSE`/`NOTICE` 列全第三方许可；首个版本 0.1.0 不标 preview |

### 可能会争议的 5 个决策点与推荐

| # | 争议点 | 选项 | 推荐 | 理由 |
|---|---|---|---|---|
| D1 | 默认大小写是否"主动改写"参考插件的 `preserve` | A 全 `preserve`（保守，0 改动）/ B 关键字与类型 `upper`，函数/标识符 `preserve` | **B** | 零配置就有"格式化效果"，是差异化第一印象；可用 Undo 撤销、默认不自动保存格式化，并在 README 首屏说明 |
| D2 | 语法错误时是否阻断格式化 | A 阻断（参考行为：报错不改）/ B 解耦（校验只提示，格式化照常；格式化器自身异常才不改） | **B** | 校验器方言覆盖 < 格式化器，阻断会误伤合法 SQL；两件事职责分离，状态栏/通知非阻断提示 |
| D3 | 校验误报 vs 漏报 | A 尽量报（不确定也报 warning）/ B 宁漏勿误（不支持/模板/存储过程 → 跳过，状态栏显示 `⊘`）/ C 仅手动校验 | **B** | 一次误报就会让用户关掉整个 lint；能力矩阵公开透明比"看起来全覆盖"更可信 |
| D4 | 默认方言与默认格式化器是否"抢占" | A auto=内容识别+语言 ID，且不写 `configurationDefaults` / B 写 `[sql].editor.defaultFormatter` 强制抢占 / C auto 默认直接 `postgresql` | **A** | 不抢占避免与 SQLTools/prettier 冲突；仅在多格式化器并存时引导"Format Document With…"；auto 必须真识别内容并常显状态栏 |
| D5 | 配置载体：只做 VS Code 设置还是 MVP 就上 `.sqlkitrc.json` | A MVP 仅设置（4 组、language-overridable），v0.2 再加文件配置 / B 一开始就支持项目配置文件 | **A** | 双配置源会带来优先级/作用域/校验反馈的复杂度；先用设置验证配置项取舍，文件配置按"文件 < 工作区 < 语言覆盖"后再引入 |
