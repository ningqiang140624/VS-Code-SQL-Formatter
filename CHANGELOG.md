# Changelog

All notable changes to this extension are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.1] - 2026-12-30

维护性重新发布：修正 CI / 发布工作流，并同步发布 0.1.0 之后的文档与打包配置修订，功能与 0.1.0 一致。

### Fixed

- CI 与发布工作流：多行 `run` 脚本改用正确的块标量语法；仓库使用 SHA-256 对象格式，工作流改为手动 `git init --object-format=sha256` 并按 ref 拉取代码，以替代暂不支持 SHA-256 的 `actions/checkout`。

## [0.1.0] - 2026-12-30

First public preview release.

### Added

- SQL formatting for 20 dialects powered by `sql-formatter@15.10.1`: document, selection (including multi-cursor),
  current statement, and optional format-on-save (`sqlkit.format.onSave`).
- Rich formatting configuration: keyword / data type / function / identifier case, indentation mode and size,
  expression width, blank lines between statements, logical operator line breaks, dense operators,
  newline before semicolon, placeholder `paramTypes`, and `-- sql-formatter: off/on` region directives.
- Real-time SQL validation with three tiers: full parser (MySQL, PostgreSQL), partial parser
  (MariaDB, TiDB, SingleStoreDB, SQLite, T-SQL, BigQuery, Db2, Db2 for i, Trino, Redshift; errors capped at warning),
  and lexical + lint checks for every other dialect.
- Built-in lint rules: `lint.dml-without-where`, `lint.select-star`, `lint.keyword-case`, `lint.long-line`,
  `lint.whitespace`, plus `syntax.parse`, `syntax.lexical` and `syntax.bracket`.
- Offline code completion for every SQL language mode: keywords, dialect functions and data types, snippets, and
  document symbols (tables after FROM / JOIN / INTO / UPDATE, columns after `alias.`, columns and constraints inside
  `CREATE TABLE (...)`), with 8 `sqlkit.completion.*` settings and automatic suppression inside strings and comments.
- Suppression comments: `-- sqlkit-disable-line [rules|all]`, `-- sqlkit-disable-next-line [rules|all]`.
- Dialect auto detection from language mode, file name and content hints, with manual override via a Quick Pick.
- Status bar indicator (dialect + problems), Problems panel integration and an output channel with detection evidence
  and validation logs.
- Commands: Format Document, Format Selection, Format Current Statement, Validate Current SQL File, Select SQL Dialect,
  Apply Formatting Preset (Standard / Compact / Expanded / Keyword Lowercase), Show Output Log.
- Bilingual UI: Simplified Chinese is the default language for command titles, setting descriptions and runtime
  messages; English is provided through `package.nls.en.json` and automatic switching on an English display language.
- Documentation in Simplified Chinese (`README.md`, default) and English (`README.en.md`).
- Pure offline operation: no telemetry, no network requests, no external binaries.
