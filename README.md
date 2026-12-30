# SQL Formatter & Validator（SQL 格式化与语法校验）

[![Open VSX](https://img.shields.io/open-vsx/v/ningqiang140624/sql-formatter-validator)](https://open-vsx.org/extension/ningqiang140624/sql-formatter-validator)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

简体中文 | [English](https://github.com/ningqiang140624/VS-Code-SQL-Formatter/blob/main/README.en.md)

**支持 20 种 SQL 方言的离线 SQL 格式化 + 实时语法校验插件——零外部依赖、配置丰富、开箱即用。**

相比 [SQL Formatter VSCode](https://github.com/sql-formatter-org/sql-formatter-vscode)，本插件是它的超集：沿用同一套久经考验的
`sql-formatter` 格式化引擎，并补齐语法诊断、状态栏、真正可用的方言自动识别、选区/当前语句格式化、lint 规则和更丰富的配置。
无遥测、无网络请求、不依赖 Python 或任何外部命令行工具。

## 主要特性

- **格式化文档、选区（支持多光标）与光标所在语句**，也可通过仅对 SQL 生效的开关在保存时自动格式化。
- **20 种方言**：可手动设置 `sqlkit.dialect`，也可根据语言模式、文件扩展名和强内容特征（反引号、`::` 类型转换、
  `[标识符]`、`GO`、`PRAGMA` 等）自动识别。
- **实时校验**：编辑器波浪线 + 问题面板 + 状态栏摘要：
  - 词法检查（未闭合字符串、标识符、块注释、美元符字符串）与括号匹配对所有方言生效；
  - 12 种方言提供解析器级语法校验（2 种完整级别，10 种“告警封顶”级别，见下表）；
  - 确定性 lint 规则：`UPDATE`/`DELETE` 缺少 `WHERE`、`SELECT *`、关键字大小写不一致、超长行、空白问题。
- **代码提示（补全）**：输入即提示关键字、当前方言的函数与数据类型、常用代码片段；自动从当前文档收集表名、别名、CTE 与列名
  （`FROM users u` 之后输入 `u.` 即列出 `users` 的列）。字符串与注释内不会弹出。
- **90 项配置**，分为五组（`sqlkit.dialect.*`、`sqlkit.format.*`、`sqlkit.lint.*`、`sqlkit.completion.*`、`sqlkit.ui.*`），全部热生效，并支持语言级覆盖
  （如 `"[sql]": { ... }`）。其中格式化选项按用途细分为大小写、缩进与对齐、子句级换行与缩进、
  括号/CASE/OVER/INSERT 结构、空白/对齐/注释、指令与输出等类别：
  关键字列对齐（`standard`/`tabularLeft`/`tabularRight`）、`AS` 别名/比较运算符/算术运算符/拼接符对齐、前导逗号、每行项数、逗号与括号空格、
  `WHERE`/`HAVING`/`JOIN ON` 的逐子句换行与 `AND`/`OR` 缩进、布尔括号与 CASE 展开/压缩、INSERT/CREATE TABLE 列表展开、行注释转块注释、
  自定义关键字/函数大小写列表、自定义跳过格式化指令等。
- **格式化预设命令**（`SQL: 应用格式化预设`）一键写入一套风格配置，内置 7 套预设（Standard / Compact / Expanded / Keyword Lowercase / Tabular / Leading Commas / Aligned）。
- **灵活的跳过/抑制机制**：`-- sql-formatter: off/on` 行注释指令、`/* sql-formatter-disable */` 块指令，以及
  `-- sqlkit-disable-line` / `-- sqlkit-disable-next-line` 诊断抑制注释。
- **中英文双语**：命令标题、设置说明通过 `package.nls.json` / `package.nls.en.json` 本地化，界面文案与诊断消息跟随 VS Code 显示语言，**默认中文**（英文界面自动切换为英文）。

## 快速上手

1. 从 Open VSX 安装本扩展（或执行 `code --install-extension sql-formatter-validator-0.2.3.vsix`）。
2. 打开任意 `.sql` 文件，按 `Shift+Alt+F`（macOS 为 `Shift+Option+F`）格式化整篇文档，或运行
   **SQL: 格式化当前语句**（`Ctrl+Alt+F`）只格式化光标所在语句。
3. 开始输入——语法问题会显示为波浪线并出现在问题面板；状态栏显示 `✓ PostgreSQL` 或 `✗ 1 · MySQL`。
   点击状态栏可重新校验、切换方言、打开问题面板或设置。
4. 输入时还会出现代码提示：关键字、函数、数据类型、代码片段，以及当前文档里的表 / 别名 / 列（`FROM users u` 之后输入 `u.` 即列出 `users` 的列）；`Ctrl+Space` 可手动唤出。
5. 可选：开启 `sqlkit.format.onSave`，仅对 SQL 文件在保存时格式化，无需改动全局 `editor.formatOnSave`。

> `sqlkit.format.onSave` 与 VS Code 的 `editor.formatOnSave` 相互独立。同时开启也安全（格式化是幂等的）；只开前者则仅作用于 SQL 文件。

## 命令

| 命令 | 默认快捷键 | 入口 |
| --- | --- | --- |
| SQL: 格式化文档（`sqlkit.formatDocument`） | —（可直接用内置“格式化文档”） | 命令面板、编辑器右键菜单 |
| SQL: 格式化选区（`sqlkit.formatSelection`） | —（可直接用内置“格式化选定内容”） | 命令面板、有选区时的右键菜单 |
| SQL: 格式化当前语句（`sqlkit.formatStatement`） | `Ctrl+Alt+F` | 命令面板、编辑器右键菜单 |
| SQL: 校验当前 SQL 文件（`sqlkit.validateDocument`） | — | 命令面板、右键菜单、状态栏菜单 |
| SQL: 选择 SQL 方言（`sqlkit.selectDialect`） | — | 命令面板、状态栏菜单 |
| SQL: 应用格式化预设（`sqlkit.applyPreset`） | — | 命令面板 |
| SQL: 显示输出日志（`sqlkit.showOutput`） | — | 命令面板、状态栏菜单 |

内置的**格式化文档**（`Shift+Alt+F`）与**格式化选定内容**（`Ctrl+K Ctrl+F`）会自动调用本插件，因为本插件注册了整文档与选区格式化
Provider。本插件**不会**覆盖 `editor.defaultFormatter`；如果你同时安装了其他 SQL 格式化器，请用“格式化文档时使用...”自行选择。

## 支持方言与校验分级

格式化基于 `sql-formatter@15.10.1`；校验基于 `node-sql-parser@5.4.0` 的分方言构建 + 内置词法扫描器。
“部分”表示解析错误**最高只报 Warning**（这些方言的解析器存在已知盲点）；“词法 + lint”表示只做词法扫描、括号匹配、lint 规则与白名单放行。

| 方言（`sqlkit.dialect`） | 格式化 | 校验级别 | 解析器 / 说明 |
| --- | --- | --- | --- |
| `mysql` | 支持 | **完整** | MySQL 构建；解析错误级别跟随 `sqlkit.lint.severity`（默认 `error`） |
| `postgresql` | 支持 | **完整** | PostgreSQL 构建；支持 `::`、`$1`、`ON CONFLICT`、CTE、窗口函数 |
| `mariadb` | 支持 | 部分 | MariaDB 构建 |
| `tidb` | 支持 | 部分 | MySQL 构建 |
| `singlestoredb` | 支持 | 部分 | MySQL 构建 |
| `sqlite` | 支持 | 部分 | SQLite 构建；`PRAGMA`/`VACUUM`/`ATTACH` 等走白名单 |
| `transactsql` | 支持 | 部分 | TransactSQL 构建；支持 `GO` 批处理与 `BEGIN...END` 分块，部分工具语句白名单放行 |
| `bigquery` | 支持 | 部分 | BigQuery 构建 |
| `db2`、`db2i` | 支持 | 部分 | Db2 构建 |
| `trino` | 支持 | 部分 | Trino 构建（同时适用于 Presto） |
| `redshift` | 支持 | 部分 | 使用 PostgreSQL 构建（`QUALIFY` 等 Redshift 专有语法可能告警） |
| `sql` | 支持 | 词法 + lint | 通用 SQL 兜底；不启用解析器（避免未知方言误报） |
| `snowflake` | 支持 | 词法 + lint | — |
| `duckdb`、`hive`、`spark` | 支持 | 词法 + lint | — |
| `plsql`、`n1ql`、`clickhouse` | 支持 | 词法 + lint | `clickhouse` 格式化为实验性，超大文件较慢 |

**识别顺序**（`sqlkit.dialect = "auto"`）：显式设置 → 编辑器语言模式 → 文件扩展名（`.pgsql`、`.psql`、`.tsql`、`.plsql`、
`.sqlite`、`.bq` 等）→ 强内容特征 → 通用 `sql`。最终方言与识别依据会显示在状态栏悬停提示中，并写入输出面板（`SQL Formatter & Validator`）。

## 配置项

全部配置位于 `sqlkit` 命名空间下。方言 / 格式化 / 校验 / 代码提示配置均为 `language-overridable`（例如
`"[mysql]": { "sqlkit.format.keywordCase": "lower" }`）；所有配置热生效，无需重载窗口。

### 方言

| 配置项 | 默认值 | 可选值 | 说明 |
| --- | --- | --- | --- |
| `sqlkit.dialect` | `auto` | `auto` + 20 种方言 | 格式化与校验使用的 SQL 方言。 |
| `sqlkit.dialect.autoDetect` | `true` | 布尔 | `auto` 时是否根据内容特征（反引号、`::`、`[标识符]`、`GO`、`PRAGMA` 等）辅助判断。 |

### 格式化

格式化选项按用途分为基础与大小写、缩进与对齐、换行/逗号与空格、子句级布局、括号/CASE/OVER/INSERT 结构、空白/对齐/注释与指令输出等类别。所有风格选项的默认值均保持原有输出不变；风格预设见本节末尾。

#### 基础与大小写

| 配置项 | 默认值 | 可选值 | 说明 |
| --- | --- | --- | --- |
| `sqlkit.format.enable` | `true` | 布尔 | 是否启用内置格式化器。 |
| `sqlkit.format.onSave` | `false` | 布尔 | 保存时自动格式化 SQL 文件（仅对 SQL 生效）。 |
| `sqlkit.format.keywordCase` | `upper` | `preserve` / `upper` / `lower` | 关键字大小写（`SELECT`、`FROM` 等）。 |
| `sqlkit.format.dataTypeCase` | `upper` | `preserve` / `upper` / `lower` | 数据类型大小写（`INT`、`VARCHAR` 等）。 |
| `sqlkit.format.functionCase` | `preserve` | `preserve` / `upper` / `lower` | 函数名大小写（`COUNT`、`NOW` 等）。 |
| `sqlkit.format.identifierCase` | `preserve` | `preserve` / `upper` / `lower` | 未加引号标识符的大小写（实验性）。 |
| `sqlkit.format.customKeywords` | `[]` | 字符串数组 | 自定义关键字：列表中的词按 `keywordCase` 统一大小写（方言关键字表之外的关键字）；字符串与注释内不处理。 |
| `sqlkit.format.customFunctions` | `[]` | 字符串数组 | 自定义函数名：列表中的词按 `functionCase` 统一大小写（方言函数表之外的函数）；字符串与注释内不处理。 |

#### 缩进与对齐

| 配置项 | 默认值 | 可选值 | 说明 |
| --- | --- | --- | --- |
| `sqlkit.format.indentMode` | `editor` | `editor` / `spaces` / `tabs` | `editor` 跟随编辑器 Tab Size / Insert Spaces；`spaces`/`tabs` 使用 `indentSize`。 |
| `sqlkit.format.indentSize` | `2` | 1–8 | `spaces`/`tabs` 模式下的缩进宽度。 |
| `sqlkit.format.indentStyle` | `standard` | `standard` / `tabularLeft` / `tabularRight` | 关键字对齐风格；`tabular*` 把关键字排成固定 10 列的左/右对齐列（固定列宽、忽略 `indentSize`）。 |
| `sqlkit.format.indentLogicalOperators` | `false` | 布尔 | 把行首 `AND` / `OR` 再缩进一级（仅 `standard` 风格生效）。 |
| `sqlkit.format.alignAliases` | `false` | 布尔 | 对齐连续行行尾的 `AS 别名`（只处理括号外的 `AS`）。 |
| `sqlkit.format.aliasPosition` | `0` | 0–300 | `alignAliases` 的 `AS` 固定对齐列（1 起始）；`0` 为按同组最长表达式动态对齐。 |
| `sqlkit.format.alignEquals` | `false` | 布尔 | 对齐连续行括号外的首个比较运算符（`= <> != >= <= > <`）。 |
| `sqlkit.format.alignComments` | `false` | 布尔 | 对齐连续行行尾的 `--` / `#` 行注释。 |
| `sqlkit.format.alignCommas` | `false` | 布尔 | 对齐连续多行行尾的逗号（`commaStyle = trailing` 时生效）。 |

#### 换行、逗号与空格

| 配置项 | 默认值 | 可选值 | 说明 |
| --- | --- | --- | --- |
| `sqlkit.format.expressionWidth` | `50` | 1–500 | 括号表达式折行宽度阈值。 |
| `sqlkit.format.linesBetweenQueries` | `1` | 0–10 | 语句之间的空行数。 |
| `sqlkit.format.logicalOperatorNewline` | `before` | `before` / `after` | `AND`/`OR` 放在换行后的行首还是上一行行尾。 |
| `sqlkit.format.denseOperators` | `false` | 布尔 | 去掉运算符两侧空格（`a + b` → `a+b`）。 |
| `sqlkit.format.newlineBeforeSemicolon` | `false` | 布尔 | 分号独占一行。 |
| `sqlkit.format.commaStyle` | `trailing` | `trailing` / `leading` | 多行列表的逗号位置：行尾逗号，或前导逗号（移到下一行行首）。 |
| `sqlkit.format.commasPerLine` | `1` | 1–10 | 逗号列表每行合并的项数（仅 `trailing` + `standard` 生效）。 |
| `sqlkit.format.commaSpacing` | `after` | `after` / `none` / `before` / `around` | 同一行逗号两侧空格：`a, b` / `a,b` / `a ,b` / `a , b`。 |
| `sqlkit.format.newlineBeforeLineComment` | `false` | 布尔 | 把跟在代码后的行注释移到单独一行（同缩进）。 |

#### 子句级布局

| 配置项 | 默认值 | 可选值 | 说明 |
| --- | --- | --- | --- |
| `sqlkit.format.newlineAfterFrom` | `true` | 布尔 | `FROM` 后换行显示源表；关闭后首张表与 `FROM` 同行（`FROM t`）。 |
| `sqlkit.format.newlineAfterWhere` | `true` | 布尔 | `WHERE` 后换行显示条件；关闭后首个条件与 `WHERE` 同行（`WHERE a = 1`）。 |
| `sqlkit.format.newlineAfterHaving` | `true` | 布尔 | `HAVING` 后换行；关闭后首个条件与 `HAVING` 同行。 |
| `sqlkit.format.stackGroupByList` | `true` | 布尔 | `GROUP BY` 每项独占一行；关闭后合并为 `GROUP BY a, b`。 |
| `sqlkit.format.stackOrderByList` | `true` | 布尔 | `ORDER BY` 每项独占一行；关闭后合并为一行。 |
| `sqlkit.format.blankLineAroundSetOperators` | `false` | 布尔 | 在独占一行的 `UNION` / `EXCEPT` / `INTERSECT` 前后各留一个空行。 |
| `sqlkit.format.indentWhereLogicalOperators` | `false` | 布尔 | `WHERE` 顶层 `AND` / `OR` 续行再缩进一级（括号内与 CASE 内不加）。 |
| `sqlkit.format.indentHavingLogicalOperators` | `false` | 布尔 | `HAVING` 顶层 `AND` / `OR` 续行再缩进一级。 |
| `sqlkit.format.indentJoinOnLogicalOperators` | `false` | 布尔 | `JOIN ... ON` 条件的顶层 `AND` / `OR` 续行再缩进一级。 |
| `sqlkit.format.newlineBeforeJoinOn` | `false` | 布尔 | 把 `ON` 条件从 `JOIN` 行拆到下一行（缩进一级），其后的 `AND` / `OR` 同步对齐。 |
| `sqlkit.format.newlineAfterJoinOn` | `false` | 布尔 | `ON` 留在 `JOIN` 行尾，条件移到下一行（缩进一级）。 |
| `sqlkit.format.alignJoinOnLogicalOperators` | `false` | 布尔 | 把 `JOIN ON` 条件的 `AND` / `OR` 对齐到 `ON` 关键字所在列（Tab 缩进时忽略）。 |

#### 括号、CASE、OVER 与 INSERT / DDL 结构

| 配置项 | 默认值 | 可选值 | 说明 |
| --- | --- | --- | --- |
| `sqlkit.format.conditionBracketStyle` | `auto` | `auto` / `expand` / `stacked` | 布尔分组括号（如 `AND (b = 2 OR c = 3)`）的展开方式：`expand` 让 `(` 留行尾、条件缩进、`)` 回锚点缩进；`stacked` 让 `(` 另起一行并多缩进一级。 |
| `sqlkit.format.caseCompactWidth` | `0` | 0–200 | `CASE ... END` 压平后长度不超过此值时合并为单行；`0` 关闭。 |
| `sqlkit.format.caseWhenNewlineAfter` | `false` | 布尔 | `WHEN` 后换行，条件再缩进一级。 |
| `sqlkit.format.caseThenNewlineBefore` | `false` | 布尔 | `THEN` 前换行并与 `WHEN` / `ELSE` 对齐。 |
| `sqlkit.format.caseThenNewlineAfter` | `false` | 布尔 | `THEN` 后换行，结果再缩进一级。 |
| `sqlkit.format.caseElseNewlineAfter` | `false` | 布尔 | `ELSE` 后换行，结果再缩进一级。 |
| `sqlkit.format.caseKeywordNewline` | `false` | 布尔 | `CASE` 不在行首时（如 `a + CASE`）在其前换行并整体平移对齐。 |
| `sqlkit.format.insertItemsPerLine` | `0` | 0–10 | 展开 INSERT 列清单与 `VALUES` 元组，每行显示 N 项；`0` 关闭。 |
| `sqlkit.format.singleLineInsert` | `false` | 布尔 | 把单行 `VALUES` 的 `INSERT` 语句合并为一行（如 `INSERT IGNORE INTO t (a, b) VALUES (1, 'x');`）；含多个元组、注释或 `INSERT ... SELECT` 时跳过。 |
| `sqlkit.format.expandCreateTable` | `false` | 布尔 | 强制展开 `CREATE TABLE` 列清单，每列一行（即使原本可压在一行）。 |
| `sqlkit.format.overBracketNewlineBefore` | `false` | 布尔 | 把 `OVER` 的 `(` 另起一行，窗口定义整体缩进一级。 |

#### 空白、对齐、注释与缩进平移

| 配置项 | 默认值 | 可选值 | 说明 |
| --- | --- | --- | --- |
| `sqlkit.format.bracketSpacing` | `none` | `none` / `noAround` / `oneInside` / `oneOutside` / `oneAround` | 圆括号空格风格：`count( a, b )` / `count (a, b)` / `count ( a, b )` / `IN(1, 2)`。 |
| `sqlkit.format.emptyLines` | `all` | `all` / `one` / `none` | 结果中空行处理：保留 / 连续空行压成一个 / 全部删除。 |
| `sqlkit.format.smallStatementWidth` | `0` | 0–500 | 展开后拼成单行长度小于此值的简单语句合并为一行；`0` 关闭。 |
| `sqlkit.format.doubleNewlineAfterSemicolon` | `false` | 布尔 | 语句结束符后保证一个空行（即使 `linesBetweenQueries` 为 0）。 |
| `sqlkit.format.alignOperators` | `false` | 布尔 | 对齐连续同缩进行内首个算术运算符（`+ - * / %`，排除一元号与 `SELECT *`）。 |
| `sqlkit.format.alignConcat` | `false` | 布尔 | 对齐连续同缩进行内首个 `\|\|` 拼接符。 |
| `sqlkit.format.newlineBeforeConcat` | `false` | 布尔 | 在 `\|\|` 前换行，续行缩进一级。 |
| `sqlkit.format.newlineAfterConcat` | `false` | 布尔 | 在 `\|\|` 后换行，续行缩进一级。 |
| `sqlkit.format.blockCommentNewline` | `false` | 布尔 | 把块注释与代码拆到不同行（跳过 `/*+` 提示与多行块注释）。 |
| `sqlkit.format.convertLineComments` | `false` | 布尔 | 把 `--` / `#` 行注释转换为 `/* ... */` 块注释；内容不变，跳过指令注释与含 `*/` 的注释。 |
| `sqlkit.format.initialIndent` | `0` | 0–40 | 整篇文档格式化后每行统一右移的空格数（仅文档级格式化生效）。 |
| `sqlkit.format.keepFirstLineIndent` | `false` | 布尔 | 以原文首个非空行的缩进作为整篇平移量（优先于 `initialIndent`）。 |

#### 指令与输出

| 配置项 | 默认值 | 可选值 | 说明 |
| --- | --- | --- | --- |
| `sqlkit.format.paramTypes` | `{}` | 对象 | 模板/预编译占位符语法（`positional`、`numbered`、`named`、`quoted`、`custom[{regex,key}]`）；留空使用方言默认值。 |
| `sqlkit.format.ignoreDirectives` | `true` | 布尔 | 是否识别行注释跳过指令（默认 `-- sql-formatter: off/on`，可用 `noFormatStart` / `noFormatEnd` 自定义）。 |
| `sqlkit.format.noFormatStart` | `sql-formatter: off` | 字符串 | 自定义“跳过格式化”起始行注释文本（写在 `-- ` 之后，如 `FORMAT_OFF`）。 |
| `sqlkit.format.noFormatEnd` | `sql-formatter: on` | 字符串 | 自定义“跳过格式化”结束行注释文本；需与 `noFormatStart` 成对且不同。 |
| `sqlkit.format.finalNewline` | `preserve` | `preserve` / `always` / `never` | 整篇文档格式化后末尾换行的处理。 |
| `sqlkit.format.maxFileSizeKB` | `512` | 16–8192 | 超过此大小时保存格式化跳过，手动格式化先弹窗确认。 |

> 对齐、前导逗号、每行项数、注释换行、子句布局、括号/CASE/OVER 展开与空白处理等细粒度选项在 `sql-formatter` 基础输出上按 token 二次处理，
> 并在写回前校验 token 流；一旦检测到非空白变化会自动回退为该次基础格式化结果。多个对齐选项可组合使用；
> 对齐会覆盖 `denseOperators` 在对应运算符上的紧凑效果。
>
> **适用范围与优先级**：`indentStyle` 为 `tabularLeft` / `tabularRight` 时，子句布局与括号/CASE/OVER/INSERT/CREATE 结构选项不生效（保持关键字列对齐结构）；
> `indentLogicalOperators` 开启时，三个子句级 `indent*LogicalOperators` 不重复缩进；`alignJoinOnLogicalOperators` 优先于 `indentJoinOnLogicalOperators`；
> `smallStatementWidth` 仅在未启用其他行级风格选项时生效；`convertLineComments` 会重新归一化一次，使行尾注释首次转换即稳定落在独立行。
>
> **格式化预设**（`SQL: 应用格式化预设`）：`Standard`、`Compact`、`Expanded`、`Keyword Lowercase`、`Tabular`（tabularLeft + 对齐）、
> `Leading Commas`（前导逗号 + 别名对齐）、`Aligned`（别名/等号/逗号/注释对齐）。切换预设会一并重置上述新增风格选项。

### 校验

| 配置项 | 默认值 | 可选值 | 说明 |
| --- | --- | --- | --- |
| `sqlkit.lint.enable` | `true` | 布尔 | 诊断总开关。 |
| `sqlkit.lint.run` | `onType` | `onType` / `onSave` / `manual` | 校验触发时机。 |
| `sqlkit.lint.delay` | `300` | 0–2000 ms | 输入后解析防抖延迟。 |
| `sqlkit.lint.severity` | `error` | `error` / `warning` / `information` | **完整**级别方言的解析错误级别；部分级别最高只到 `warning`；词法与括号错误始终为 `error`。 |
| `sqlkit.lint.rules` | `{}` | `{ "<规则>": "off" \| "info" \| "warning" \| "error" }` | 按规则覆盖诊断级别。 |
| `sqlkit.lint.maxDiagnostics` | `50` | 1–200 | 单文件诊断上限，超出截断（状态栏显示 `+`）。 |
| `sqlkit.lint.maxFileSizeKB` | `512` | 16–8192 | 超过此大小的文件不校验。 |
| `sqlkit.lint.unsupportedDialect` | `skip` | `skip` / `warn` | 方言无解析器时是否提示一次（仍会执行词法检查与 lint）。 |
| `sqlkit.lint.maxMessageLength` | `160` | 40–1000 | 单条诊断消息最大长度。 |
| `sqlkit.lint.ignoreComments` | `true` | 布尔 | lint 规则忽略注释内文本，并启用 `-- sqlkit-disable-*` 抑制注释。 |
| `sqlkit.lint.skipTemplates` | `true` | 布尔 | 检测到 `{{`、`{%` 或 `${` 时跳过整文件（Jinja、dbt、MyBatis 等）。 |
| `sqlkit.lint.longLineLength` | `120` | 40–500 | `lint.long-line` 阈值（该规则默认关闭）。 |

### 代码提示

在 SQL 编辑器中输入时自动提示；`Ctrl+Space` 可手动唤出。`FROM` / `JOIN` / `INTO` / `UPDATE` 之后提示表名，输入
`别名.` 后提示该表的列，`CREATE TABLE t (` 内提示数据类型与列约束。

| 配置项 | 默认值 | 可选值 | 说明 |
| --- | --- | --- | --- |
| `sqlkit.completion.enable` | `true` | 布尔 | 代码提示总开关。 |
| `sqlkit.completion.keywords` | `true` | 布尔 | 提示 SQL 关键字。 |
| `sqlkit.completion.functions` | `true` | 布尔 | 提示当前方言的常用函数。 |
| `sqlkit.completion.dataTypes` | `true` | 布尔 | 提示当前方言的数据类型。 |
| `sqlkit.completion.snippets` | `true` | 布尔 | 提示常用代码片段（SELECT、INSERT、CREATE TABLE、WITH 等）。 |
| `sqlkit.completion.documentSymbols` | `true` | 布尔 | 从当前文档收集表、别名、CTE 与列并提示。 |
| `sqlkit.completion.case` | `auto` | `auto` / `upper` / `lower` | 提示项大小写；`auto` 跟随 `sqlkit.format.*Case` 设置。 |
| `sqlkit.completion.maxFileSizeKB` | `512` | 16–8192 | 超过此大小的文件不提供代码提示。 |

### 界面

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `sqlkit.ui.statusBar` | `true` | 在状态栏显示当前 SQL 方言与校验摘要。 |

### Lint 规则

| 规则 | 默认级别 | 检查内容 |
| --- | --- | --- |
| `syntax.parse` | `error`（完整级别；部分级别降为 `warning`） | 解析器无法解析该语句。 |
| `syntax.lexical` | `error`（不可关闭） | 字符串、引号标识符、块注释或美元符字符串未闭合。 |
| `syntax.bracket` | `error`（不可关闭） | `(` `)` 或 `[` `]` 不配对；同一语句已有解析错误时不重复报告。 |
| `lint.dml-without-where` | `warning` | `UPDATE` / `DELETE` 缺少顶层 `WHERE`（仅子查询内出现 `WHERE` 不计）。 |
| `lint.select-star` | `information` | 顶层 `SELECT *` / `alias.*`；`COUNT(*)` 豁免。 |
| `lint.keyword-case` | `off` | 同一语句内关键字大小写不一致。 |
| `lint.long-line` | `off` | 单行超过 `sqlkit.lint.longLineLength`。 |
| `lint.whitespace` | `off` | 行尾空白，或缩进混用 Tab 与空格。 |

示例：

```jsonc
{
  "sqlkit.lint.rules": {
    "lint.dml-without-where": "error",
    "lint.select-star": "off",
    "lint.keyword-case": "information"
  }
}
```

### 跳过格式化与抑制诊断

```sql
-- 格式化指令（必须是行首注释）
-- sql-formatter: off
select   1,2   from keep_me_verbatim;
-- sql-formatter: on

/* 块注释指令由 sql-formatter 原生支持，始终生效 */
/* sql-formatter-disable */
select   a,b   from also_verbatim;
/* sql-formatter-enable */

-- 诊断抑制注释
-- sqlkit-disable-next-line lint.dml-without-where
DELETE FROM archive_2025;
DELETE FROM temp_table; -- sqlkit-disable-line
```

指令只有在注释位于行首（前面仅允许空白）时才会被识别，因此字符串 `'-- sql-formatter: off'` 不会被误判。未闭合的 `off` 会保护到文件末尾。

### 模板占位符

`sqlkit.format.paramTypes` 决定格式化器把哪些内容当作参数占位符。例如 `${name}` 与 `{{name}}` 风格的模板
（若模板语法本身不是合法 SQL，可关闭校验或依赖 `sqlkit.lint.skipTemplates`）：

```jsonc
{
  "sqlkit.format.paramTypes": {
    "positional": true,
    "named": [":", "@"],
    "custom": [{ "regex": "\\$\\{[^}]+\\}" }, { "regex": "\\{\\{[^}]+\\}\\}" }]
  }
}
```

## 从 SQL Formatter VSCode 迁移

| SQL Formatter VSCode / Prettier SQL | 本插件 |
| --- | --- |
| `SQL-Formatter-VSCode.dialect` | `sqlkit.dialect`（`auto` 现在真正识别内容；20 种方言，含 `clickhouse`） |
| `ignoreTabSettings` + `tabSizeOverride` + `insertSpacesOverride` | `sqlkit.format.indentMode` + `sqlkit.format.indentSize` |
| `keywordCase`、`dataTypeCase`、`functionCase`、`identifierCase` | 同名配置，位于 `sqlkit.format.*` 下（默认 `upper`/`upper`/`preserve`/`preserve`） |
| `indentStyle`（`tabularLeft`/`tabularRight`） | 同名配置 `sqlkit.format.indentStyle`（`standard` / `tabularLeft` / `tabularRight`；tabular 为固定 10 列，忽略 `indentSize`） |
| `logicalOperatorNewline`、`expressionWidth`、`linesBetweenQueries`、`denseOperators`、`newlineBeforeSemicolon`、`paramTypes` | 同名配置，位于 `sqlkit.format.*` 下 |

## 已知限制

- **格式化 ≠ 校验**：`sql-formatter` 会静默接受部分非法 SQL（如 `SELECT FROM t`、未闭合的 `/*`）；语法诊断来自独立的校验管线与词法扫描器。
- **解析器覆盖小于格式化覆盖**：见上表。SQLite `ON CONFLICT`、T-SQL `MERGE`/`OUTPUT`/存储过程、Redshift `QUALIFY` 属于已知解析器盲点，
  最多报 warning 或走白名单。
- **通用 `sql`** 使用通用方言格式化，仅做词法校验；需要解析器级诊断请选择具体方言（或依赖反引号等强特征自动识别）。
- **过程式代码**（`BEGIN ... END` 块、`DELIMITER`、`CREATE PROCEDURE/TRIGGER`）仅做词法检查。
- **不提供自动修复**，也不连接数据库或执行 SQL；格式化和校验完全在本地完成。
- **细粒度排版选项**（对齐、前导逗号、每行项数、注释换行、逗号空格等）是在 `sql-formatter` 基础排版之上的 token 感知后处理；
  写出前会校验 token 流，多行字符串 / 注释所在行不参与重排。`tabularLeft` / `tabularRight` 为上游已标记 deprecated 的固定 10 列风格，
  忽略 `indentSize`，仅建议在明确偏好关键字列对齐时使用。
- **大文件**：格式化约 1 MB 需数秒（`clickhouse` 约 26 秒）；校验 512 KB 文件约需 2.5 秒。默认上限 512 KB，可自行调整。
- 0.1.0 **仅面向桌面版扩展宿主**（核心为纯 TypeScript，后续可支持 Web 版）。
- `sqlkit.format.paramTypes.custom[].key` 会通过 `new Function('text', key)` 求值——请只配置你信任的内容。

## 隐私

无遥测、无统计分析、无网络请求、不启动外部进程。格式化与校验全部在扩展进程内完成。

## 开发

```bash
npm ci
npm run check-types   # tsc --noEmit
npm test              # vitest：src/core 纯逻辑单元测试
npm run compile       # esbuild 开发构建 -> dist/extension.js
npm run package       # esbuild 生产构建（压缩）
npm run vsix          # vsce package --no-dependencies -> build/sql-formatter-validator.vsix
```

目录结构：纯逻辑位于 `src/core`（不引入 `vscode`，可单测）；VS Code 适配层位于 `src/vscode` 与 `src/extension.ts`。
Open VSX 发布清单见 [`docs/PUBLISHING.md`](docs/PUBLISHING.md)，多智能体设计讨论见 [`docs/discussions`](docs/discussions)。

## 许可证

[MIT](LICENSE)。第三方声明见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
