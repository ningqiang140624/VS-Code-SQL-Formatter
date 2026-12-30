# 更新日志

本文件记录此扩展的所有重要变更。

格式参照 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/spec/v2.0.0.html)。

## [0.2.3] - 2026-12-30

### 修复

- 文档中存在语法未完成的语句（如正在输入、字符串未闭合）时，格式化整篇文档改为**逐语句降级**：可解析的语句照常格式化，无法解析的语句原样保留，不再整体抛出 `Parse error`；仅当没有任何语句可解析时仍抛出错误。
- 选区格式化遇无法解析的选区（如选区落在未闭合字符串内）时不再抛出解析错误，改为回退到完整语句、仍失败则保持文档不变，避免保存/保存时自动格式化弹出错误通知。
- 保存时自动格式化（`sqlkit.format.onSave`）解析失败仅记录输出日志，不再弹窗打扰。

### 构建

- `release` 流水线在推送 `v*` 标签时改为校验版本、测试、打包并创建 GitHub Release（附件为 `sql-formatter-validator.vsix`，正文取自本文件对应版本段落）；Open VSX 发布降级为 `workflow_dispatch` 手动勾选 `publish`。

## [0.2.2] - 2026-12-30

### 修复

- 修复 `expandCreateTable` 对含单行块注释（如 `id INT /* 主键 */`）或字符串默认值含连续空格（如 `DEFAULT 'a  b'`）的 `CREATE TABLE` 不生效的问题：列清单展开改为直接切片原文以保留字符串与注释原样，单行块注释随列保留，多行块注释与行注释仍保守跳过。

## [0.2.1] - 2026-12-30

维护性补丁发布：同步版本元数据与中英文文档并重新打包，格式化与校验行为与 0.2.0 一致。

### 变更

- `package.json` / `package-lock.json` 版本号更新为 0.2.1。
- `README.md` / `README.en.md` 安装示例中的 VSIX 文件名同步为 `sql-formatter-validator-0.2.1.vsix`。
- 重新构建并打包 `build/sql-formatter-validator.vsix`（90 项配置、中英文双语界面）。

## [0.2.0] - 2026-12-30

### 新增

- 继续补齐 35 项细粒度格式化配置（配置总数 55 → 90），新增选项默认值均保持已有输出不变：
  - 子句级布局：`newlineAfterFrom` / `newlineAfterWhere` / `newlineAfterHaving`、`stackGroupByList`、`stackOrderByList`、
    `blankLineAroundSetOperators`、`indentWhereLogicalOperators` / `indentHavingLogicalOperators` / `indentJoinOnLogicalOperators`、
    `newlineBeforeJoinOn` / `newlineAfterJoinOn`、`alignJoinOnLogicalOperators`；
  - 括号与结构：`conditionBracketStyle`（`auto` / `expand` / `stacked`）、`caseCompactWidth`、`caseWhenNewlineAfter`、
    `caseThenNewlineBefore` / `caseThenNewlineAfter`、`caseElseNewlineAfter`、`caseKeywordNewline`、`insertItemsPerLine`、
    `expandCreateTable`、`overBracketNewlineBefore`；
  - 单行 INSERT：`singleLineInsert`（开启后把只含一行 `VALUES` 的 `INSERT` 合并为一行，如 INSERT IGNORE INTO `plate` (`id`, `name`, `desc`) VALUES (1, '通用', '通用板块,可删除');）；
  - 空白、对齐、注释与平移：`bracketSpacing`（`none` / `noAround` / `oneInside` / `oneOutside` / `oneAround`）、
    `emptyLines`（`all` / `one` / `none`）、`smallStatementWidth`、`doubleNewlineAfterSemicolon`、`alignOperators`、
    `alignConcat`、`newlineBeforeConcat` / `newlineAfterConcat`、`blockCommentNewline`、`convertLineComments`、
    `initialIndent`、`keepFirstLineIndent`。
- 新增三个独立后处理模块：`postprocess-clause.ts`（子句布局与逻辑符缩进/对齐）、`postprocess-structure.ts`
  （括号 / CASE / OVER / INSERT / CREATE TABLE 结构）、`postprocess-spacing.ts`（空白、运算符对齐、注释、空行）。
  所有结构变换仅改动空白，遇到注释、跨行字符串/注释或无法可靠配对的结构时保守跳过。
- `convertLineComments` 转换后自动再做一次基线归一化，使行尾注释首次转换即稳定落在独立行，避免二次格式化漂移。
- 行注释块转换与 token 校验：开启 `convertLineComments` 时按“剥离注释标记后的正文”比对注释签名，其余情况仍严格比对。
- 为格式化新增 16 项风格配置（配置总数 39 → 55），新增选项默认值均保持原有输出不变：
  - 缩进与对齐：`indentStyle`（`standard` / `tabularLeft` / `tabularRight`）、`indentLogicalOperators`、`alignAliases`、
    `aliasPosition`、`alignEquals`、`alignComments`、`alignCommas`；
  - 换行与列表：`commaStyle`（`trailing` / `leading`）、`commasPerLine`、`commaSpacing`（`after` / `none` / `before` / `around`）、
    `newlineBeforeLineComment`；
  - 大小写：`customKeywords`、`customFunctions`；
  - 指令与输出：`noFormatStart`、`noFormatEnd`、`finalNewline`（`preserve` / `always` / `never`）。
- 细粒度选项由 token 感知后处理实现，写出前会校验 token 流，多行字符串 / 注释所在行不参与重排。
- 新增 3 套格式化预设：`Tabular`、`Leading Commas`、`Aligned`（共 7 套），切换预设会一并重置新增风格选项。

### 修复

- 修复 `expandCreateTable` 与较宽 `expressionWidth` 组合时重建列清单会丢失空格的问题（如 `` `role` (`id`) `` 被拼成 `` `role`(`id`) ``）。

## [0.1.1] - 2026-12-30

维护性重新发布：修正 CI / 发布工作流，并同步发布 0.1.0 之后的文档与打包配置修订，功能与 0.1.0 一致。

### 修复

- CI 与发布工作流：多行 `run` 脚本改用正确的块标量语法；仓库使用 SHA-256 对象格式，工作流改为手动 `git init --object-format=sha256` 并按 ref 拉取代码，以替代暂不支持 SHA-256 的 `actions/checkout`。

## [0.1.0] - 2026-12-30

首个公开预览版本。

### 新增

- 基于 `sql-formatter@15.10.1` 为 20 种方言提供 SQL 格式化：整篇文档、选区（含多光标）、当前语句，
  以及可选的保存时自动格式化（`sqlkit.format.onSave`）。
- 丰富的格式化配置：关键字 / 数据类型 / 函数 / 标识符大小写、缩进模式与宽度、
  表达式折行宽度、语句间空行数、逻辑运算符换行位置、紧凑运算符、
  分号前换行、占位符 `paramTypes`，以及 `-- sql-formatter: off/on` 区域指令。
- 三级实时 SQL 校验：完整解析器（MySQL、PostgreSQL）、部分解析器
  （MariaDB、TiDB、SingleStoreDB、SQLite、T-SQL、BigQuery、Db2、Db2 for i、Trino、Redshift，错误降级为警告），
  其余方言使用词法检查与 Lint 规则。
- 内置 Lint 规则：`lint.dml-without-where`、`lint.select-star`、`lint.keyword-case`、`lint.long-line`、
  `lint.whitespace`，以及 `syntax.parse`、`syntax.lexical` 与 `syntax.bracket`。
- 为所有 SQL 语言模式提供离线代码补全：关键字、方言函数与数据类型、代码片段，
  以及文档符号（`FROM` / `JOIN` / `INTO` / `UPDATE` 后的表名、`alias.` 后的列名、`CREATE TABLE (...)` 内的列与约束），
  共 8 项 `sqlkit.completion.*` 配置，并在字符串与注释内自动关闭补全。
- 抑制注释：`-- sqlkit-disable-line [rules|all]`、`-- sqlkit-disable-next-line [rules|all]`。
- 依据语言模式、文件名与内容特征自动检测方言，并可通过快速选择手动覆盖。
- 状态栏指示器（方言 + 问题数）、问题面板集成，以及输出方言检测依据与校验日志的输出通道。
- 命令：格式化文档、格式化选区、格式化当前语句、校验当前 SQL 文件、选择 SQL 方言、
  应用格式化预设（Standard / Compact / Expanded / Keyword Lowercase）、显示输出日志。
- 双语界面：命令标题、配置说明与运行时消息默认使用简体中文；
  通过 `package.nls.en.json` 提供英文，并在英文显示语言下自动切换。
- 文档提供简体中文（`README.md`，默认）与英文（`README.en.md`）。
- 纯离线运行：无遥测、无网络请求、无外部二进制依赖。
