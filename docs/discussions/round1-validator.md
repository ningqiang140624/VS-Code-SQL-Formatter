# Round 1 · 语法校验 / LSP 架构：纯 JS 解析器实测与校验方案

> 2026-12-30 · Windows / Node v22.23.4 / npm 10.9.9 · 探针目录 `.tmp-validator-probe/`（`probe.js` 22 条矩阵、`probe2.js` 词法/真实语句、`probe3.js` 拆分与词法原型、`probe4.js` 通过率语料、`entry/combined.js` 打包，均为临时产物可直接删除）。
> 命名与 `docs/discussions/round1-product.md` 对齐：设置前缀 `sqlkit.`、许可证 MIT、`source = "SQL Toolkit"`；本文新增的校验项在 §6 标「新增」。

**结论速览**

- **主解析器选 `node-sql-parser@5.4.0`（Apache-2.0）**，且必须走**按方言入口**（`node-sql-parser/build/{mysql,postgresql,sqlite,transactsql}`）：4 方言合并包 1.02 MB（require 冷加载 ~200 ms，可按方言再懒加载）、0.34 ms/短语句；整包入口 2.62 MB 白白多 1.6 MB。
- **不用 `sql-parser-cst`**：GPL-2.0-or-later 与产品已定的 MIT 冲突，且实测覆盖更差（MySQL `ENGINE=… DEFAULT CHARSET`、`UPDATE … JOIN` 失败、无 TSQL）。
- **不用 `pgsql-ast-parser`**：仅 PG、EOF 错误无位置、误放行 `SELECT FROM users;` 与未闭合注释。
- **`sql-formatter` 不能当校验器**：8 条语法错误只检出 2 条（未闭合引号、部分括号不配对）；只保留格式化职责，方言判定与校验器共用。
- **架构 = 自研词法扫描（同步、确定性）+ 逐语句 `node-sql-parser`（防抖）+ 轻量 token linter**；SQLite/TSQL 覆盖不足，解析错误最高只报 `Warning`（宁漏勿误，见 §8-D3）。
- **不做独立 LSP**：核心写成不依赖 `vscode` 的纯函数包，VS Code 适配层只做事件/诊断映射（见 §8-D4）。

## 1. 候选解析器实测与选型

### 1.1 候选对比（npm 实装版本，esbuild 打包实测）

| 维度 | node-sql-parser 5.4.0 | sql-parser-cst 0.48.0 | pgsql-ast-parser 12.0.2 | sql-formatter 15.10.1（仅词法） |
|---|---|---|---|---|
| 许可证 | Apache-2.0 ✅ | **GPL-2.0-or-later** ⚠️ | MIT | MIT |
| 方言 | MySQL、MariaDB、PG、SQLite、TSQL（另有 BigQuery/Snowflake/Hive/DB2/Redshift/Trino/Athena/FlinkSQL/NoQL） | sqlite、mysql、mariadb、postgresql、plpgsql、bigquery（**无 TSQL**） | 仅 PostgreSQL | 22 种排版方言，无语法树 |
| 错误位置 | ✅ `err.location.start/end.{offset,line,column}`；offset 0-based UTF-16，column 1-based；多语句、EOF 均有位置 | ❌ 无结构化字段，仅 message 内 `--> file:line:col`，需正则抠 | 部分：`err.token.{line,col,offset}`；**EOF 错误无 token/offset**；`err.offset` 非字符偏移（实测 1/3/7/9 乱值） | ❌ 仅 message 文本 `at line X column Y` |
| 错误消息 | Peggy 期望列表，可达数 KB，不可直接展示，需改写 | 可读但附超长期望列表，仍超 1 KB | 首行可读，其余是 nearley 解析表（数 KB） | 简洁，但只有词法层 |
| 多语句 | 原生（返回数组），错误定位全局行列 | 支持 program，遇首错即停 | 支持，遇首错即停 | — |
| 真实 SQL 通过率 | MySQL 20/20、PG 19/20、SQLite 7/10、TSQL 11/15 | 见 §1.3 补充，明显更低 | 仅 PG；且有 2 类误放行 | 见下 |
| 纯 JS / 体积 | 仅 `big-integer`；整包 2.62 MB，**单方言 293 KB**，4 方言 1.02 MB | 零依赖；700 KB | `moo`+`nearley`；252 KB | `nearley`；321 KB |
| 速度（200 条常规 SQL） | 212–312 ms（1.1–1.6 ms/条；短语句 0.34 ms） | 283–481 ms（1.4–2.4 ms/条） | 未测（不做主选） | — |
| 结论 | **主解析器** | 淘汰（许可证 + 覆盖） | 淘汰 | 只做格式化 |

通用项：四者均为纯 JS、无原生模块；`esbuild --platform=browser --format=iife` 打包 4 方言成功（1,048,032 B），可进扩展且不依赖 Node 内置模块。

### 1.2 22 条实测 SQL 通过/失败矩阵

`✅` 通过、`❌` 报错、`⚠️` 误放行/误报、`—` 不支持或跳过；cst 按正确 `dialect` 调用，`*` 见注；formatter 列已传对方言（generic `sql` 另述）。

| # | SQL（节选，完整见 `probe.js`） | 方言 | node-sql-parser | sql-parser-cst | pgsql-ast-parser | sql-formatter |
|---|---|---|---|---|---|---|
| 1 | `SELECT id, name FROM users WHERE id = 1 LIMIT 1, 2;` | MySQL | ✅ | ✅ | ❌ | ✅ |
| 2 | ``INSERT INTO `users` (`id`,`name`) VALUES (1,'a') ON DUPLICATE KEY UPDATE `name`='b';`` | MySQL | ✅ | ✅ | ❌ | ✅ |
| 3 | `SELECT * FROM t WHERE name LIKE '%foo%' AND created_at > NOW() - INTERVAL 7 DAY;` | MySQL | ✅ | ✅ | ❌ | ✅ |
| 4 | `SELECT a.id FROM a LEFT JOIN (b INNER JOIN c ON b.id = c.b_id) ON a.id = b.a_id;` | MySQL | ✅ | ✅ | ❌ | ✅ |
| 5 | `SELECT id::text, name FROM users WHERE id = $1 LIMIT 1 OFFSET 2;` | PG | ✅ | ❌* | ✅ | ✅ |
| 6 | `INSERT INTO users (id,name) VALUES (1,'a') ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name RETURNING id;` | PG | ✅ | ✅ | ✅ | ✅ |
| 7 | `WITH ranked AS (SELECT id, row_number() OVER (PARTITION BY dept ORDER BY salary DESC) AS rn FROM emp) SELECT id FROM ranked WHERE rn <= 3;` | PG | ✅ | ✅ | ✅ | ✅ |
| 8 | `CREATE FUNCTION f() RETURNS int AS $$ SELECT 1; $$ LANGUAGE sql;` | PG | ✅ | ✅ | ✅ | ✅ |
| 9 | `SELECT data->>'name', data #>> '{a,b}' FROM events WHERE tags @> '["x"]'::jsonb;` | PG | ✅ | ✅ | ✅ | ✅ |
| 10 | `INSERT OR REPLACE INTO kv (k, v) VALUES ('a', 'b');` | SQLite | ✅ | ✅ | ❌ | ✅ |
| 11 | `SELECT * FROM t WHERE x GLOB 'a*' LIMIT 10;` | SQLite | ✅ | ✅ | ❌ | ✅ |
| 12 | `SELECT TOP 10 [id], [name] FROM [dbo].[users] WITH (NOLOCK) WHERE [id] = 1;` | TSQL | ✅ | — | ❌ | ✅ |
| 13 | `DECLARE @x INT = 1; SELECT @x;`（多语句） | TSQL | ✅ | — | ❌ | ✅ |
| 14 | `SELECT 1; SELECT 2;` | PG | ✅ | ✅ | ✅ | ✅ |
| 15 | `SELECT FROM users;` | 坏 | ❌ | ❌ | **⚠️ 放行** | **⚠️ 放行** |
| 16 | `SELECT * FROM users WHERE id = ;` | 坏 | ❌ | ❌ | ❌ | **⚠️ 放行** |
| 17 | `SELEC * FROM users;` | 坏 | ❌ | ❌ | ❌ | **⚠️ 放行** |
| 18 | `SELECT 'abc FROM t;` | 坏 | ❌ | ❌ | ❌ | ❌ |
| 19 | `SELECT * FROM t WHERE (a = 1;` | 坏 | ❌ | ❌ | ❌ | ❌ |
| 20 | `SELECT * FROM t /* unclosed` | 坏 | ❌ | ❌ | **⚠️ 放行** | **⚠️ 放行** |
| 21 | `SELECT a,, b FROM t;` | 坏 | ❌ | ❌ | ❌ | **⚠️ 放行** |
| 22 | `SELECT * FROM t WHERE a = 1 AND;` | 坏 | ❌ | ❌ | ❌ | **⚠️ 放行** |

`*` cst 对 PG 的 `$1` 默认报错，需 `paramTypes: ['$nr']` 才通过（不是默认可用的诊断器）；只传 `lang` 会报 `No SQL dialect specified`，必须传 `dialect`。

### 1.3 扩展语料与关键实测发现

| 方言语料（`probe4.js`，按方言 build 调用） | 通过率 | 已知盲点（合法 SQL 被报错 = 误报源） |
|---|---|---|
| MySQL 20 条（含 `UPDATE JOIN`、`DELETE … ORDER BY LIMIT`、`INSERT IGNORE`、`SHOW/USE/EXPLAIN/REPLACE`、建表选项） | 20/20 | 无 |
| PostgreSQL 20 条（含 `ON CONFLICT`、CTE 递归、`FILTER`、`ILIKE`、`DISTINCT ON`、`FOR UPDATE`） | 19/20 | `FOR UPDATE SKIP LOCKED` |
| SQLite 10 条 | 7/10 | `PRAGMA table_info(t)`、`INSERT … ON CONFLICT DO UPDATE`、`VACUUM` |
| TransactSQL 15 条 | 11/15 | `UPDATE … OUTPUT`、`CREATE PROCEDURE … BEGIN…END`、`MERGE`、单独 `GO` |

- **node-sql-parser 方言名坑**：传 `'Transact-SQL'` 抛 “Transact-SQL is not supported currently”，必须 `'TransactSQL'`；按方言 build 入口无此问题。
- **cst 额外失败**：`CREATE TABLE … ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`、`UPDATE t1 JOIN t2 … SET` 均失败；TSQL 全不支持；`?` 可用但 PG `$1` 要配置。
- **pgsql-ast-parser**：`SELECT FROM users;`、未闭合 `/*` 返回成功；`SELECT * FROM` EOF 只抛 `Error("Unexpected end of input")`，无任何位置字段，无法做稳定诊断。
- **sql-formatter（按方言）**：未闭合块注释放行、`SELECT FROM users` 放行、`a,, b` 放行；generic `sql` 把 PG `::`/`$1`/`$$`、TSQL `[id]` 报成 parse error → **校验与格式化必须共用同一方言判定**。
- **node-sql-parser 位置语义实测**：整文件 `SELECT 1;\nSELECT FROM t;` 报 `line 2, column 13`（全局）；CRLF 下 `SELECT 1;\r\n  SELECT a,, b FROM t;` 报 offset 22 / line 2 / column 12，`offset - lineStart + 1 == column` 成立；`SELECT '😀', a,, b FROM t;` 报 offset 15（UTF-16 码元，第二个逗号），与 `document.positionAt` 口径一致；EOF 错误（`SELECT * FROM`）报列 = 行尾 + 1。
- **单语句调用会裁掉前导空白（重要坑）**：`astify('  SELECT a,, b FROM t;')` 报 offset 9（即 trim 后 `SELECT a,, b…` 的第二个逗号），不加上前导空白就会偏左；四个方言 build 均如此；带前导注释时只裁注释前的空白（`'  -- c\n  SELECT FROM t;'` 报 offset 19，加 2 才指向 `t`）。因此逐语句解析前必须先 `trimStart()` 并记录基准 offset（见 §3）。

### 1.4 许可证判断

| 候选 | 判断 | 依据 |
|---|---|---|
| node-sql-parser 5.4.0 | **可用** | Apache-2.0；传递依赖仅 `big-integer`（MIT）。与扩展 MIT 兼容，发布时在 `LICENSE`/第三方声明中保留其 LICENSE 文本 |
| sql-parser-cst 0.48.0 | **不可用** | GPL-2.0-or-later：打包分发即形成衍生作品，须整体以 GPL 兼容许可发布并开放源码；Apache-2.0 与 GPL-2.0 不兼容（只能升 GPL-3.0），与产品定稿 MIT 直接冲突；且技术上也无优势 |
| pgsql-ast-parser / sql-formatter | 许可可用，但前者不选、后者仅格式化 | 均为 MIT |

### 1.5 最终选型与组合方案

- **主解析器**：`node-sql-parser@5.4.0` 按方言 build 静态引入 4 个入口（`mysql`/`postgresql`/`sqlite`/`transactsql`），首次需要时再 `require`，每个方言复用一个 `Parser` 实例；锁死 5.4.0 并加冒烟测试（若 `build/*` 入口消失则退回主入口并告警）。
- **兜底/前置层**：自研 scanner（`probe3.js` 原型已验证）：语句拆分、未闭合字符串/引号标识符/块注释/`$$`、括号配对、token 流；不依赖 `sql-formatter` 内部模块。
- **不选**：`sql-parser-cst`（GPL + 覆盖差）、`pgsql-ast-parser`（仅 PG、位置缺失、误放行）；不引入第二个语法解析器。

| 校验级别 | 方言（共 19） | 解析错误行为 |
|---|---|---|
| 完整 | mysql、postgresql | 逐语句解析；错误级别跟随 `sqlkit.lint.severity`（默认 `error`）；合法语句再跑 linter |
| 部分 | mariadb、tidb、singlestoredb（复用 mysql build）、redshift（复用 postgresql build）、sqlite、transactsql | 逐语句解析；错误**硬上限 `warning`**；管理/事务语句走 allowlist 只做词法检查 |
| 无 | bigquery、db2、db2i、duckdb、hive、n1ql、plsql、snowflake、spark、trino、sql | 不解析、不跑 linter；按 `sqlkit.lint.unsupportedDialect` 静默跳过或首次提示；状态栏 `⊘`（仅格式化） |

## 2. 诊断架构

### 2.1 触发时机与生命周期

| 事件 | 行为 |
|---|---|
| `onDidOpenTextDocument` | SQL 文档打开即校验一次（`run=manual` 除外）；预检不通过只更新状态栏 |
| `onDidChangeTextDocument` | `run=onType` 时：**先同步跑词法层**（未闭合引号/注释/括号，O(n)；256 KB 实测拆分 15.6 ms + 词法 6.6 ms，可同步执行并立刻出波浪线）；解析层按文档防抖 `sqlkit.lint.delay`（默认 300 ms，每 URI 独立 timer，新输入取消旧 timer） |
| `onDidSaveTextDocument` | 取消防抖，立即完整校验（强制全量） |
| `onDidCloseTextDocument` | 清 timer、`diagnostics.delete(uri)`、清状态缓存 |
| `onDidChangeConfiguration` / 方言切换 | 取消在途任务，重校验所有已打开 SQL 文档 |
| 命令 `sqlkit.validateDocument` | 取消防抖立即校验；结束后 `showInformationMessage` 摘要（含“查看问题”按钮），不产生 onType 通知 |

### 2.2 处理流水线与 DiagnosticCollection

1. **预检**：URI scheme 为 `file/untitled` 且 languageId 在 SQL 集合；`sqlkit.lint.enable`；方言级别非「无」；文件 UTF-16 长度 ≤ `maxFileSizeKB*1024`；`skipTemplates` 命中 `{{`/`{%`/`${` → 跳过（实测 `${id}`、`{{ col }}` 会被解析器误报）；MySQL 文件含独立行 `DELIMITER` → 跳过并状态栏提示。任一失败：清空该 URI 诊断、写状态栏/日志（同 URI 同原因只记一次）。
2. **拆分 + 词法**：`splitStatements(text, dialect)` → 语句区间；scanner 产出 token、未闭合引号/注释、括号配对结果。
3. **解析**：逐语句 `parser.astify(stmt.text)`；语句较多时每 200 条 `await setImmediate` 让出扩展宿主事件循环，并在每个 await 后检查 runId（过期则中止）。
4. **allowlist**：语句首词命中时跳过解析、只保留词法结果：SQLite `PRAGMA|VACUUM|ATTACH|DETACH|REINDEX|ANALYZE`；TSQL `BEGIN|COMMIT|ROLLBACK|SAVE`；PG `DO`（实测这些在 node-sql-parser 中失败或语义特殊）。
5. **linter**：仅对“解析成功”的语句运行（解析失败的语句只报语法错，避免 token 规则在坏 SQL 上二次误报/重复报）；「无」级别不运行。
6. **优先级与去重**：`syntax.lexical`（未闭合字符串/注释，确定性最高、消息最清楚）> `syntax.parse` > `syntax.bracket`；同语句 scanner 已报 `syntax.lexical` 时不再发布解析错误；`syntax.bracket` 只在 allowlist 未解析语句或解析器放行时发布（避免与解析错误重复）。
7. **归一化发布**：全局 offset → range；按 `start` 排序、同 code 同范围去重、截断到 `maxDiagnostics`（默认 50）并记 `truncated`；`diagnostics.set(uri, list)` 一次性发布。

- 单例 `DiagnosticCollection`：`createDiagnosticCollection('sqlkit')`，随 `deactivate` dispose；按 URI 增量 `set/delete`，不整表 clear。
- 每个文档维护 `{version, runId, statementRanges, status}`；发布前校验 `document.version` 未变，防止过期结果覆盖新输入。

### 2.3 范围（range）计算与降级

- 解析错误优先用 `location.start.offset`/`location.end.offset`（0-based UTF-16）：`globalStart = stmt.baseOffset + localStart`，`range = new vscode.Range(document.positionAt(globalStart), document.positionAt(globalEnd))`；`stmt.baseOffset = stmt.start + 前导空白长度`（见 §3）。**不要直接使用 `err.location.column`**（1-based 且相对 trim 后文本，CRLF/前导空白下易错）；`document.positionAt` 天然处理 CRLF/BOM/代理对（实测 emoji offset 与 UTF-16 一致）。
- 仅当解析器只给行列时才需自行映射（本次选型不需要）：预建 `lineStarts[]`，`line = upperBound(lineStarts, offset) - 1`，`char = offset - lineStarts[line]`（0-based），`new Position(line, char)`；行号 1-based 仅用于消息文案。
- `end <= start` 时取 `start+1`；`start` 落在行尾/EOF（EOF 错误列 = 行尾+1）时回退到**行内最后一个字符**（`max(lineStart, offset-1)` 起 1 个字符），避免零宽范围看不见。
- 无 offset（配置/内部异常）时退化为语句整段范围；括号不配对范围取未闭合左括号的 1 个字符；未闭合字符串/块注释范围取起始定界符到**所在行行尾**（不涂满后续全文），消息注明起始行列。
- scanner 对所有方言接受 `\'` 转义（PG 解析器实测接受 `'it\'s'`，避免与解析器结论冲突）；解析器可用时若 scanner 报未闭合而解析成功，以解析器为准（宁漏勿误）。

### 2.4 严重级别、source/code 与消息规范

| 项 | 约定 |
|---|---|
| severity | `syntax.lexical` / `syntax.bracket` 恒为 `Error`；`syntax.parse`：完整级跟随配置（默认 `Error`），部分级上限 `Warning`；linter 按 `sqlkit.lint.rules`（默认见 §4） |
| source / code | `source = "SQL Toolkit"`；`code = "syntax.parse" | "syntax.lexical" | "syntax.bracket" | "lint.<rule>"`（产品文档的 `code="syntax"` 细化为规则 ID，首段仍是家族名） |
| 消息 | 走 VS Code 显示语言 nls（zh-cn / en 两套，缺省英文回退）：`SQL 语法错误：在 "FROM" 附近无法解析（期望 ")" 或 ","）`；`字符串未闭合（起始于第 3 行第 12 列）`；`括号不配对：缺少 ")"`；`UPDATE/DELETE 未包含 WHERE 条件` |
| 消息清洗 | 剥离 Peggy `expected` 数组，只保留 found/EOF + 去重后的前 2 个期望 token 作为提示；折叠换行与连续空白；截断到 `maxMessageLength`（默认 160 字符，末尾 `…`）；原始消息仅写输出通道（截 500 字符） |
| 大文件 / 截断 | 超过 `maxFileSizeKB`（默认 512）完全不校验，状态栏 `⊘ 文件过大`；手动校验也遵守并提示可调阈值，不弹错误通知；诊断达 `maxDiagnostics` 时状态栏附加 `…`，输出通道记一条 truncated |

## 3. 多语句拆分策略

`splitStatements(sql, dialect)` 单趟扫描（`probe3.js` 原型 10 组用例全部通过，含 `GO` 分段、`$$`/`$tag$`、TSQL `BEGIN…END`、注释/字符串内分号、纯注释段过滤），输出 `{start, end, text, baseOffset}[]`：`text = sql.slice(start, end).trimStart()`，`baseOffset = start + 被裁掉的前导空白长度`（前导注释保留在 `text` 开头）；纯注释/空白/空 `;` 段按 token 过滤丢弃（`SELECT 1;; -- tail` 只产出 1 条）。

| 场景 | 处理 |
|---|---|
| 普通 `;` | 顶层（括号深度 0、TSQL 块栈为空）切分；`SELECT 1;;` 的空段丢弃 |
| 字符串/引号标识符内 `;` | `'...'`、`"..."`、反引号标识符内不切；`''`/`""`/双反引号双写为转义；`\'` 在所有方言按转义处理（宁漏勿误，见 §2.3）；TSQL `[...]` 内不切 |
| `$$` / `$tag$`（PG） | 识别 `$tag$...$tag$`（`$$...$$` 为无 tag），内部 `;`、`BEGIN...END` 不切；未闭合由词法层报 `syntax.lexical` |
| 注释内 `;` | `-- ...` 到行尾、MySQL `# ...` 到行尾、`/* ... */`（支持嵌套，PG 允许）内的 `;` 不切 |
| `BEGIN...END`（TSQL） | 关键字栈：`BEGIN`/`CASE` 入栈、`END` 出栈；栈非空时 `;` 不切（`BEGIN SELECT 1; SELECT 2; END;` 为 1 条）；`BEGIN TRAN`/`BEGIN TRANSACTION` 不入栈（按单语句处理） |
| `GO`（TSQL） | 独立成行（`^\s*GO\s*;?\s*$`，忽略大小写）时作为批分隔符：在 `GO` 行处结束当前语句段、从下一行重新开始（等价 `;`），不产生空语句，且不把 `SELECT 1\nGO\nBEGIN…` 粘连成一条 |
| `DELIMITER`（MySQL） | 无法可靠切分：检测到行首 `DELIMITER` 即整文件跳过解析（状态栏提示），只做词法检查 |
| 每语句独立校验 | 遍历语句分别 `astify`，一条失败不影响其余语句；第一处错误定位到该语句内（整文件 `astify` 虽也支持多语句，但无法做到失败隔离与 allowlist 跳过） |

**错误偏移换算**：`astify(stmt.text)` 的 `location.start.offset` 以「裁掉前导空白后的语句」为基准（实测四方言一致；带前导注释时注释前的空白被裁、注释本身不裁）→ `globalOffset = stmt.baseOffset + localOffset` → `document.positionAt(globalOffset)`；**不要用未裁剪的 `stmt.start` 直接相加，也不要累加行号**。实测：`SELECT 1;\n  SELECT * FROM t WHERE (a = 1;` 第 2 条 `start = 10`、前导空白 2 → `baseOffset = 12`，解析器报局部 offset 28（指向 `;`）→ 全局 40 → line 2、char 30（1-based 列 31），与整文件解析定位完全一致；CRLF 时 `start = 11`、`baseOffset = 13` → 全局 41 → line 2、char 30，同样一致（`stmt.text`/offset 来自同一原文切片，`\r\n` 计 2 个码元）。

## 4. 内置 linter 规则

实现于 token 流（注释、字符串内容不参与），不依赖 AST；所有规则均可通过 `sqlkit.lint.rules[<id>] = "off" | "information" | "warning" | "error"` 覆盖（`"info"` 作为 `information` 别名），`off` 即关闭。**默认 `error` 只来自语法层**：`syntax.lexical`、`syntax.bracket`（恒开）与 `syntax.parse`（完整级；部分级上限 `warning`）。**linter 规则默认最高 `warning`**：风格/风险规则命中的是合法 SQL，标红违反“宁漏勿误”（产品 D3）；需要更严可自行把 `lint.dml-without-where` 升为 `error`。**默认关闭**：`lint.keyword-case`、`lint.long-line`、`lint.whitespace`。连续逗号（`a,, b`）、列表尾逗号（`SELECT a, FROM t`）、缺表达式等一律由 `syntax.parse` 覆盖，不另设 linter 规则（避免同一位置报两条；解析失败的语句只报一条语法错，正是“解析失败不跑 linter”的收益）。

| 规则 ID | 检查内容（可解释） | 默认级别 | 阶段 | 误报防护 |
|---|---|---|---|---|
| `syntax.parse` | 解析器无法解析该语句 | 完整级 `error`；部分级 `warning` | P0 | 分级上限；allowlist；`DELIMITER`/模板/超大文件跳过 |
| `syntax.lexical` | 字符串/引号标识符/块注释/`$$` 未闭合 | `error`（恒开） | P0 | 识别双写转义与 `\'`；以解析器成功为准；范围只到行尾 |
| `syntax.bracket` | 语句内 `(` `)` `[` `]` 不配对（allowlist 语句/解析器放行时兜底） | `error`（恒开） | P0 | 跳过字符串/注释/引号标识符；TSQL `[ident]` 当整体；已有 `syntax.parse` 时不重复报 |
| `lint.dml-without-where` | `UPDATE`/`DELETE` 语句无顶层 `WHERE`（`TRUNCATE` 不算） | `warning`（可升 `error`） | P0 | `WHERE CURRENT OF` 含 WHERE；`UPDATE … FROM` 仍报（确无过滤）；注释内 WHERE 不计 |
| `lint.select-star` | `SELECT *` 或 `alias.*` | `information` | v0.2 | `COUNT(*)` 不报；`SELECT *` 后紧跟 `FROM` 才算；可 off |
| `lint.cartesian-join` | FROM 顶层逗号连接（`FROM a, b`），或非 `CROSS/NATURAL JOIN` 缺 `ON/USING` | `warning` | v0.2 | 只在括号深度 0 的 FROM 子句；`EXTRACT(x FROM y)` 等函数内 FROM 不受影响；`CROSS JOIN` 豁免 |
| `lint.keyword-case` | 语句内关键字大小写不一致（与 `sqlkit.format.keywordCase` 对齐，`preserve` 时不生效） | `off`（开启后 `information`） | v0.2 | 只查保留字 token；标识符/函数名/别名不参与；默认关闭 |
| `lint.long-line` | 单行字符数 > `sqlkit.lint.longLineLength`（默认 120） | `off`（开启后 `information`） | v0.2 | 默认关闭，避免与格式化器折行策略冲突 |
| `lint.whitespace` | 行尾空格/Tab、缩进 Tab 与空格混用 | `off`（开启后 `information`） | v0.2 | 默认关闭，交给格式化器；不在此规则里改文件 |

- 抑制指令（`ignoreComments=true` 时生效）：`-- sqlkit-disable-next-line <rule|all>`、`-- sqlkit-disable-line` 不产生诊断；注释里的 `SELECT *` 等文本永不参与规则匹配。
- 消息均可解释到“位置 + 原因 + 建议”，例如：`DELETE 未包含 WHERE 条件（将影响整表；确需全表删除可用 sqlkit.lint.rules 关闭 lint.dml-without-where）`。

## 5. VS Code 侧交互

| 通道 | 设计 |
|---|---|
| 问题面板（Problems） | 诊断按文件聚合、按行定位、带 `code`（可点击看规则名）；保存/手动校验后一次性 `set`；markdown 不主动打开；状态栏 QuickPick 提供“查看问题”（`workbench.actions.view.problems`） |
| Code Action（可选，v0.2） | 光标位于诊断处：`格式化当前语句`（调用 `sqlkit.formatStatement`）、`切换方言为 <候选> 并重新校验`（仅 auto 模式且 `syntax.parse` 错误时，候选由内容特征给出）、`禁用 lint.<rule>（工作区）`（写 `sqlkit.lint.rules`）；MVP 只保证命令 `sqlkit.formatStatement` 可用 |
| 状态栏 | 语言选择器旁单条 `StatusBarItem`（`sqlkit.dialect.statusBar=true` 时显示）：`SQL ✓ MySQL`；有错误 `SQL ✗ 1 MySQL`（`statusBarItem.errorBackground/errorForeground`）；仅警告 `SQL ⚠ 2 MySQL`（警告色，产品 §3.2 的补充态）；校验中 `SQL … MySQL`；跳过 `SQL ⊘ 文件过大 (MySQL)` / `SQL ⊘ 校验暂不支持 (BigQuery)`；tooltip 显示 `1 error · 2 warnings · 3 statements · 12 ms`；点击出 QuickPick（重新校验 / 切换方言 / 查看问题 / 打开设置），与产品 §3.2 一致 |
| 命令 | `sqlkit.validateDocument`（校验当前 SQL 文件）：取消防抖、强制校验、重置手动后的摘要、记录日志；不可校验时给出原因（文件过大/方言不支持/模板/DELIMITER） |
| 输出通道 | 复用单一 `SQL Toolkit` 通道，前缀 `[validator]`：每次校验记录 `dialect=postgresql tier=full stmts=3 time=8ms errors=1 warnings=0 skipped=no`；失败时记 `stmt#2 offset=40 raw="Expected ..."`（截 500 字符）；onType 日志仅在诊断集合变化时写，避免刷屏 |
| 通知 | 不因 onType 弹窗；仅手动校验摘要、首次遇到不支持方言（一次性，可“不再提示”）、配置错误（枚举非法按默认值回退并写日志） |

## 6. 配置项设计（校验相关；`sqlkit.` 前缀，均热生效）

产品文档已有 7 项直接沿用；标「新增」的 5 项需产品/工程确认后合并进 `round1-product.md` 的配置总表。

| 配置项 | 类型 | 默认值 | 枚举 / 范围 | 说明 |
|---|---|---|---|---|
| `sqlkit.lint.enable` | boolean | `true` | — | 诊断总开关；关=清空全部诊断并停用状态栏校验态（沿用） |
| `sqlkit.lint.run` | string | `onType` | `onType` / `onSave` / `manual` | 触发时机；`onType` 仍保留打开时首检与保存时全量（沿用） |
| `sqlkit.lint.delay` | integer | `300` | 0–2000 | onType 解析层防抖毫秒；词法层不受防抖影响（沿用） |
| `sqlkit.lint.severity` | string | `error` | `error` / `warning` / `information` | 完整级解析错误级别；部分级上限 `warning`；词法/括号错误恒为 `error`（沿用，语义细化） |
| `sqlkit.lint.rules` | object | `{}` | 键为规则 ID，值为 `off`/`information`/`warning`/`error`（`info` 别名） | 覆盖 §4 默认值；未列出的用内置默认；`syntax.lexical`/`syntax.bracket` 不可关（新增） |
| `sqlkit.lint.maxDiagnostics` | integer | `50` | 1–200 | 单文件上限，超出截断并状态栏/日志提示（沿用） |
| `sqlkit.lint.maxFileSizeKB` | integer | `512` | 16–8192 | 超过则整体跳过（实测 256 KB/2222 条：拆分+词法 22 ms、解析约 1.3 s；512 KB 约 2.6 s，靠 §2.2 分片让出事件循环；若用户反馈卡顿则降到 256）（沿用） |
| `sqlkit.lint.unsupportedDialect` | string | `skip` | `skip` / `warn` | 「无」级别方言：静默跳过或首次提示（沿用） |
| `sqlkit.lint.maxMessageLength` | integer | `160` | 40–1000 | 单条诊断消息最大字符数，超出截断（新增） |
| `sqlkit.lint.ignoreComments` | boolean | `true` | — | 注释内不跑 linter、不匹配规则；启用 `-- sqlkit-disable*` 抑制指令（新增） |
| `sqlkit.lint.skipTemplates` | boolean | `true` | — | 命中 `{{`/`{%`/`${` 时跳过整文件（Jinja/dbt/模板），状态栏 `⊘ 模板文件`（新增） |
| `sqlkit.lint.longLineLength` | integer | `120` | 40–500 | `lint.long-line` 阈值；规则默认关闭（新增） |

约定：字符串内容永远不参与 linter（无需配置）；占位符实测在对应方言均可被 node-sql-parser 接受（MySQL `?`/`:id`/`@id`、PG `$1`/`:name`、SQLite `?`/`:name`/`@x`/`$y`、TSQL `@p`），无需额外开关；`${...}` 走模板跳过；`sqlkit.format.paramTypes` 的占位符语义与校验共享，不重复定义。

## 7. 测试用例清单（`@vscode/test` 或纯核心单测 + 适配层集成）

| ID | 类别 | 输入 / 配置 | 期望 |
|---|---|---|---|
| T01 | 方言路由 | `SELECT id FROM t LIMIT 1, 2;`，`dialect=mysql` → 再切 `postgresql` | mysql：0 诊断；postgresql：1 条 `syntax.parse`，范围落在逗号（实测 offset 24、char 24、1-based 列 25） |
| T02 | 方言路由 | `SELECT TOP 10 [id] FROM [dbo].[t];`，`transactsql` → 再切 `mysql` | transactsql：0 诊断；mysql：1 条 `syntax.parse`（`TOP` 被报错），`source="SQL Toolkit"` |
| T03 | 方言路由 | `SELECT id::text FROM t WHERE id=$1;`，`postgresql` | 0 诊断；`$1`、`::` 不误报（与 formatter generic 的失败对比） |
| T04 | 多语句+前导空白偏移 | `SELECT 1;\n  SELECT * FROM t WHERE (a = 1;`，mysql | 仅 1 条 `syntax.parse`，line 2、char 30（0-based，范围 30–31，1-based 列 31），第 1 条不报；改 CRLF 仍为 line 2、char 30 |
| T05 | 多语句隔离 | `SELECT FROM users;\nSELECT 1;`，mysql | 1 条错误（line 1），第 2 条不连带报错；诊断数 = 1 |
| T06 | 字符串内分号 | `SELECT ';' AS x; SELECT 2;`，mysql | 拆分 2 条；0 诊断 |
| T07 | dollar-quoted | `CREATE FUNCTION f() RETURNS int AS $fn$ BEGIN RETURN 1; END; $fn$ LANGUAGE plpgsql;\nSELECT 1;`，postgresql | 拆分 2 条（不在 `$fn$` 内切分）；0 诊断 |
| T08 | 注释内分号 | `-- a; b\nSELECT 1; /* c; d */ SELECT 2;`，mysql | 拆分 2 条；0 诊断；纯注释段不产出语句 |
| T09 | TSQL 块/GO | `SELECT 1\nGO\nBEGIN SELECT 1; SELECT 2; END;\nGO\nCOMMIT;`，transactsql | `GO` 被丢弃；`BEGIN…END` 为 1 条（allowlist）；共 3 条语句；0 诊断（不因 `GO`/`BEGIN` 误报） |
| T10 | 误报防护（allowlist） | `PRAGMA table_info(t);`，sqlite；`DO $$ BEGIN NULL; END $$;`，postgresql | 均不调用解析器、仅词法；0 诊断 |
| T11 | 误报防护（部分级） | `INSERT INTO t (a) VALUES (1) ON CONFLICT(a) DO UPDATE SET a = excluded.a;`，sqlite | 仅 `warning`（绝不 `error`），1 条 `syntax.parse`；文档/README 标为已知盲点 |
| T12 | 词法兜底 | `SELECT * FROM t /* unclosed`，mysql | 1 条 `syntax.lexical`（`error`，优先于 `syntax.parse`），范围 `/*` 至行尾；formatter 对该输入会“格式化成功”，可见兜底层不可省 |
| T13 | 词法边界 | `SELECT 'it\'s' AS s;`，postgresql；`SELECT '😀', a,, b FROM t;`，mysql | 前者 0 诊断（解析器接受 `\'`，scanner 不误报）；后者 1 条 `syntax.parse`，位置指向第二个逗号（offset 15，char 15） |
| T14 | linter 与抑制 | `DELETE FROM users;` → 加 `WHERE id=1`；`SELECT '-- not comment' AS s;`；注释里 `-- SELECT * FROM x` | 首条 1 条 `lint.dml-without-where`（warning）；后两条 0 诊断（字符串/注释内容不参与） |
| T15 | 规则配置 | `DELETE FROM users;`，`sqlkit.lint.rules={"lint.dml-without-where":"off"}`；再设 `"error"` | `off`：0 诊断；`error`：1 条 `Error`，code 不变 |
| T16 | 模板/方言跳过 | `SELECT {{ col }} FROM t;`，mysql；`SELECT * FROM UNNEST([1,2]);`，bigquery | 均 0 诊断、状态栏 `⊘`；输出通道各有 1 条跳过原因；不调用解析器 |
| T17 | 大文件与截断 | 构造 600 KB 文件（>512 KB）；另 60 条 `SELECT FROM t;`（上限 50） | 前者 0 诊断、`⊘ 文件过大`、解析耗时 0 ms；后者 50 条诊断并标记 truncated |
| T18 | 生命周期 | 打开→输入→保存→关闭；输入后 100 ms 关闭文档；配置变更切换方言 | 关闭后无 timer 触发、诊断删除；过期 run 不覆盖新诊断；配置变更后按新方言重算；`deactivate` 后无残留 timer/disposable |

## 8. 与其他角色的争议点

| # | 争议点 | 分歧 | 我的推荐与理由 |
|---|---|---|---|
| D1 | GPL 解析器能否使用 | 工程可能偏好 `sql-parser-cst` 的 CST/位置范围；产品文档已承诺 MIT | **不用**。GPL-2.0-or-later 与 MIT 不兼容（需整体 GPL-3.0 并开源），企业环境可能禁装；实测它 MySQL 建表选项/`UPDATE JOIN` 失败、无 TSQL、`$1` 需配置，技术上也劣于 node-sql-parser；CST 的位置范围可用我方案替换（词法 token + 语句边界） |
| D2 | 是否集成外部 `sqlfluff` 作为可选增强 | 有人希望“规则多”；产品明确“纯离线、零外部依赖、不做 Python/CLI” | **MVP 不集成**，保持零依赖与信任；README 的 FAQ 可说明“与 sqlfluff 插件可共存，但本扩展不调用外部进程”。若 v1.0 后要做，必须显式 opt-in、独立设置、失败即回退，且不进入默认校验链路 |
| D3 | 校验默认的激进程度（`sqlkit.lint.severity` 统一 `error` vs 分级） | 产品文档写“仅确定性错误报 Error”，但配置只有单一 `severity=error`；实测 SQLite 7/10、TSQL 11/15，会把合法 `ON CONFLICT`、`OUTPUT`、`MERGE` 标红（`BEGIN…END`/事务控制靠 allowlist 才豁免），与“宁漏勿误”矛盾 | **按方言分级**：完整级 `error`，部分级硬上限 `warning`；`ON CONFLICT`/`OUTPUT`/事务控制等盲点写进 README 能力矩阵；若产品坚持单一 `error`，则把默认值改为 `warning`（两者取其一，不能既 `error` 又不分级） |
| D4 | 是否做 LSP / 独立语言服务器 | 社区有 LSP 形态样例；产品“明确不做完整语言服务器”，但格式化/校验/未来 CLI 可复用核心 | **不做进程级 LSP**。把拆分、词法、解析、linter 放在 `src/core/validator`（不 import `vscode`，纯函数输入文本+方言+配置 → 输出 `{diagnostics, status}`），VS Code 侧只做事件与 `positionAt` 映射；这样以后要 LSP/CLI 可直接复用核心，而无须现在承担进程/IPC/打包成本 |
