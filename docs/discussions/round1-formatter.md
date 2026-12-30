# Round 1 · 格式化引擎实测报告：sql-formatter@15.10.1

> 角色：格式化引擎架构师。所有结论来自本机实际安装运行，不依赖记忆。实测环境：Windows，Node v22.23.4，npm 10.9.9；探测目录 `.tmp-formatter-probe/`（`probe1.js`–`probe7.js`、`probe3-perf.js`、`probe4-scale.js`，均 `require('sql-formatter')`）。
> 代码依据：`node_modules/sql-formatter/dist/cjs/{sqlFormatter,FormatOptions,validateConfig,index}.d.ts|.js`、`formatter/Formatter.js`、`formatter/config.js`、`lexer/TokenizerEngine.js`、`parser/createParser.js`、`lexer/Tokenizer.js:58`、`README.md`。
> 参考插件：`sql-formatter-org/sql-formatter-vscode` master（package.json 4.2.7，`src/{extension,config,SqlFormattingProvider,formatEditorText,formatSelection,sqlDialects}.ts`）。
> 命名对齐 `round1-product.md`：设置前缀统一用 **`sqlkit.`**。默认值凡与产品文档不同处均显式标注。

## 1. API 表面与选项全集

包导出（实测 `Object.keys`）：`supportedDialects, format, formatDialect, expandPhrases, ConfigError, bigquery, clickhouse, db2, db2i, duckdb, hive, mariadb, mysql, tidb, n1ql, plsql, postgresql, redshift, spark, sqlite, sql, trino, transactsql, singlestoredb, snowflake`。签名：`format(query, cfg?: FormatOptionsWithLanguage): string`，`formatDialect(query, { dialect, ...cfg })`，`format` 缺省 `language: 'sql'`。

**`FormatOptions` 全集（15.10.1 的 `FormatOptions.d.ts`，逐项实测）**——注意：本版本选项比旧版文档/任务设想少得多，`tabulateAlias / commaPosition / operatorPosition / parentheses / lineWidth` **全部不存在**（见 1.2）。

| # | 选项 | 类型 | 库默认 | 可选值 / 约束（实测） | 参考插件暴露 | 本扩展（`sqlkit.*`） |
|---|---|---|---|---|---|---|
| 1 | `tabWidth` | number | `2` | ≥1 的整数；`0`→无缩进，`1.5`→按小数截断取 1 空格，`-2`→`RangeError: Invalid count value: -2` | 间接（`ignoreTabSettings`+`tabSizeOverride`，或取 `formattingOptions.tabSize`） | `sqlkit.format.indentMode`+`indentSize` 派生 |
| 2 | `useTabs` | boolean | `false` | true 时每级缩进为 `\t`；非布尔真值（如 `'yes'`）被当真；tabular 风格下被忽略 | 间接（`insertSpacesOverride` / `formattingOptions.insertSpaces`） | 同上派生 |
| 3 | `keywordCase` | `'preserve'\|'upper'\|'lower'` | `'preserve'` | 非法值（如 `'bogus'`）→ `TypeError: Cannot read properties of undefined (reading 'startsWith')` | 是 | `sqlkit.format.keywordCase`（产品默认 `upper`，库默认 `preserve`） |
| 4 | `dataTypeCase` | 同上 | `'preserve'` | 同上 | 是 | `sqlkit.format.dataTypeCase`（产品默认 `upper`） |
| 5 | `functionCase` | 同上 | `'preserve'` | `count(*)`→`COUNT(*)`；带 schema 的 `public.my_func` 不识别为函数 | 是 | `sqlkit.format.functionCase` |
| 6 | `identifierCase` | 同上 | `'preserve'` | 实验性；引号标识符 `"ColA"` 保持，未加引号的才改 | 是 | `sqlkit.format.identifierCase` |
| 7 | `indentStyle` | `'standard'\|'tabularLeft'\|'tabularRight'` | `'standard'` | README 明标 **deprecated**；tabular* 固定 10 空格缩进，无视 `useTabs`/`tabWidth`；非法值不报错但输出错乱（`'bogus'` 输出 `'   select\n  a\n     from...'`） | 是 | **不暴露**（内部固定 `'standard'`） |
| 8 | `logicalOperatorNewline` | `'before'\|'after'` | `'before'` | before：`and y = 2` 换行前置；after：`and` 留在行尾 | 是 | `sqlkit.format.logicalOperatorNewline` |
| 9 | `expressionWidth` | number | `50` | 括号内表达式折行阈值，正整数；`<=0` 抛 `ConfigError: expressionWidth config must be positive number. Received 0 instead.` | 是（minimum 0，但 0 会被库拒绝） | `sqlkit.format.expressionWidth`（映射时 `Math.max(1, …)`） |
| 10 | `linesBetweenQueries` | number | `1` | 语句间换行数 = `'\n'.repeat(n+1)`：`1`→1 空行，`0`→紧邻换行，`2`→2 空行；`-1` 不报错且语句粘连（0 换行）；`0.5` 按 0；`NaN` 粘连 | 是（minimum 0） | `sqlkit.format.linesBetweenQueries`（映射时取整并下限 0） |
| 11 | `denseOperators` | boolean | `false` | true：`a+b*c`、`x=1` 去空格；`-` 等保持安全间距 | 是 | `sqlkit.format.denseOperators` |
| 12 | `newlineBeforeSemicolon` | boolean | `false` | true：`;` 独占一行 | 是 | `sqlkit.format.newlineBeforeSemicolon` |
| 13 | `params` | `string[] \| Record<string,string>` | 无 | 占位符替换值；值必须全是字符串（否则 `console.warn` 后 `TypeError: item.startsWith is not a function`）；位置参数用数组（仅 `positional:true` 方言）；`$1` 用 `{1:'x'}`，`@a`/`:a` 键名**不含前缀**（`{a:'x'}`）；缺键 → `TypeError: Cannot read properties of undefined (reading 'startsWith')` | **否** | **不暴露**（编辑器场景无值可填；校验器也无需） |
| 14 | `paramTypes` | `ParamTypes` | 无（用方言默认） | `{positional?:boolean; numbered?:('?'\|':'\|'$')[]; named?:(':'\|'@'\|'$')[]; quoted?:同上; custom?:{regex:string;key?(text):string}[]}`；`custom[].regex:''` → `ConfigError`；非法正则 → `SyntaxError: Invalid regular expression`（未捕获包装）；`{}` 等同不传 | 是（`object`，无 schema） | `sqlkit.format.paramTypes`（与校验器共用；空对象归一为 `undefined`） |

**1.2 已移除 / 不存在的选项（实测）**

| 传入的选项 | 实测行为 | 结论 |
|---|---|---|
| `tabulateAlias`、`commaPosition`、`multilineLists`、`newlineBeforeOpenParen`、`newlineBeforeCloseParen`、`aliasAs` | 抛 `ConfigError: "<name> config is no more supported."`（`validateConfig.js` 的 `removedOptions` 列表） | 禁止透传给库；不要写进 settings |
| `operatorPosition`、`parentheses`、`lineWidth` | 不报错、**静默忽略**，输出与不传逐字节相同 | 本版本根本没有这些选项；需求中的"lineWidth 等"应删除 |
| 任意未知键（如 `{foo:1}`） | 静默忽略 | 库不做未知键校验，配置校验由扩展自己负责 |

**1.3 校验缺口（封装层必须兜底）**：`keywordCase` 等大小写非法 → `TypeError`；`indentStyle` 非法 → 错乱输出不报错；`linesBetweenQueries` 负数/小数/NaN → 静默错乱；`tabWidth` 负数 → `RangeError`；`expressionWidth:'50'`（字符串）被接受；`format(query, null)` → `TypeError`（`{}` 或 `undefined` 正常）；`format(123)` → `Error: Invalid query argument. Expected string, instead got number`。→ 扩展侧用 JSON Schema `enum/minimum/type` + 运行时 clamp 双保险。

## 2. 方言（`language` 值）与自动检测

运行时实测 `supportedDialects`（21 个值 = 20 个方言 + 1 个别名）：`bigquery, clickhouse, db2, db2i, duckdb, hive, mariadb, mysql, n1ql, plsql, postgresql, redshift, spark, sqlite, sql, tidb, trino, transactsql, tsql, singlestoredb, snowflake`。
- `tsql` 是 `transactsql` 别名，输出逐字节相同；`sql` 为缺省。
- **`pgsql`、`postgres`、`oracle`、`mssql`、`presto` 均抛 `ConfigError: Unsupported SQL dialect: <x>`**；`language: ''` 同样抛；`language: null` 或省略回退 `sql`。`clickhouse`、`tidb` 在库中存在，但 `round1-product.md` 的 19 方言枚举漏了 `clickhouse`（建议补为 20 或标"实验性"）；参考插件枚举也漏了 `clickhouse` 且只列 `transactsql`。

| VS Code languageId（内置 + 常见扩展） | 文件扩展名建议 | `sql-formatter` language |
|---|---|---|
| `sql`（内置，`.sql` 默认） | `.sql .ddl .dml` | 不直接映射，走推理链（最终兜底 `sql`） |
| `mysql` / `mariadb` | `.mysql` | `mysql` / `mariadb` |
| `pgsql`、`postgres`、`postgresql` | `.pgsql .psql` | `postgresql` |
| `mssql`、`tsql`、`sqlserver` | `.tsql` | `transactsql` |
| `plsql`、`oraclesql`、`oracle`（Oracle 扩展常用） | `.plsql .pks .pkb` | `plsql` |
| `sqlite`、`sqlite3` | `.sqlite .sqlite3` | `sqlite` |
| `bigquery`、`sql-bigquery` | `.bq .bigquery` | `bigquery` |
| `snowflake`、`snowflake-sql` / `redshift` | `.snowflake` / `.redshift` | `snowflake` / `redshift` |
| `hive`、`hql`、`hive-sql` | `.hql` | `hive` |
| `spark`、`sparksql`、`spark-sql` / `db2`、`db2i`、`duckdb` / `tidb`、`clickhouse` | — | `spark` / `db2`、`db2i`、`duckdb` / `tidb`、`clickhouse` |
| `n1ql` / `singlestoredb`、`singlestore` | `.n1ql` | `n1ql` / `singlestoredb` |
| `trino`、`presto`、`prestosql` | — | `trino`（README 称兼容 Presto） |

说明：参考插件只注册了 10 个 languageId（`sql, plsql, mysql, postgres, hql, hive-sql, snowflake, snowflake-sql, sql-bigquery, sqlite`），且"auto-detect"仅读 languageId（见 `src/sqlDialects.ts`、`SqlFormattingProvider.ts`）。多数方言 languageId 只有在用户装了对应语言扩展时才存在，否则全是 `sql`——所以**内容启发式是必需项，不是锦上添花**。

**推理链（优先级从高到低）**
1. `sqlkit.dialect` 显式值（非 `auto`）：直接映射（`tsql`→`transactsql`），非法值回退下一级并记日志。
2. VS Code `document.languageId` 查表（非通用 `sql` 才命中）。
3. 文件扩展名查表（仅当 languageId 为 `sql`/`plaintext`）。
4. 内容启发式 + 试解析评分（仅当 `sqlkit.dialect.autoDetect: true`）：候选集 `[transactsql, postgresql, mysql, plsql, bigquery, sqlite, spark, snowflake]`，取文档前 4KB（截到语句边界），逐个 `format()`：只有 1 个成功 → 选它；多个成功 → 用词法信号裁决；全部成功 → 保持 `sql`。
5. 兜底 `sql`，状态栏显示"方言：SQL (通用)"。

**试解析证据（probe5.js，"OK"=能格式化，"ERR"=抛错）**

| 样本 | sql | mysql | postgresql | tsql | plsql |
|---|---|---|---|---|---|
| `select [id] from [dbo].[t]` | ERR | ERR | ERR | **OK** | ERR |
| `select a::int from t` | ERR | ERR | **OK** | OK | ERR |
| `` select `id` from `t` `` | OK | **OK** | ERR | ERR | ERR |
| `select * from t where a = @p` | ERR | OK | OK | **OK** | OK |
| `select * from t where a = $1` | ERR | OK | **OK** | ERR | ERR |
| `select 1 # c` | ERR | **OK** | OK | OK | ERR |
| `select * from t limit 10` | OK | OK | OK | OK | OK |
| `select top 10 * from t` | OK | OK | OK | OK | OK |

**风险**：① 大量语句在所有方言下都能解析（`LIMIT`、`TOP`、`ILIKE`、`ENGINE=`、`RETURNING` 实测在 5 个方言里全是 OK），试解析只能区分"强特征"方言，不能当唯一依据；② 误判会静默改变关键字/函数/类型集合与大小写行为（如 pg 的 `ILIKE` 在 mysql 下被当标识符），仅在强特征（`[id]`、`::`、反引号、`#`）命中时才值得覆盖 `sql`；③ 试解析本身有成本（约 7ms/KB）且失败时错误串最长 82KB → 只取前 4KB 样本、丢弃错误文本、按 `document.version` 缓存结果；④ 试解析失败的方言顺序会引入偏好（`@p` 在 mysql/pg/tsql 都能过，应结合 `#`、`TOP`、`::` 等联合判断）；⑤ 不得用文件名猜方言去覆盖显式设置或非 `sql` 的 languageId。

## 3. 运行行为实测（错误、分号、换行、CRLF、注释）

| 主题 | 实测结果（probe1/2/5/6） | 封装层对策 |
|---|---|---|
| 词法错误（未闭合字符串、非法字符、tsql 未闭合 `[`） | `Error`，消息 `Parse error: Unexpected "'oops\nfrom" at line 2 column 3.\nSQL dialect used: "postgresql".`；`sql` 方言时第二行换成 `This likely happens because you're using the default "sql" dialect...`；**无** `line/col` 属性，位置只在消息文本里 | 用 `/at line (\d+) column (\d+)/` 解析后自行构造带位置的提示 |
| 语法错误（缺右括号、多余 `)`、窗口函数缺括号、100KB 文件末尾缺括号） | `Error`（nearley），消息形如 `Parse error at token: «EOF» at line 4 column 12\nUnexpected EOF token: {...}. Instead, I was expecting to see one of the following: ...`，**实测长度 43,263–82,381 字符**；错误对象带自有属性 `offset`、`token`（无 `line/col`） | 只取首个 `\n` 前的行 + 截断到 ≤200 字符展示；完整消息进 OutputChannel；`offset` 可映射回文档偏移 |
| 歧义文法（源码存在，本次未触发） | `Error: Parse error: Ambiguous grammar\n<JSON>`（`createParser.js:37`） | 同上，截断处理 |
| **非法 SQL 不报错（重要）** | `SELECT FROM WHERE`、`SELECT * FRM t`、`select a, b, from t where x = = 1`（双等号）、`select 1 /* oops`（被拆成 `/` `*` 运算符）等均"格式化成功" | **校验角色注意：不能用 `format()` 是否抛错做语法校验**；本扩展格式化的失败提示只覆盖词法/括号类错误 |
| 末尾分号 | 保留原样：有 `;` 输出以 `;` 结尾，无则不添加；`select 1;;` → `select\n  1;\n\n;`（多余分号变独立语句） | 不额外增删分号 |
| 首尾空白 / 末尾换行 | 输出 `trimEnd()`，**永不带末尾换行**；输入首尾空白、换行、tab 全被去掉；`'\n\nselect a from t\n\n'` → `"select\n  a\nfrom\n  t"` | 输入若以换行结尾则输出补回 1 个 EOL（参考插件 `formatEditorText.ts` 同做法） |
| 多语句 | `linesBetweenQueries=1` → `"select\n  1;\n\nselect\n  2;"`；`0` → 单换行；`2` → 2 空行；语句间空行数 = `n` | 直接交给 `linesBetweenQueries`，不自己拼接语句 |
| 空串 / 纯注释 | `''`、`'   \n\t '` → `''`；`'-- just a comment'` → 原样；`'/* block */'` → 原样；`'-- c1\n;'` → 原样 | 输入非空而输出为空时不写回（防清空文档） |
| CRLF | 输出**恒为 LF**（`format('select a,\r\n  b\r\nfrom t\r\n')` 无 `\r`）；被 disable 区块内的 `\r\n` 会**原样保留**，产生混合 EOL | 统一为 `\n` 再格式化，结束后按 `document.eol` 转回；不要让库接触原始 `\r` |
| 原生忽略指令 | **支持**：`/* sql-formatter-disable */` … `/* sql-formatter-enable */`（`lexer/Tokenizer.js:58`，大小写敏感、块注释内空格可有可无），区块内**不解析、逐字节保留**；未闭合则保护到文件末尾；可出现在语句中间；`-- sql-formatter-disable` 行注释**不生效** | 作为"精确忽略"的一等能力暴露给用户，保留原始字节（含 CRLF，封装层统一 EOL 时也不动它） |
| 行注释忽略指令 | 库无原生支持；`-- sql-formatter: off` 被当普通注释，后续 SQL 照常格式化 | 本扩展自实现（见 5.4） |
| `params` / `paramTypes` | 占位符默认不替换（`?`、`:id` 原样保留）；未设置的占位符原样输出；键名不含前缀；缺键/非字符串值抛 `TypeError` | 不暴露 `params`；`paramTypes` 透传前校验结构，`custom[].regex` 先试编译 |

各 IANA 默认 `paramTypes`（源码核对，供校验器共用）：`sql/mysql/mariadb/tidb/trino` = `{positional:true}`；`postgresql/redshift` = `{numbered:['$']}`；`transactsql` = `{named:['@'],quoted:['@']}`；`plsql` = `{numbered:[':'],named:[':']}`；`bigquery` = `{positional:true,named:['@'],quoted:['@']}`；`sqlite` = `{positional:true,numbered:['?'],named:[':','@'],custom:[$name…]}`；`duckdb` = `{positional:true,numbered:['$'],quoted:['$'],named:['$']}`；`n1ql` = `{positional:true,numbered:['$'],named:['$']}`；`db2/db2i` = `{positional:true,named:[':']}`；`clickhouse` = `{custom:[{name:Type} 形式]}`；`hive/spark/snowflake/singlestoredb` = 无（snowflake 把 `$1` 当标识符原样输出；hive/spark 中 `$1` 直接词法报错）。

## 4. 面向本扩展的配置模型（TypeScript）

```ts
export type CaseRule = 'preserve' | 'upper' | 'lower';
export type IndentMode = 'editor' | 'spaces' | 'tabs';
export type FormatterPreset = 'standard' | 'compact' | 'expanded' | 'keywordLower' | 'custom';

export interface FormatterSettings {
  dialect: 'auto' | SqlLanguage;                 // sqlkit.dialect（20 方言 + auto；'tsql' 归一为 transactsql）
  dialectAutoDetect: boolean;                    // sqlkit.dialect.autoDetect
  enable: boolean;                               // sqlkit.format.enable
  onSave: boolean;                               // sqlkit.format.onSave
  preset: FormatterPreset;                       // sqlkit.format.preset（新增，默认 standard）
  keywordCase: CaseRule;                         // sqlkit.format.keywordCase
  dataTypeCase: CaseRule;                        // sqlkit.format.dataTypeCase
  functionCase: CaseRule;                        // sqlkit.format.functionCase
  identifierCase: CaseRule;                      // sqlkit.format.identifierCase
  indentMode: IndentMode;                        // sqlkit.format.indentMode（editor|spaces|tabs）
  indentSize: number;                            // sqlkit.format.indentSize（1–8）
  logicalOperatorNewline: 'before' | 'after';    // sqlkit.format.logicalOperatorNewline
  expressionWidth: number;                       // sqlkit.format.expressionWidth（1–500；0 会被库拒绝）
  linesBetweenQueries: number;                   // sqlkit.format.linesBetweenQueries（0–10）
  denseOperators: boolean;                       // sqlkit.format.denseOperators
  newlineBeforeSemicolon: boolean;               // sqlkit.format.newlineBeforeSemicolon
  paramTypes: ParamTypes;                        // sqlkit.format.paramTypes（{} = 用方言默认）
  ignoreDirectives: boolean;                     // sqlkit.format.ignoreDirectives（新增，默认 true）
  maxFileSizeKB: number;                         // sqlkit.format.maxFileSizeKB（新增，默认 512）
  indentStyle?: 'standard';                      // 库选项已 deprecated，内部固定，不写入 package.json
  explicit?: Partial<FormatterSettings>;         // 非配置项：由 inspect() 计算出的"用户显式设置"，覆盖 preset
}
```

**默认值表（`sqlkit.` 前缀，全部 `scope: language-overridable`，热生效）**

| VS Code configuration key | 传给库的字段 | 默认值 | 说明 |
|---|---|---|---|
| `sqlkit.dialect` | `language` | `auto` | 枚举 = `auto` + 20 方言（含 `clickhouse`；不要用 `tsql` 做枚举值） |
| `sqlkit.dialect.autoDetect` | —（影响 language 解析） | `true` | 关闭后仅 languageId/扩展名 |
| `sqlkit.format.enable` | — | `true` | false 时不注册 provider |
| `sqlkit.format.onSave` | — | `false` | 见争议点 3 |
| `sqlkit.format.preset` | 覆盖下表的预设层 | `standard` | `standard / compact / expanded / keywordLower / custom` |
| `sqlkit.format.keywordCase` | `keywordCase` | `upper`（库默认 `preserve`） | 显式用户值优先于 preset |
| `sqlkit.format.dataTypeCase` | `dataTypeCase` | `upper`（库默认 `preserve`） | 同上 |
| `sqlkit.format.functionCase` | `functionCase` | `preserve` | |
| `sqlkit.format.identifierCase` | `identifierCase` | `preserve` | 描述标注"实验性" |
| `sqlkit.format.indentMode` | `tabWidth`+`useTabs` | `editor` | `editor`→`tabWidth=formattingOptions.tabSize, useTabs=!formattingOptions.insertSpaces`；`spaces`→`indentSize,false`；`tabs`→`indentSize,true` |
| `sqlkit.format.indentSize` | `tabWidth` | `2` | `indentMode!=='editor'` 时生效，clamp 1–8 |
| `sqlkit.format.expressionWidth` | `expressionWidth` | `50` | 映射 `Math.max(1, Math.floor(v))`（schema 写 `minimum: 1`，若坚持 0–500 则 0→1 并在描述说明） |
| `sqlkit.format.linesBetweenQueries` | `linesBetweenQueries` | `1` | 语义 = 语句间空行数；映射 `Math.max(0, Math.floor(v))` |
| `sqlkit.format.logicalOperatorNewline` | `logicalOperatorNewline` | `before` | |
| `sqlkit.format.denseOperators` | `denseOperators` | `false` | |
| `sqlkit.format.newlineBeforeSemicolon` | `newlineBeforeSemicolon` | `false` | |
| `sqlkit.format.paramTypes` | `paramTypes` | `{}` | 空对象/缺省不传；`custom[].regex` 校验可编译且非空 |
| `sqlkit.format.ignoreDirectives` | — | `true` | 支持 `-- sql-formatter: off/on`（原生块注释指令始终有效） |
| `sqlkit.format.maxFileSizeKB` | — | `512` | 超出时手动格式化弹窗确认/保存时跳过 |
| （不设） | `params`、`indentStyle`、`tabWidth`/`useTabs` 直配 | — | 均不暴露：`params` 编辑器场景无值可填；`indentStyle` 已 deprecated（内部固定 `'standard'`）；缩进由 `indentMode`+`indentSize`+编辑器选项派生，避免参考插件"3 个缩进设置"的冗余 |

**映射函数设计**（纯函数、可单测；preset 为底层，用户显式值覆盖之）

```ts
const FORMAT_DEFAULTS = { keywordCase: 'upper', dataTypeCase: 'upper', functionCase: 'preserve', identifierCase: 'preserve',
  logicalOperatorNewline: 'before', expressionWidth: 50, linesBetweenQueries: 1, denseOperators: false, newlineBeforeSemicolon: false } as const;

const PRESETS: Record<Exclude<FormatterPreset, 'custom'>, Partial<typeof FORMAT_DEFAULTS>> = {
  standard:     {},
  compact:      { keywordCase: 'preserve', dataTypeCase: 'preserve', denseOperators: true, logicalOperatorNewline: 'after', expressionWidth: 120, linesBetweenQueries: 0 },
  expanded:     { keywordCase: 'upper', dataTypeCase: 'upper', expressionWidth: 20, newlineBeforeSemicolon: true, linesBetweenQueries: 2 },
  keywordLower: { keywordCase: 'lower', dataTypeCase: 'lower', functionCase: 'lower' },
};

export function buildFormatOptions(s: FormatterSettings, editor: { tabSize: number; insertSpaces: boolean }, language: SqlLanguage): FormatOptionsWithLanguage {
  const eff = { ...FORMAT_DEFAULTS, ...PRESETS[s.preset === 'custom' ? 'standard' : s.preset], ...s.explicit };
  const useTabs = s.indentMode === 'tabs' || (s.indentMode === 'editor' && !editor.insertSpaces);
  return {
    language,
    tabWidth: clampInt(s.indentMode === 'editor' ? editor.tabSize : s.indentSize, 1, 8),
    useTabs,
    keywordCase: eff.keywordCase, dataTypeCase: eff.dataTypeCase, functionCase: eff.functionCase, identifierCase: eff.identifierCase,
    indentStyle: 'standard',
    logicalOperatorNewline: eff.logicalOperatorNewline,
    expressionWidth: Math.max(1, Math.floor(eff.expressionWidth)),      // 库对 <=0 抛 ConfigError
    linesBetweenQueries: Math.max(0, Math.floor(eff.linesBetweenQueries)), // 负数会让语句粘连
    denseOperators: eff.denseOperators,
    newlineBeforeSemicolon: eff.newlineBeforeSemicolon,
    paramTypes: s.paramTypes && Object.keys(s.paramTypes).length > 0 ? s.paramTypes : undefined,
  };
}
```

`explicit` 的算法：遍历上表各 key，`workspace.getConfiguration('sqlkit', uri).inspect(key)` 的 `globalValue/workspaceValue/workspaceFolderValue` 任一非 `undefined` 即视为显式，写入 `explicit`；语言级覆盖（`"[sql]": {...}`）通过 `inspect().languageIds` 合并。`editor` 参数来自 `FormattingOptions`（DocumentFormattingProvider / RangeFormattingProvider 第二参）或 `editor.options.tabSize/insertSpaces`（命令、onSave 路径）。

## 5. 高级能力设计

**5.1 选区格式化（DocumentRangeFormattingEditProvider）**：仅格式化选中文本，不扩展选区。步骤：① 去掉选区首尾空行；② 记录首行前导空白 `baseIndent`；③ 统一 EOL 为 `\n` 后 `format()`；④ 结果按 `baseIndent` 逐行重排（首行加 `baseIndent`，其余行加 `baseIndent`；参考插件不做此步，缩进块内选区会"顶格"）——实测 `format('    select a,\n    b\n    from t')` 会丢弃原有缩进，所以必须自己补；⑤ 转回 `document.eol`，不追加末尾换行；⑥ 选区若从语句中间开始/结束导致解析失败 → 用语句切分器扩展到完整语句再格式化，仍失败则回退原选区的错误提示，不修改文档。选中多段（多光标）时逐 selection 独立处理。

**5.2 多语句**：整文档直接交给 `linesBetweenQueries`（库原生逐语句 AST 渲染并 `join('\n'.repeat(n+1))`），不要先拆分再拼。自研语句切分器只用于：选区扩展、"格式化当前语句"命令、忽略指令、分块性能优化。切分规则：`'...'`（含 `''` 转义）、`"..."`、`` `...` ``、`[...]`、`$$...$$`/`$tag$...$tag$`、`--`/`#` 行注释、`/* */`（pg 嵌套）、`BEGIN ... END`/`CREATE PROCEDURE` 块内分号、`DELIMITER`。**禁止按 `;` 正则拆分**。

**5.3 方言预设（preset）**：见第 4 节 `PRESETS`。`standard`=产品默认；`compact`=紧凑少空行、运算符去空格、宽表达式不折行；`expanded`=强制早折行+分号独占行+语句间空两行；`keywordLower`=大小写全小写，面向偏好小写的团队。预设**只影响列出的字段**，其余回落到 `FORMAT_DEFAULTS`；`custom` 不叠预设，完全用用户值。UI：`sqlkit.format.preset` 下拉，选非 `custom` 时其余格式化项在设置页标注"被预设覆盖，除非显式修改"。

**5.4 忽略指令**：
- **原生（推荐主路径）**：`/* sql-formatter-disable */` … `/* sql-formatter-enable */`，零成本、不解析区块、内含任意语法/占位符都安全；封装层只做 EOL 保护（区块内字节原样）。
- **行注释指令（自实现）**：`-- sql-formatter: off` / `-- sql-formatter: on`（整行、大小写不敏感、允许行尾空白），仅在**顶层语句边界**生效。实现：用 5.2 的切分器把文档切成"保护段/可格式化段"，保护段原样输出（含原 EOL），可格式化段分别 `format()`，段间用 `linesBetweenQueries` 规则拼回；`off` 后无 `on` 保护到文末；不支持嵌套（第二个 `off` 忽略）。若指令出现在语句内部（如括号中间）→ 整条该语句视为保护段并给出一次性警告（不会半句格式化）。两条通道可混用，取并集；`sqlkit.format.ignoreDirectives:false` 只关闭行注释指令。

**5.5 大文件性能（实测，Node 22.23.4 单线程；输入≈1.0MB = 5197 条短 `SELECT`；取整毫秒）**

| 体积 | 语句数 | 方言 | 耗时 | 输出/备注 |
|---|---|---|---|---|
| 1KB | 6 | sql | 69ms | 含首次调用冷启动开销 |
| 10KB | 52 | sql | 111ms | 预热后 ≈ 7ms/KB 线性 |
| 50KB / 100KB | 256 / 510 | sql | 443ms / 763ms | |
| 250KB / 500KB | 1273 / 2541 | sql | 1554ms / 3527ms | |
| 1MB | 5197 | sql | 7049ms | 输出 1.13MB |
| 1MB | 5197 | postgresql / mysql / tsql / plsql / bigquery | 6905 / 6605 / 6962 / 5971 / 5348ms | |
| 1MB | 5197 | **clickhouse** | **26,286ms** | 比其它方言慢 4–5 倍，预设里应提示 |
| 80KB 单条宽语句（6000 列） | 1 | postgresql | 508ms | 宽列没有二次爆炸 |
| 169KB / 5000 条短语句 | 5000 | sql | 954ms（lbq=0/1/2 分别 954/908/1121ms） | 语句多时 join 开销可忽略 |
| 100KB 且末尾缺括号（报错路径） | 510 | sql | 599ms，错误消息 74,819 字符 | 构建 huge 错误串也要算进耗时 |

内存：1MB 连续压测 RSS 爬升到约 550MB（未强制 GC；单次 1MB 预估 100–200MB 峰值）。策略：① 默认 `maxFileSizeKB: 512`（>512KB：格式化命令弹窗确认，`onSave` 跳过并状态栏提示）；② >128KB 手动格式化走"先 `vscode.window.withProgress` + `setImmediate` 让出事件循环"或 `worker_threads`（格式化器为纯函数，可离线进 worker）；③ 分块时按顶层语句聚合到 ~64KB 一批（实测 64KB ≈ 0.5s），块间用 `linesBetweenQueries` 拼；④ `clickhouse` 超过 256KB 直接提示会慢；⑤ 自动检测只在前 4KB 上试解析并按 `document.version` 缓存。

**5.6 失败降级**：① 任何异常都返回 `[]`（不产生 TextEdit），绝不写回半成品；② 错误提示取首行并截断到 200 字符（如 `第 4 行第 12 列: Parse error at token «EOF»`），toast 附"查看输出"打开 OutputChannel 看完整消息与方言；③ 语法错误且当前为 `auto`/`sql`：允许最多一次方言回退——用 2.4 的候选集试解析，唯一个成功则用该方言重试，成功后状态栏标注"已按 transactsql 格式化"（不静默永久切换设置）；④ 输入非空而输出为空 → 视为失败不改文档；⑤ 配置非法（`indentStyle` 等不会出现，但 `paramTypes.custom` 正则可非法）→ 捕获 `SyntaxError`，提示具体 `regex` 字段并退回默认 `paramTypes`；⑥ 大文件超限/耗时过长 → 提示改用"格式化当前语句"或选区，不阻塞扩展宿主。

## 6. 格式化引擎测试用例清单（12 条，均可直接作为单测黄金用例）

| # | 输入 | 选项 | 期望输出 / 行为 | 适用方言 |
|---|---|---|---|---|
| 1 | `select a,b from t where x=1 and y=2` | 默认（`keywordCase:'preserve'`） | `select\n  a,\n  b\nfrom\n  t\nwhere\n  x = 1\n  and y = 2` | 全部 |
| 2 | `select 1; select 2;` | `keywordCase:'upper', linesBetweenQueries:1` | `SELECT\n  1;\n\nSELECT\n  2;`（末尾保留分号、无末尾换行） | 全部 |
| 3 | ``select `id` from t limit 10`` | `language:'mysql'` | 反引号标识符保留，`limit` 后换行缩进 `10` | mysql/mariadb/tidb |
| 4 | `select top 10 [id] from [dbo].[t]` | `language:'tsql'` | 成功且 `top 10 [id]`、`[dbo].[t]` 原样；同输入 `language:'sql'` 抛 `Parse error: Unexpected "[id] from " at line 1 column 8` | transactsql/tsql |
| 5 | `select a::int from t where b=$1` | `postgresql`, `params:{1:"42"}` | `a::int` 保留，`b = 42` | postgresql/redshift |
| 6 | `begin null; end;` | `language:'plsql'` | `begin null;\n\nend;` | plsql |
| 7 | ``select * from `p.d.t` where x=@p`` | `bigquery`, `params:{p:"'v'"}` | 反引号表名保留，`x = 'v'` | bigquery |
| 8 | `select 1;\n/* sql-formatter-disable */\nselect   1,2   from u;\n/* sql-formatter-enable */\nselect a,b from v;` | 默认 | 中间两行与内部空格逐字节不变，前后两条正常格式化，指令自身保留 | 全部 |
| 9 | `select a,b from t;\n-- sql-formatter: off\nselect   1,2   from u;\n-- sql-formatter: on\nselect c,d from v;` | `ignoreDirectives:true` 包装层 | `off` 区块原样，`on` 之后恢复格式化（纯 `format()` 不做此处理） | 全部（本扩展自实现） |
| 10 | 含 CRLF 的 `select a,\r\n  b\r\nfrom t\r\n` | 包装层 `formatDocument` | 文档 EOL 仍为 CRLF、保留 1 个末尾换行、无混合 EOL；纯 `format()` 只返回 LF 且无末尾换行 | 全部 |
| 11 | `''`、`'   \n\t '`、`'-- only comment'`、`'/* c */'` | 默认 | 分别返回 `''`、`''`、原样、原样，不抛错；非空输入得到空结果时包装层不写回 | 全部 |
| 12 | `select a,\n  b\nfrom (t\nwhere x = 1`；另测 `SELECT * FRM t` | `postgresql`；`sql` | 前者抛 `Error`（78,113 字符），首行 `Parse error at token: «EOF» at line 4 column 12`（必须截断），文档不变；后者**不报错**，记录为已知局限（校验器负责报错） | 全部 |

补充断言（非表格）：`format('select 1', {language:'pgsql'})` 抛 `ConfigError`；`{tabulateAlias:true}` 抛 `ConfigError ... no more supported`；`{operatorPosition:'before'}` 不报错且输出不变；`{}` 与 `{language:'sql'}` 输出相同；`tsql` 与 `transactsql` 输出相同；`paramTypes:{custom:[{regex:''}]}` 抛 `ConfigError`。

## 7. 与其他角色的争议点（需 Round 1 会议裁决）

1. **是否允许用户替换/追加"关键字、函数、数据类型"词表（自定义方言）**：库只能通过导出的方言对象（如 `sf.postgresql` 的 `tokenizerOptions`/`formatOptions`）做深合并才能扩展词表，无公开 API 保障，升级 15.x 易碎。引擎立场：v0.1 **不做**，仅暴露 `paramTypes`；若校验/产品坚持，作为 v0.3 实验项并锁定 `sql-formatter` 精确版本。对立面：校验角色希望同一词表驱动高亮/诊断，产品希望覆盖国产库（达梦、OceanBase）关键字。
2. **是否支持外部 formatter 命令（`sqlfluff`、`pg_format`、`sqlformat` 等）**：引擎立场：v0.1 **只做内置引擎**（纯离线、零依赖、跨平台、无 shell 注入面；外部命令引入路径探测、超时、Windows 引号、编码、版本差异与用户配置迁移成本）。产品文档已把"sqlfluff 需本机 Python+CLI"列为空档，方向一致；若要做，应作为独立 `sqlkit.format.engine: builtin | command` 选项并明确"选区/忽略指令/预设全部失效"的降级矩阵，不建议 MVP 纳入。
3. **是否默认开启 formatOnSave**：产品文档 `sqlkit.format.onSave` 默认 `false`（与 VS Code 默认一致），引擎同意默认关闭，但建议**首次成功手动格式化后弹一次性提示**"是否为本工作区开启 SQL 保存时格式化？"；且 `onSave` 与用户全局 `editor.formatOnSave` 可能叠加触发两次（需保证幂等：检测文档已格式化或使用 `TextEdit` 最小 diff；1MB 文件 onSave 耗 7s，必须受 `maxFileSizeKB` 限制）。对立面：增长角色希望默认开启以提高留存，但会篡改用户未提交的 SQL（尤其 `identifierCase` 实验项），风险大于收益。
