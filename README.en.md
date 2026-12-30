# SQL Formatter & Validator

[![Open VSX](https://img.shields.io/open-vsx/v/ningqiang140624/sql-formatter-validator)](https://open-vsx.org/extension/ningqiang140624/sql-formatter-validator)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

English | [简体中文](https://github.com/ningqiang140624/VS-Code-SQL-Formatter/blob/main/README.md)

**Offline SQL formatter + real-time syntax validation for 20 SQL dialects — zero external dependencies, rich configuration, works out of the box.**

If you have used [SQL Formatter VSCode](https://github.com/sql-formatter-org/sql-formatter-vscode), this extension is a
superset: the same battle-tested `sql-formatter` engine, plus syntax diagnostics, a status bar, a real dialect
auto-detection, selection / statement formatting, lint rules and far more configuration. No telemetry, no network
calls, no Python, no CLI tools.

## Highlights

- **Format documents, selections (multi-cursor aware) and the statement under the cursor**, or format on save with
  a SQL-only switch.
- **20 dialects** with a single `sqlkit.dialect` setting or automatic detection from language mode, file name and
  strong SQL content hints (backticks, `::` casts, `[identifiers]`, `GO`, `PRAGMA`, ...).
- **Real-time validation** with error squiggles, Problems panel entries and a status bar summary:
  - lexical checks (unterminated strings, identifiers, comments, dollar quotes) and bracket matching run for every dialect;
  - parser-level syntax validation for 12 dialects (2 full, 10 warning-capped — see the matrix below);
  - deterministic lint rules: missing `WHERE` on `UPDATE`/`DELETE`, `SELECT *`, keyword case consistency, long lines,
    whitespace.
- **Code completion** as you type: keywords, dialect functions and data types, snippets, plus tables, aliases, CTEs and
  columns collected from the current document (`u.` after `FROM users u` lists the columns of `users`). Nothing pops up
  inside strings or comments.
- **90 settings** in five groups (`sqlkit.dialect.*`, `sqlkit.format.*`, `sqlkit.lint.*`, `sqlkit.completion.*`,
  `sqlkit.ui.*`), all hot-reloaded and overridable per language (`"[sql]": { ... }`). Formatting options are grouped by
  purpose: case lists, indentation / keyword alignment (`standard` / `tabularLeft` / `tabularRight`), clause-level line
  breaks and logical-operator indentation, bracket / CASE / OVER / INSERT structure expansion, whitespace / operator
  alignment / comment handling, `AS` alias / comparison operator alignment, leading commas, items per line, comma and
  bracket spacing, custom keyword and function case lists, custom no-format directives, and more.
- **Formatting presets** as a command (`SQL: Apply Formatting Preset`) for one-click style setup, with 7 presets
  (Standard / Compact / Expanded / Keyword Lowercase / Tabular / Leading Commas / Aligned).
- **Escape hatches**: `-- sql-formatter: off/on` line directives, `/* sql-formatter-disable */` block regions, and
  `-- sqlkit-disable-line` / `-- sqlkit-disable-next-line` diagnostic suppressions.
- **Bilingual UI**: command titles and setting descriptions are localized via `package.nls.json` (Simplified Chinese,
  the default) and `package.nls.en.json`; runtime messages and diagnostics follow the VS Code display language and
  fall back to Chinese.

## Quick start

1. Install the extension from Open VSX (or `code --install-extension sql-formatter-validator-0.2.3.vsix`).
2. Open any `.sql` file and press `Shift+Alt+F` (`Shift+Option+F` on macOS) to format, or run **SQL: Format Current
   Statement** (`Ctrl+Alt+F`) to format only the statement under the cursor.
3. Start typing — syntax problems appear as squiggles and in the Problems panel; the status bar shows
   `✓ PostgreSQL` or `✗ 1 · MySQL`. Click it to revalidate, change dialect, open Problems or Settings.
4. Typing also offers code completion: keywords, functions, data types, snippets and the tables / aliases / columns of
   the current document (`u.` after `FROM users u`). Press `Ctrl+Space` to invoke it manually.
5. Optional: enable `sqlkit.format.onSave` to format SQL files on save without touching the global
   `editor.formatOnSave` setting.

> `sqlkit.format.onSave` is independent of VS Code's `editor.formatOnSave`. Enabling both is safe (formatting is
> idempotent); enabling only the former formats SQL files only.

## Commands

| Command | Default keybinding | Where |
| --- | --- | --- |
| SQL: Format Document (`sqlkit.formatDocument`) | — (use built-in Format Document) | Command Palette, editor context menu |
| SQL: Format Selection (`sqlkit.formatSelection`) | — (use built-in Format Selection) | Command Palette, editor context menu when text is selected |
| SQL: Format Current Statement (`sqlkit.formatStatement`) | `Ctrl+Alt+F` | Command Palette, editor context menu |
| SQL: Validate Current SQL File (`sqlkit.validateDocument`) | — | Command Palette, editor context menu, status bar menu |
| SQL: Select SQL Dialect (`sqlkit.selectDialect`) | — | Command Palette, status bar menu |
| SQL: Apply Formatting Preset (`sqlkit.applyPreset`) | — | Command Palette |
| SQL: Show Output Log (`sqlkit.showOutput`) | — | Command Palette, status bar menu |

The built-in **Format Document** (`Shift+Alt+F`) and **Format Selection** (`Ctrl+K Ctrl+F`) automatically use this
extension's formatter for SQL editors, because it registers `DocumentFormattingEditProvider` and
`DocumentRangeFormattingEditProvider`. The extension does **not** overwrite `editor.defaultFormatter`; if you have several
SQL formatters installed, pick one with **Format Document With...**.

## Supported dialects and validation tiers

Formatting uses `sql-formatter@15.10.1`. Validation uses `node-sql-parser@5.4.0` per-dialect builds plus a built-in
lexical scanner. "Partial" means parser errors are capped at **Warning** severity because those parsers have known gaps
for the dialect; "Lexical" means only the scanner, bracket matching, lint rules and the deterministic allowlist run.

| Dialect (`sqlkit.dialect`) | Formatting | Validation | Parser build / notes |
| --- | --- | --- | --- |
| `mysql` | Yes | **Full** | MySQL build; parser errors follow `sqlkit.lint.severity` (default `error`) |
| `postgresql` | Yes | **Full** | PostgreSQL build; `::` casts, `$1`, `ON CONFLICT`, CTEs, window functions |
| `mariadb` | Yes | Partial | MariaDB build |
| `tidb` | Yes | Partial | MySQL build |
| `singlestoredb` | Yes | Partial | MySQL build |
| `sqlite` | Yes | Partial | SQLite build; `PRAGMA` / `VACUUM` / `ATTACH` are allowlisted |
| `transactsql` | Yes | Partial | TransactSQL build; `GO` batches and `BEGIN...END` blocks handled, some utility statements allowlisted |
| `bigquery` | Yes | Partial | BigQuery build |
| `db2`, `db2i` | Yes | Partial | Db2 build |
| `trino` | Yes | Partial | Trino build (also used for Presto) |
| `redshift` | Yes | Partial | PostgreSQL build (Redshift-specific syntax such as `QUALIFY` may warn) |
| `sql` | Yes | Lexical + lint | Generic SQL fallback; no parser (avoids false positives on unknown dialects) |
| `snowflake` | Yes | Lexical + lint | — |
| `duckdb`, `hive`, `spark` | Yes | Lexical + lint | — |
| `plsql`, `n1ql`, `clickhouse` | Yes | Lexical + lint | `clickhouse` formatting is experimental and slow on very large files |

**Detection order** (`sqlkit.dialect = "auto"`): explicit setting → editor language mode → file extension
(`.pgsql`, `.psql`, `.tsql`, `.plsql`, `.sqlite`, `.bq`, ...) → strong content hints → generic `sql`. The resolved dialect
and its evidence are shown in the status bar tooltip and logged to the Output panel (`SQL Formatter & Validator`).

## Configuration

All settings live under `sqlkit`. Dialect / formatting / validation / completion settings are `language-overridable`
(e.g. `"[mysql]": { "sqlkit.format.keywordCase": "lower" }`); every setting is hot-reloaded, no window reload needed.
Every setting is also documented in the Settings UI with descriptions and enum hints.

### Dialect

| Setting | Default | Values | Description |
| --- | --- | --- | --- |
| `sqlkit.dialect` | `auto` | `auto` + 20 dialects | Dialect for formatting and validation. |
| `sqlkit.dialect.autoDetect` | `true` | boolean | In `auto` mode, also inspect content hints (backticks, `::`, `[ident]`, `GO`, `PRAGMA`, ...). |

### Formatting

Formatting options are grouped by purpose: basics and case, indentation and alignment, line breaks / commas and
spacing, clause-level layout, brackets / CASE / OVER / INSERT structure, whitespace / alignment / comments, and
directives / output. Every option defaults to the previous output, so existing configurations behave exactly as before.
Style presets are listed at the end of this section.

#### Basics and case

| Setting | Default | Values | Description |
| --- | --- | --- | --- |
| `sqlkit.format.enable` | `true` | boolean | Register the built-in formatter. |
| `sqlkit.format.onSave` | `false` | boolean | Format SQL files when saved (SQL-only switch). |
| `sqlkit.format.keywordCase` | `upper` | `preserve` / `upper` / `lower` | Case of keywords (`SELECT`, `FROM`, ...). |
| `sqlkit.format.dataTypeCase` | `upper` | `preserve` / `upper` / `lower` | Case of data types (`INT`, `VARCHAR`, ...). |
| `sqlkit.format.functionCase` | `preserve` | `preserve` / `upper` / `lower` | Case of function names (`COUNT`, `NOW`, ...). |
| `sqlkit.format.identifierCase` | `preserve` | `preserve` / `upper` / `lower` | Case of unquoted identifiers (experimental). |
| `sqlkit.format.customKeywords` | `[]` | string array | Extra keywords formatted with `keywordCase` (for keywords outside the dialect keyword table); strings and comments are untouched. |
| `sqlkit.format.customFunctions` | `[]` | string array | Extra function names formatted with `functionCase` (for functions outside the dialect function table); strings and comments are untouched. |

#### Indentation and alignment

| Setting | Default | Values | Description |
| --- | --- | --- | --- |
| `sqlkit.format.indentMode` | `editor` | `editor` / `spaces` / `tabs` | `editor` follows the editor's Tab Size / Insert Spaces; `spaces`/`tabs` use `indentSize`. |
| `sqlkit.format.indentSize` | `2` | 1–8 | Indent width in `spaces`/`tabs` mode. |
| `sqlkit.format.indentStyle` | `standard` | `standard` / `tabularLeft` / `tabularRight` | Keyword alignment style; `tabular*` aligns keywords in fixed 10-column left / right columns (fixed column width, ignores `indentSize`). |
| `sqlkit.format.indentLogicalOperators` | `false` | boolean | Indent leading `AND` / `OR` lines by one more level (`standard` style only). |
| `sqlkit.format.alignAliases` | `false` | boolean | Align trailing `AS alias` tokens in consecutive lines (top-level `AS` only). |
| `sqlkit.format.aliasPosition` | `0` | 0–300 | Fixed column (1-based) for `AS` when `alignAliases` is enabled; `0` aligns dynamically after the widest expression. |
| `sqlkit.format.alignEquals` | `false` | boolean | Align the first top-level comparison operator (`= <> != >= <= > <`) in consecutive lines. |
| `sqlkit.format.alignComments` | `false` | boolean | Align trailing `--` / `#` line comments in consecutive lines. |
| `sqlkit.format.alignCommas` | `false` | boolean | Align trailing commas in consecutive lines (with `commaStyle = trailing`). |

#### Line breaks, commas and spacing

| Setting | Default | Values | Description |
| --- | --- | --- | --- |
| `sqlkit.format.expressionWidth` | `50` | 1–500 | Width threshold before parenthesized expressions break. |
| `sqlkit.format.linesBetweenQueries` | `1` | 0–10 | Blank lines between statements. |
| `sqlkit.format.logicalOperatorNewline` | `before` | `before` / `after` | Put `AND`/`OR` at the start of the new line or end of the previous line. |
| `sqlkit.format.denseOperators` | `false` | boolean | Remove spaces around operators (`a + b` → `a+b`). |
| `sqlkit.format.newlineBeforeSemicolon` | `false` | boolean | Put `;` on its own line. |
| `sqlkit.format.commaStyle` | `trailing` | `trailing` / `leading` | Comma position in multi-line lists: trailing on the previous line, or leading at the start of the next line. |
| `sqlkit.format.commasPerLine` | `1` | 1–10 | Items merged per line for comma lists (`trailing` + `standard` only). |
| `sqlkit.format.commaSpacing` | `after` | `after` / `none` / `before` / `around` | Spaces around inline commas: `a, b` / `a,b` / `a ,b` / `a , b`. |
| `sqlkit.format.newlineBeforeLineComment` | `false` | boolean | Move line comments that follow code onto their own line (same indentation). |

#### Clause-level layout

| Setting | Default | Values | Description |
| --- | --- | --- | --- |
| `sqlkit.format.newlineAfterFrom` | `true` | boolean | Break after `FROM` so the table is indented; disable to write `FROM t` on one line. |
| `sqlkit.format.newlineAfterWhere` | `true` | boolean | Break after `WHERE`; disable to keep the first condition on the `WHERE` line (`WHERE a = 1`). |
| `sqlkit.format.newlineAfterHaving` | `true` | boolean | Break after `HAVING`; disable to keep the first condition on the `HAVING` line. |
| `sqlkit.format.stackGroupByList` | `true` | boolean | Stack `GROUP BY` items one per line; disable to collapse them into `GROUP BY a, b`. |
| `sqlkit.format.stackOrderByList` | `true` | boolean | Stack `ORDER BY` items one per line; disable to collapse them into one line. |
| `sqlkit.format.blankLineAroundSetOperators` | `false` | boolean | Keep one blank line before and after standalone `UNION` / `EXCEPT` / `INTERSECT` lines. |
| `sqlkit.format.indentWhereLogicalOperators` | `false` | boolean | Indent top-level `AND` / `OR` continuation lines of `WHERE` one extra level (not inside brackets or CASE). |
| `sqlkit.format.indentHavingLogicalOperators` | `false` | boolean | Indent top-level `AND` / `OR` continuation lines of `HAVING` one extra level. |
| `sqlkit.format.indentJoinOnLogicalOperators` | `false` | boolean | Indent top-level `AND` / `OR` continuation lines of `JOIN ... ON` one extra level. |
| `sqlkit.format.newlineBeforeJoinOn` | `false` | boolean | Split `ON` onto its own line after a `JOIN` (one level deeper); dependent `AND` / `OR` lines follow. |
| `sqlkit.format.newlineAfterJoinOn` | `false` | boolean | Keep `ON` at the end of the `JOIN` line and move the condition to the next line (one level deeper). |
| `sqlkit.format.alignJoinOnLogicalOperators` | `false` | boolean | Align `JOIN ON` `AND` / `OR` lines with the column of the `ON` keyword (ignored with tab indentation). |

#### Brackets, CASE, OVER, INSERT and DDL structure

| Setting | Default | Values | Description |
| --- | --- | --- | --- |
| `sqlkit.format.conditionBracketStyle` | `auto` | `auto` / `expand` / `stacked` | How boolean grouping brackets (e.g. `AND (b = 2 OR c = 3)`) are expanded: `expand` keeps `(` at the end of the line, indents conditions and aligns `)`; `stacked` puts `(` on its own line one level deeper. |
| `sqlkit.format.caseCompactWidth` | `0` | 0–200 | Collapse `CASE ... END` to one line when its flattened length is at most this value; `0` disables. |
| `sqlkit.format.caseWhenNewlineAfter` | `false` | boolean | Break after `WHEN` and indent the condition one level. |
| `sqlkit.format.caseThenNewlineBefore` | `false` | boolean | Break before `THEN` so `THEN` aligns with `WHEN` / `ELSE`. |
| `sqlkit.format.caseThenNewlineAfter` | `false` | boolean | Break after `THEN` and indent the result one level. |
| `sqlkit.format.caseElseNewlineAfter` | `false` | boolean | Break after `ELSE` and indent the result one level. |
| `sqlkit.format.caseKeywordNewline` | `false` | boolean | Break before `CASE` when it is not at the start of a line (e.g. `a + CASE`) and shift the block. |
| `sqlkit.format.insertItemsPerLine` | `0` | 0–10 | Expand the INSERT column list and `VALUES` tuples to N items per line; `0` disables. |
| `sqlkit.format.singleLineInsert` | `false` | boolean | Collapse a single-row `INSERT ... VALUES` statement onto one line (e.g. `INSERT IGNORE INTO t (a, b) VALUES (1, 'x');`); skips multiple tuples, comments and `INSERT ... SELECT`. |
| `sqlkit.format.expandCreateTable` | `false` | boolean | Force the `CREATE TABLE` column list onto multiple lines, one column per line. |
| `sqlkit.format.overBracketNewlineBefore` | `false` | boolean | Put the `(` of `OVER` on its own line and shift the window definition one level deeper. |

#### Whitespace, alignment, comments and document shift

| Setting | Default | Values | Description |
| --- | --- | --- | --- |
| `sqlkit.format.bracketSpacing` | `none` | `none` / `noAround` / `oneInside` / `oneOutside` / `oneAround` | Round bracket spacing: `count( a, b )` / `count (a, b)` / `count ( a, b )` / `IN(1, 2)`. |
| `sqlkit.format.emptyLines` | `all` | `all` / `one` / `none` | Blank line handling in the result: keep / collapse runs into one / remove all. |
| `sqlkit.format.smallStatementWidth` | `0` | 0–500 | Collapse a simple statement into one line when its flattened length is below this value; `0` disables. |
| `sqlkit.format.doubleNewlineAfterSemicolon` | `false` | boolean | Ensure one blank line after a statement terminator even when `linesBetweenQueries` is 0. |
| `sqlkit.format.alignOperators` | `false` | boolean | Align the first arithmetic operator (`+ - * / %`) of consecutive same-indent lines (skips unary signs and `SELECT *`). |
| `sqlkit.format.alignConcat` | `false` | boolean | Align the first `\|\|` concatenation operator of consecutive same-indent lines. |
| `sqlkit.format.newlineBeforeConcat` | `false` | boolean | Break before `\|\|` and indent the continuation one level. |
| `sqlkit.format.newlineAfterConcat` | `false` | boolean | Break after `\|\|` and indent the continuation one level. |
| `sqlkit.format.blockCommentNewline` | `false` | boolean | Move block comments onto separate lines from code (skips `/*+` hints and multi-line block comments). |
| `sqlkit.format.convertLineComments` | `false` | boolean | Convert `--` / `#` line comments into `/* ... */` block comments; content preserved, directives and comments containing `*/` skipped. |
| `sqlkit.format.initialIndent` | `0` | 0–40 | Shift every line of a formatted document right by this many spaces (document formatting only). |
| `sqlkit.format.keepFirstLineIndent` | `false` | boolean | Reuse the indentation of the first non-empty input line as the document shift (takes precedence over `initialIndent`). |

#### Directives and output

| Setting | Default | Values | Description |
| --- | --- | --- | --- |
| `sqlkit.format.paramTypes` | `{}` | object | Placeholder syntax for templates / prepared statements (`positional`, `numbered`, `named`, `quoted`, `custom[{regex,key}]`). Empty = dialect defaults. |
| `sqlkit.format.ignoreDirectives` | `true` | boolean | Honor line-comment skip directives (default `-- sql-formatter: off/on`, customizable with `noFormatStart` / `noFormatEnd`). |
| `sqlkit.format.noFormatStart` | `sql-formatter: off` | string | Custom start-of-no-format line comment text (written after `-- `, e.g. `FORMAT_OFF`). |
| `sqlkit.format.noFormatEnd` | `sql-formatter: on` | string | Custom end-of-no-format line comment text; must be paired with and differ from `noFormatStart`. |
| `sqlkit.format.finalNewline` | `preserve` | `preserve` / `always` / `never` | How the end-of-file newline is handled after formatting a document. |
| `sqlkit.format.maxFileSizeKB` | `512` | 16–8192 | Above this size on-save formatting is skipped; manual formatting asks first. |

> Alignment, leading commas, items per line, comment handling, clause layout, bracket / CASE / OVER expansion and
> whitespace passes are token-aware post-processing on top of the base `sql-formatter` output. The token stream is
> verified before writing back; if any non-whitespace change is detected, the base formatting result is used.
> Alignment and spacing options can be combined; alignment overrides the compact spacing of `denseOperators` on the
> operators it aligns.
>
> **Scope and precedence**: with `indentStyle` set to `tabularLeft` / `tabularRight`, clause layout and bracket / CASE /
> OVER / INSERT / CREATE structure options are ignored (the keyword-column layout is preserved). When
> `indentLogicalOperators` is enabled, the three clause-level `indent*LogicalOperators` options do not indent twice.
> `alignJoinOnLogicalOperators` takes precedence over `indentJoinOnLogicalOperators`. `smallStatementWidth` only applies
> when no other line-oriented style option is active. `convertLineComments` re-normalizes once so trailing comments are
> placed on their own line in the very first pass.
>
> **Formatting presets** (`SQL: Apply Formatting Preset`): `Standard`, `Compact`, `Expanded`, `Keyword Lowercase`,
> `Tabular` (tabularLeft + alignment), `Leading Commas` (leading commas + alias alignment), `Aligned`
> (alias / equals / comma / comment alignment). Switching a preset also resets the new style options above.

### Validation

| Setting | Default | Values | Description |
| --- | --- | --- | --- |
| `sqlkit.lint.enable` | `true` | boolean | Master switch for diagnostics. |
| `sqlkit.lint.run` | `onType` | `onType` / `onSave` / `manual` | When validation runs. |
| `sqlkit.lint.delay` | `300` | 0–2000 ms | Debounce before the parser runs after a change. |
| `sqlkit.lint.severity` | `error` | `error` / `warning` / `information` | Severity of parser errors for **full** coverage dialects; partial dialects are capped at `warning`; lexical/bracket errors are always `error`. |
| `sqlkit.lint.rules` | `{}` | `{ "<rule>": "off" \| "info" \| "warning" \| "error" }` | Per-rule severity overrides. |
| `sqlkit.lint.maxDiagnostics` | `50` | 1–200 | Cap per file; extra diagnostics are truncated (status bar shows `+`). |
| `sqlkit.lint.maxFileSizeKB` | `512` | 16–8192 | Files above this size are not validated. |
| `sqlkit.lint.unsupportedDialect` | `skip` | `skip` / `warn` | Notify once when the dialect has no parser (still runs lexical + lint checks). |
| `sqlkit.lint.maxMessageLength` | `160` | 40–1000 | Diagnostic message truncation length. |
| `sqlkit.lint.ignoreComments` | `true` | boolean | Ignore SQL in comments for lint rules and honor `-- sqlkit-disable-*` comments. |
| `sqlkit.lint.skipTemplates` | `true` | boolean | Skip files containing `{{`, `{%` or `${` (Jinja, dbt, MyBatis, ...). |
| `sqlkit.lint.longLineLength` | `120` | 40–500 | Threshold for `lint.long-line` (rule disabled by default). |

### Completion

Suggestions appear while typing; press `Ctrl+Space` to invoke them manually. Table names are suggested after `FROM` /
`JOIN` / `INTO` / `UPDATE`, columns of a table after `alias.`, and data types plus column constraints inside
`CREATE TABLE t (`.

| Setting | Default | Values | Description |
| --- | --- | --- | --- |
| `sqlkit.completion.enable` | `true` | boolean | Master switch for SQL completion. |
| `sqlkit.completion.keywords` | `true` | boolean | Offer SQL keywords. |
| `sqlkit.completion.functions` | `true` | boolean | Offer common functions for the current dialect. |
| `sqlkit.completion.dataTypes` | `true` | boolean | Offer data types for the current dialect. |
| `sqlkit.completion.snippets` | `true` | boolean | Offer SQL snippets (SELECT, INSERT, CREATE TABLE, WITH, ...). |
| `sqlkit.completion.documentSymbols` | `true` | boolean | Collect tables, aliases, CTEs and columns from the current document. |
| `sqlkit.completion.case` | `auto` | `auto` / `upper` / `lower` | Casing of completion items; `auto` follows the `sqlkit.format.*Case` settings. |
| `sqlkit.completion.maxFileSizeKB` | `512` | 16–8192 | Files larger than this get no completion items. |

### UI

| Setting | Default | Description |
| --- | --- | --- |
| `sqlkit.ui.statusBar` | `true` | Show dialect and validation summary in the status bar for SQL editors. |

### Lint rules

| Rule | Default severity | What it checks |
| --- | --- | --- |
| `syntax.parse` | `error` (full dialects; `warning` cap on partial dialects) | Parser rejected the statement. |
| `syntax.lexical` | `error` (cannot be disabled) | Unterminated string, quoted identifier, block comment or dollar-quoted string. |
| `syntax.bracket` | `error` (cannot be disabled) | Unmatched `(` `)` or `[` `]`; suppressed when the parser already reports an error in that statement. |
| `lint.dml-without-where` | `warning` | `UPDATE` / `DELETE` statement without a top-level `WHERE` clause (subquery-only `WHERE` does not count). |
| `lint.select-star` | `information` | `SELECT *` / `alias.*` at the top level; `COUNT(*)` is exempt. |
| `lint.keyword-case` | `off` | Keywords in the same statement use inconsistent letter case. |
| `lint.long-line` | `off` | Line longer than `sqlkit.lint.longLineLength`. |
| `lint.whitespace` | `off` | Trailing whitespace, or indentation mixing tabs and spaces. |

Example:

```jsonc
{
  "sqlkit.lint.rules": {
    "lint.dml-without-where": "error",
    "lint.select-star": "off",
    "lint.keyword-case": "information"
  }
}
```

### Skipping regions and diagnostics

```sql
-- Formatting directives (line comments at the start of a line)
-- sql-formatter: off
select   1,2   from keep_me_verbatim;
-- sql-formatter: on

/* Block directives are native to sql-formatter and always active */
/* sql-formatter-disable */
select   a,b   from also_verbatim;
/* sql-formatter-enable */

-- Diagnostic suppression
-- sqlkit-disable-next-line lint.dml-without-where
DELETE FROM archive_2025;
DELETE FROM temp_table; -- sqlkit-disable-line
```

A directive is only recognized when the comment starts the line (only whitespace before it), so strings such as
`'-- sql-formatter: off'` are never mistaken for directives. An unclosed `off` protects the rest of the file.

### Placeholder / template support

`sqlkit.format.paramTypes` controls which placeholders the formatter treats as parameters. Example for `${name}` and
`{{name}}` style templates (disable validation or set `sqlkit.lint.skipTemplates` if your template syntax is not valid SQL):

```jsonc
{
  "sqlkit.format.paramTypes": {
    "positional": true,
    "named": [":", "@"],
    "custom": [{ "regex": "\\$\\{[^}]+\\}" }, { "regex": "\\{\\{[^}]+\\}\\}" }]
  }
}
```

## Migrating from SQL Formatter VSCode

| SQL Formatter VSCode / Prettier SQL | SQL Formatter & Validator |
| --- | --- |
| `SQL-Formatter-VSCode.dialect` | `sqlkit.dialect` (`auto` now really detects content; 20 dialects incl. `clickhouse`) |
| `ignoreTabSettings` + `tabSizeOverride` + `insertSpacesOverride` | `sqlkit.format.indentMode` + `sqlkit.format.indentSize` |
| `keywordCase`, `dataTypeCase`, `functionCase`, `identifierCase` | same names under `sqlkit.format.*` (defaults `upper`/`upper`/`preserve`/`preserve`) |
| `indentStyle` (`tabularLeft`/`tabularRight`) | same name as `sqlkit.format.indentStyle` (`standard` / `tabularLeft` / `tabularRight`; tabular is a fixed 10-column layout that ignores `indentSize`) |
| `logicalOperatorNewline`, `expressionWidth`, `linesBetweenQueries`, `denseOperators`, `newlineBeforeSemicolon`, `paramTypes` | same names under `sqlkit.format.*` |

## Known limitations

- **Formatter ≠ validator.** `sql-formatter` silently accepts some invalid SQL (`SELECT FROM t`, unclosed `/*`); syntax
  diagnostics come from the separate validation pipeline and from the lexical scanner.
- **Parser coverage differs from formatter coverage.** See the tier table above. SQLite `ON CONFLICT`, T-SQL `MERGE` /
  `OUTPUT` / stored procedures, and Redshift `QUALIFY` are known parser gaps; they produce at most a warning (or are
  allowlisted).
- **Generic `sql`** is formatted by the generic dialect and only lexically validated. Pick a concrete dialect (or use hints
  such as backticks) for parser-level diagnostics.
- **Procedural code** (`BEGIN ... END` blocks, `DELIMITER`, `CREATE PROCEDURE/TRIGGER`) is only lexically checked.
- **No auto-fix** and no SQL execution / database connection. Formatting and validation are entirely local.
- **Granular style options** (alignment, leading commas, items per line, comment newlines, comma spacing, ...) are
  token-aware post-processing passes on top of the base `sql-formatter` layout. The token stream is verified before
  writing back; lines containing multi-line strings / comments are never re-laid out. `tabularLeft` / `tabularRight` is
  an upstream deprecated fixed 10-column style that ignores `indentSize`; use it only when you explicitly want
  keyword-column alignment.
- **Large files**: formatting ~1 MB takes several seconds (`clickhouse` ~26 s); validation of a 512 KB file can take
  ~2.5 s. Limits default to 512 KB and can be tuned.
- **Only the desktop extension host** is targeted in 0.1.0 (the core is pure TypeScript, so a web version is feasible later).
- `sqlkit.format.paramTypes.custom[].key` is evaluated as a function body (`new Function('text', key)`) — only use
  configuration you trust.

## Privacy

No telemetry, no analytics, no network requests, no external processes. All formatting and validation happen in-process.

## Development

```bash
npm ci
npm run check-types   # tsc --noEmit
npm test              # vitest unit tests for the pure core (src/core)
npm run compile       # esbuild development bundle -> dist/extension.js
npm run package       # esbuild production bundle (minified)
npm run vsix          # vsce package --no-dependencies -> build/sql-formatter-validator.vsix
```

Project layout: pure logic lives in `src/core` (no `vscode` imports, fully unit-tested); the VS Code adapter lives in
`src/vscode` and `src/extension.ts`. See [`docs/PUBLISHING.md`](docs/PUBLISHING.md) for the Open VSX release checklist and
the multi-agent design discussion in [`docs/discussions`](docs/discussions).

## License

[MIT](LICENSE). Third-party notices: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
