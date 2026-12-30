# Round 2 · 裁决记录（Orchestrator 汇总）

> 汇总时间：2026-12-30。输入：`round1-product.md`、`round1-formatter.md`、`round1-validator.md`、`round1-release.md` 四份方案 + 编排者复核结论。
> 每条给出裁决、理由与保留意见，作为 v0.1.0 实现基线。

## 1. 裁决表

| 编号 | 议题 | 各方立场 | 裁决 | 理由 |
|---|---|---|---|---|
| C1 | 产品定位与名称 | 产品：SQL Toolkit；发布：`ningqiang140624.sql-formatter-validator` | **扩展 name `sql-formatter-validator`，displayName `SQL Formatter & Validator`，设置/命令前缀 `sqlkit.`** | 扩展 ID 决定搜索结果与安装入口；`sqlkit.` 作为设置前缀短且稳定，不必与扩展 ID 逐字一致（参考插件同样不一致） |
| C2 | 默认大小写（D1） | 产品/引擎：关键字与类型 `upper`，函数/标识符 `preserve` | **采用** | 零配置就有明显格式化效果；幂等；不影响标识符大小写敏感语义 |
| C3 | 语法错误是否阻断格式化（D2） | 产品/引擎：解耦 | **采用** | 校验器方言覆盖小于格式化器；只在格式化器自身抛错时返回空编辑 |
| C4 | 校验默认激进度（D3） | 产品：宁漏勿误；校验：按方言分级，部分级上限 `warning` | **采用分级**：`full`（mysql、postgresql）→ 跟随 `lint.severity`（默认 error）；`partial` → 解析错误硬上限 `warning`；`lexical` → 不解析只做词法/结构 lint | 一次红色误报会让用户关闭整个 lint；黄色提示可接受 |
| C5 | 校验引擎与许可证（校验 D1） | 校验：node-sql-parser 5.4.0 按方言 build，Apache-2.0；cst 为 GPL 弃用 | **采用 node-sql-parser 按方言 build + 自研 scanner** | MIT 兼容、有行列位置；GPL 解析器不进入依赖 |
| C6 | 可校验方言范围 | 校验：只覆盖 4 个 build | **第二轮修订**：新增 bigquery / mariadb / db2 / trino build 为 partial；`sql` 维持 lexical（产品与发布角色反对用 mysql 解析通用 SQL，避免误告警）；redshift 复用 postgresql build 为 partial | 编排者实测 bigquery 5/5、mariadb 5/5、db2 5/5、trino 5/5；hive 2/5、snowflake 4/5（DDL 误报）不启用解析。最终：2 个 full + 10 个 partial + 8 个 lexical |
| C7 | 外部 sqlfluff / LSP（校验 D2/D4） | 校验：MVP 不集成、不做进程级 LSP | **采用** | 保持零外部依赖；核心 `src/core` 不 import vscode，未来可复用 |
| C8 | 格式化预设 | 引擎：新增 preset 配置项 + `inspect()` 显式值覆盖 | **改为“应用预设”命令**：不设 `sqlkit.format.preset` 设置项，新增 `sqlkit.applyPreset` 命令把预设值写入工作区设置 | 兼顾引擎角色"31 项配置无从下手"的担忧与产品"配置真源唯一"要求；设置页不会出现 preset 与具体值并存的困惑 |
| C9 | 自研行注释忽略指令 | 引擎：风险大，建议只保留块注释 | **v0.1 实现，但用词法 token 识别**（原生块注释指令始终有效） | 指令必须是行首注释（前面仅空白）才生效，字符串/块注释内的伪指令不会误判；未闭合 off 保护到文末 |
| C10 | 配置载体（D5） | 产品：MVP 仅 VS Code 设置 | **采用** | 不做 `.sqlkitrc.json`，避免双配置源 |
| C11 | 默认格式化器抢占（D4） | 产品：不写 `configurationDefaults` | **采用** | 不与 SQLTools/prettier 冲突 |
| C12 | Webview / Web 版 / CI 自动发布 | 发布：均首版不做，架构保持 core 纯函数 | **采用**；CI 负责 build/test/package，发布走 `workflow_dispatch` 或 tag（见 `release.yml`） | 降低首版风险 |
| C13 | `engines.vscode` 与许可证 | 发布：`^1.85.0` + MIT | **采用** | 兼容 VSCodium/Theia；API 均为旧接口 |
| C14 | 缩进配置 | 产品/引擎：`indentMode(editor/spaces/tabs)` + `indentSize` 替代参考插件 3 项 | **采用** | `editor` 跟随 `FormattingOptions`，减少 3 个相互耦合的设置 |
| C15 | lint 规则集 | 校验：v0.1 仅语法 + `dml-without-where`；其余 0.2 | **v0.1 提供**：`lint.dml-without-where`(warning)、`lint.select-star`(information)、`lint.keyword-case`(off)、`lint.long-line`(off)、`lint.whitespace`(off)，全部可用 `sqlkit.lint.rules` 覆盖/关闭 | 规则均为确定性 token/行级检查，默认只开低噪声项，不影响"宁漏勿误" |

## 2. 对原方案的修正

1. **方言总数**：`sql-formatter@15.10.1` 实际支持 20 个方言 + `sql`（含 `clickhouse`）。配置枚举采用 20 方言 + `auto`，`clickhouse` 标注实验性（1MB 约 26s）。
2. **`expressionWidth` 最小值**：库 `<=0` 抛 `ConfigError`，schema 改为 `minimum: 1`（原产品文档写 0）。
3. **`sqlkit.lint.unsupportedDialect`**：因 `lexical` 层级仍会输出词法/ lint 诊断，该配置语义调整为"仅格式化方言是否额外提示（warn）"，默认 `skip` 不打扰。
4. **`sqlkit.dialect.statusBar`** 更名为 `sqlkit.ui.statusBar`，归入界面组。
5. **`sqlkit.lint.rules` 白名单**：`syntax.lexical`、`syntax.bracket` 不可关闭；`syntax.parse` 可关（通过 `lint.enable` 或规则 off）以支持只想看风格问题的用户。

## 3. 实现边界（v0.1.0）

- 核心纯函数：`src/core/{dialects,format,scanner,lint,linter}.ts`（零 `vscode` 依赖，vitest 可测）。
- 适配层：`src/vscode/{config,formatting,diagnostics,commands,statusBar,output,i18n}.ts` + `src/extension.ts`。
- 构建：esbuild 单文件 `dist/extension.js`，`vsce package --no-dependencies`。
- 验证：`npm run check-types`、`npm test`、`npm run package`、`npx vsce package`、`npx vsce ls`。

## 4. Round 2 复核结论（各角色反馈与处理）

| 角色 | 反馈 | 处理 |
|---|---|---|
| 产品 | 反对 `sql` 默认走 mysql 解析（T-SQL 等会误告警）；README 必须写明“格式化支持 20 方言、校验分三级”、默认行为、已知限制 | 采纳：`sql` 改为 lexical；README 增加支持矩阵、默认行为、已知限制三节 |
| 引擎 | 反对取消预设（31 项配置无从下手）；反对行注释指令；提醒选区要 dedent + baseIndent、未闭合 off 保护到文末、识别指令只认行首注释 | 部分采纳：预设改为 `sqlkit.applyPreset` 命令；行注释指令保留但用 token 判定行首注释；选区缩进与未闭合 off 已按建议实现并单测 |
| 校验 | 提醒多语句 offset 用 baseOffset 累加、CRLF/emoji、scanner 不抛错、dml-without-where 只认顶层 WHERE、select-star 豁免 COUNT(*) | 全部落实：`baseOffset + localOffset`、`positionAt` 映射；scanner 返回 errors 不抛错；linter 顶层括号深度判定；测试覆盖 |
| 发布 | 反对 `sql` 走 mysql；建议静态字面量 require 并核对打包体积；`.vscodeignore` 排除 node_modules/docs/tmp | 采纳：8 个 build 静态 import 并 esbuild 打包，生产 dist 2.3 MB、VSIX 约 553 KB（11 文件）；用打包后的核心产物做了 8 方言冒烟测试 |
