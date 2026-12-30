import type { SqlLanguage } from './dialects';
import type { CaseRule, CompletionCase, CompletionSettings } from './settings';
import { scan, type Token } from './scanner';
import {
  COLUMN_CONSTRAINT_SNIPPETS,
  SNIPPETS,
  dataTypesForDialect,
  functionsForDialect,
  keywordsForDialect,
} from './completionData';

export type CompletionKind = 'keyword' | 'function' | 'dataType' | 'snippet' | 'table' | 'view' | 'cte' | 'column' | 'alias';

export interface CompletionCandidate {
  label: string;
  kind: CompletionKind;
  /** Snippet body (VS Code snippet syntax) when `snippet` is true. */
  insertText?: string;
  snippet?: boolean;
  /** Lower values are more relevant; used to build `sortText`. */
  group: number;
}

export interface CompletionRequest {
  text: string;
  offset: number;
  dialect: SqlLanguage;
  settings: CompletionSettings;
  format: { keywordCase: CaseRule; dataTypeCase: CaseRule; functionCase: CaseRule };
}

export type TableKind = 'table' | 'view' | 'cte';

export interface TableHint {
  name: string;
  kind: TableKind;
  columns: Set<string>;
}

export interface DocumentSymbols {
  /** lower-cased table name -> hint */
  tables: Map<string, TableHint>;
  /** lower-cased alias -> lower-cased table name */
  aliases: Map<string, string>;
}

const GROUP_COLUMN = 0;
const GROUP_SNIPPET = 1;
const GROUP_KEYWORD = 2;
const GROUP_FUNCTION = 3;
const GROUP_TYPE = 4;

/** Words that follow a table reference instead of acting as its alias. */
const NON_ALIAS_WORDS = new Set([
  'WHERE', 'ON', 'SET', 'VALUES', 'VALUE', 'SELECT', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS',
  'NATURAL', 'OUTER', 'GROUP', 'ORDER', 'HAVING', 'LIMIT', 'OFFSET', 'FETCH', 'UNION', 'INTERSECT',
  'EXCEPT', 'USING', 'WHEN', 'THEN', 'ELSE', 'END', 'AND', 'OR', 'AS', 'INTO', 'FROM', 'RETURNING',
  'WINDOW', 'QUALIFY', 'FOR', 'WITH', 'CONFLICT', 'DUPLICATE', 'DO', 'NOTHING', 'RETURN', 'IF',
  'EXISTS', 'BY', 'ASC', 'DESC', 'TABLESAMPLE', 'LATERAL', 'ONLY', 'PARTITION', 'PREWHERE', 'SETTINGS',
  'FORMAT', 'FINAL', 'SAMPLE', 'OPTION', 'USING', 'OUTPUT', 'PIVOT', 'UNPIVOT',
]);

/** Words that start a table definition item rather than a column name. */
const CONSTRAINT_STARTS = new Set([
  'PRIMARY', 'FOREIGN', 'UNIQUE', 'CHECK', 'CONSTRAINT', 'KEY', 'INDEX', 'FULLTEXT', 'SPATIAL',
  'LIKE', 'PERIOD', 'EXCLUDE', 'WATERMARK', 'DISTKEY', 'SORTKEY', 'PARTITION', 'CLUSTER',
]);

/** Keywords after which a table name is expected. */
const TABLE_CONTEXT_KEYWORDS = new Set(['FROM', 'JOIN', 'INTO', 'UPDATE', 'TABLE', 'VIEW', 'TRUNCATE', 'DESCRIBE']);

function unquote(value: string): string {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === '`' && last === '`')) {
      return value.slice(1, -1).split(first + first).join(first);
    }
    if (first === '[' && last === ']') {
      return value.slice(1, -1).split(']]').join(']');
    }
  }
  return value;
}

function identValue(tok: Token | undefined): string | undefined {
  if (!tok) return undefined;
  if (tok.type === 'quotedIdent') return unquote(tok.value);
  if (tok.type === 'word') {
    if (tok.value.startsWith('@') || tok.value.startsWith('#')) return undefined;
    return tok.value;
  }
  return undefined;
}

function isWord(tok: Token | undefined, upper?: string): boolean {
  if (!tok || tok.type !== 'word') return false;
  return upper === undefined ? true : tok.value.toUpperCase() === upper;
}

function isPunct(tok: Token | undefined, value: string): boolean {
  return Boolean(tok && tok.type === 'punct' && tok.value === value);
}

function tableHint(symbols: DocumentSymbols, name: string, kind: TableKind): TableHint {
  const key = name.toLowerCase();
  let entry = symbols.tables.get(key);
  if (!entry) {
    entry = { name, kind, columns: new Set<string>() };
    symbols.tables.set(key, entry);
  } else if (entry.kind === 'table' && kind === 'view') {
    entry.kind = kind;
  }
  return entry;
}

interface QualifiedName {
  name: string;
  next: number;
}

function readQualifiedName(tokens: Token[], index: number): QualifiedName | undefined {
  let j = index;
  let name: string | undefined;
  while (j < tokens.length) {
    const ident = identValue(tokens[j]);
    if (!ident) break;
    if (tokens[j].type === 'word' && NON_ALIAS_WORDS.has(ident.toUpperCase())) break;
    name = ident;
    j++;
    if (isPunct(tokens[j], '.')) {
      j++;
      continue;
    }
    break;
  }
  if (!name) return undefined;
  return { name, next: j };
}

/** Collect identifiers from a parenthesized list such as `(a, b, c)`; returns the index after `)`. */
function readParenIdentList(tokens: Token[], openIndex: number): { names: string[]; next: number } {
  const names: string[] = [];
  let j = openIndex + 1;
  let depth = 1;
  let expectName = true;
  while (j < tokens.length) {
    const tok = tokens[j];
    if (isPunct(tok, '(')) {
      depth++;
      j++;
      continue;
    }
    if (isPunct(tok, ')')) {
      depth--;
      j++;
      if (depth === 0) break;
      continue;
    }
    if (depth === 1) {
      if (isPunct(tok, ',')) {
        expectName = true;
        j++;
        continue;
      }
      if (expectName) {
        const ident = identValue(tok);
        if (ident) {
          names.push(ident);
          expectName = false;
        }
      }
    }
    j++;
  }
  return { names, next: j };
}

/** Parse `( col type ..., CONSTRAINT ..., PRIMARY KEY (...), ... )` and collect column names. */
function readColumnDefinitions(tokens: Token[], openIndex: number): { columns: string[]; next: number } {
  const columns: string[] = [];
  let j = openIndex + 1;
  let depth = 1;
  let expectName = true;
  while (j < tokens.length) {
    const tok = tokens[j];
    if (isPunct(tok, '(')) {
      depth++;
      j++;
      continue;
    }
    if (isPunct(tok, ')')) {
      depth--;
      j++;
      if (depth === 0) break;
      continue;
    }
    if (depth === 1) {
      if (isPunct(tok, ',')) {
        expectName = true;
        j++;
        continue;
      }
      if (expectName) {
        const ident = identValue(tok);
        if (ident) {
          expectName = false;
          if (tok.type === 'word' && CONSTRAINT_STARTS.has(ident.toUpperCase())) continue;
          columns.push(ident);
        }
      }
    }
    j++;
  }
  return { columns, next: j };
}

function parseTableRef(tokens: Token[], index: number, symbols: DocumentSymbols, allowAlias = true): number {
  let j = index;
  if (isWord(tokens[j], 'ONLY') || isWord(tokens[j], 'LATERAL')) j++;
  if (j >= tokens.length) return j;
  if (isPunct(tokens[j], '(')) return j; // subquery: keep scanning inside
  const qualified = readQualifiedName(tokens, j);
  if (!qualified) return j;
  const hint = tableHint(symbols, qualified.name, 'table');
  j = qualified.next;

  if (!allowAlias) return j;
  let alias: string | undefined;
  if (isWord(tokens[j], 'AS')) {
    alias = identValue(tokens[j + 1]);
    if (alias) j += 2;
  } else {
    const nextTok = tokens[j];
    const candidate = identValue(nextTok);
    if (candidate && (nextTok.type === 'quotedIdent' || !NON_ALIAS_WORDS.has(candidate.toUpperCase()))) {
      // `FROM t ( ... )` is a table function call, not an alias.
      if (!isPunct(tokens[j + 1], '(')) {
        alias = candidate;
        j++;
      }
    }
  }
  if (alias && alias.toLowerCase() !== hint.name.toLowerCase()) {
    symbols.aliases.set(alias.toLowerCase(), hint.name.toLowerCase());
  }
  return j;
}

function parseTableList(tokens: Token[], index: number, symbols: DocumentSymbols): number {
  let j = index;
  for (;;) {
    const next = parseTableRef(tokens, j, symbols);
    if (next <= j) return next;
    j = next;
    if (isPunct(tokens[j], ',')) {
      j++;
      continue;
    }
    return j;
  }
}

function parseInsertTarget(tokens: Token[], index: number, symbols: DocumentSymbols): number {
  let j = index;
  if (isWord(tokens[j], 'INTO')) j++;
  if (j >= tokens.length) return j;
  const qualified = readQualifiedName(tokens, j);
  if (!qualified) return j;
  const hint = tableHint(symbols, qualified.name, 'table');
  j = qualified.next;
  if (isPunct(tokens[j], '(')) {
    const list = readParenIdentList(tokens, j);
    for (const column of list.names) hint.columns.add(column);
    j = list.next;
  }
  return j;
}

function parseUpdateTarget(tokens: Token[], index: number, symbols: DocumentSymbols): number {
  let j = index;
  if (isWord(tokens[j], 'ONLY')) j++;
  if (j >= tokens.length) return j;
  const qualified = readQualifiedName(tokens, j);
  if (!qualified) return j;
  const hint = tableHint(symbols, qualified.name, 'table');
  j = qualified.next;
  if (isPunct(tokens[j], '(')) return j; // broken input; let the loop continue
  const alias = identValue(tokens[j]);
  if (alias && !isWord(tokens[j], 'SET') && symbols.tables.has(hint.name.toLowerCase())) {
    if (tokens[j].type === 'quotedIdent' || !NON_ALIAS_WORDS.has(alias.toUpperCase())) {
      symbols.aliases.set(alias.toLowerCase(), hint.name.toLowerCase());
      j++;
    }
  }
  return j;
}

function parseCreate(tokens: Token[], index: number, symbols: DocumentSymbols): number {
  let j = index + 1;
  const modifiers = new Set([
    'OR', 'REPLACE', 'ALTER', 'TEMP', 'TEMPORARY', 'GLOBAL', 'LOCAL', 'UNLOGGED', 'EXTERNAL', 'VIRTUAL',
    'MATERIALIZED', 'UNIQUE', 'TRANSIENT', 'SECURE', 'RECURSIVE',
  ]);
  while (j < tokens.length && isWord(tokens[j]) && modifiers.has(tokens[j].value.toUpperCase())) j++;
  if (j >= tokens.length || !isWord(tokens[j])) return j;
  const kind = tokens[j].value.toUpperCase();
  j++;
  if (isWord(tokens[j], 'IF')) {
    if (isWord(tokens[j + 1], 'NOT')) j += 2;
    if (isWord(tokens[j], 'EXISTS')) j++;
  }
  if (kind !== 'TABLE' && kind !== 'VIEW' && kind !== 'INDEX') return j;

  const qualified = readQualifiedName(tokens, j);
  if (!qualified) return j;
  j = qualified.next;

  if (kind === 'INDEX') {
    // CREATE INDEX name ON table (cols)
    if (isWord(tokens[j], 'ON')) {
      const tableStart = j + 1;
      const after = parseTableRef(tokens, tableStart, symbols, false);
      const tableName = readQualifiedName(tokens, tableStart)?.name;
      j = after;
      if (tableName && isPunct(tokens[j], '(')) {
        const list = readParenIdentList(tokens, j);
        const hint = symbols.tables.get(tableName.toLowerCase());
        if (hint) for (const column of list.names) hint.columns.add(column);
        j = list.next;
      }
    }
    return j;
  }

  const hint = tableHint(symbols, qualified.name, kind === 'TABLE' ? 'table' : 'view');
  if (isPunct(tokens[j], '(')) {
    if (kind === 'TABLE') {
      const defs = readColumnDefinitions(tokens, j);
      for (const column of defs.columns) hint.columns.add(column);
      return defs.next;
    }
    const list = readParenIdentList(tokens, j);
    for (const column of list.names) hint.columns.add(column);
    return list.next;
  }
  return j;
}

function parseWith(tokens: Token[], index: number): { next: number; ctes: { name: string; columns: string[]; body: Token[] }[] } {
  let j = index + 1;
  if (isWord(tokens[j], 'RECURSIVE')) j++;
  const ctes: { name: string; columns: string[]; body: Token[] }[] = [];
  while (j < tokens.length) {
    const name = identValue(tokens[j]);
    if (!name) break;
    j++;
    let columns: string[] = [];
    if (isPunct(tokens[j], '(')) {
      const list = readParenIdentList(tokens, j);
      columns = list.names;
      j = list.next;
    }
    if (!isWord(tokens[j], 'AS')) break;
    j++;
    if (isWord(tokens[j], 'NOT')) j++;
    if (isWord(tokens[j], 'MATERIALIZED')) j++;
    if (!isPunct(tokens[j], '(')) break;
    const open = j;
    let depth = 0;
    let end = tokens.length;
    for (let k = open; k < tokens.length; k++) {
      if (isPunct(tokens[k], '(')) depth++;
      else if (isPunct(tokens[k], ')')) {
        depth--;
        if (depth === 0) {
          end = k;
          break;
        }
      }
    }
    ctes.push({ name, columns, body: tokens.slice(open + 1, end) });
    j = end < tokens.length ? end + 1 : end;
    if (isPunct(tokens[j], ',')) {
      j++;
      continue;
    }
    break;
  }
  return { next: j, ctes };
}

function parseStatement(tokens: Token[], symbols: DocumentSymbols): void {
  let i = 0;
  const n = tokens.length;
  while (i < n) {
    const tok = tokens[i];
    if (tok.type !== 'word') {
      i++;
      continue;
    }
    const up = tok.value.toUpperCase();
    if (up === 'CREATE') {
      const next = parseCreate(tokens, i, symbols);
      i = next > i ? next : i + 1;
      continue;
    }
    if (up === 'WITH') {
      const parsed = parseWith(tokens, i);
      for (const cte of parsed.ctes) {
        const hint = tableHint(symbols, cte.name, 'cte');
        for (const column of cte.columns) hint.columns.add(column);
        parseStatement(cte.body, symbols);
      }
      i = parsed.next > i ? parsed.next : i + 1;
      continue;
    }
    if (up === 'FROM' || up === 'USING') {
      const next = parseTableList(tokens, i + 1, symbols);
      i = next > i ? next : i + 1;
      continue;
    }
    if (up === 'JOIN') {
      const next = parseTableRef(tokens, i + 1, symbols);
      i = next > i ? next : i + 1;
      continue;
    }
    if (up === 'INTO') {
      const next = parseInsertTarget(tokens, i, symbols);
      i = next > i ? next : i + 1;
      continue;
    }
    if (up === 'UPDATE') {
      const next = parseUpdateTarget(tokens, i + 1, symbols);
      i = next > i ? next : i + 1;
      continue;
    }
    if (up === 'TRUNCATE' || up === 'ALTER' || up === 'DESCRIBE' || up === 'OVERWRITE') {
      const at = isWord(tokens[i + 1], 'TABLE') ? i + 2 : i + 1;
      const next = parseTableRef(tokens, at, symbols, false);
      i = next > at ? next : i + 1;
      continue;
    }
    i++;
  }
}

function splitBySemicolon(tokens: Token[]): Token[][] {
  const groups: Token[][] = [];
  let current: Token[] = [];
  let depth = 0;
  for (const tok of tokens) {
    if (isPunct(tok, '(') || isPunct(tok, '[')) depth++;
    else if ((isPunct(tok, ')') || isPunct(tok, ']')) && depth > 0) depth--;
    if (isPunct(tok, ';') && depth === 0) {
      groups.push(current);
      current = [];
      continue;
    }
    current.push(tok);
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

/** Extract tables, CTEs, aliases and known columns from the already tokenized document prefix. */
export function extractDocumentSymbols(tokens: Token[]): DocumentSymbols {
  const symbols: DocumentSymbols = { tables: new Map(), aliases: new Map() };
  for (const statement of splitBySemicolon(tokens)) {
    parseStatement(statement, symbols);
  }
  return symbols;
}

function columnsOf(receiver: string, symbols: DocumentSymbols): string[] {
  const key = receiver.toLowerCase();
  const tableKey = symbols.aliases.get(key) ?? key;
  const table = symbols.tables.get(tableKey) ?? symbols.tables.get(key);
  if (!table) return [];
  return [...table.columns].sort((a, b) => a.localeCompare(b, 'en'));
}

function allColumns(symbols: DocumentSymbols): string[] {
  const set = new Set<string>();
  for (const table of symbols.tables.values()) {
    for (const column of table.columns) set.add(column);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'en'));
}

function applyCase(name: string, rule: CaseRule, mode: CompletionCase): string {
  if (mode === 'upper') return name.toUpperCase();
  if (mode === 'lower') return name.toLowerCase();
  if (rule === 'upper') return name.toUpperCase();
  if (rule === 'lower') return name.toLowerCase();
  return name;
}

/** True when the cursor is inside the column-definition list of a CREATE TABLE statement. */
function isColumnDefinitionContext(prev: Token[]): boolean {
  let depth = 0;
  let openIndex = -1;
  for (let k = prev.length - 1; k >= 0; k--) {
    const tok = prev[k];
    if (isPunct(tok, ')')) depth++;
    else if (isPunct(tok, '(')) {
      if (depth === 0) {
        openIndex = k;
        break;
      }
      depth--;
    } else if (isPunct(tok, ';') && depth === 0) return false;
  }
  if (openIndex < 0) return false;
  let k = openIndex - 1;
  if (k < 0) return false;
  const nameTok = prev[k];
  if (nameTok.type !== 'word' && nameTok.type !== 'quotedIdent') return false;
  if (nameTok.type === 'word') {
    const upper = nameTok.value.toUpperCase();
    if (upper === 'TABLE' || upper === 'CREATE') return false;
  }
  k--;
  while (k >= 1 && isPunct(prev[k], '.') && (prev[k - 1].type === 'word' || prev[k - 1].type === 'quotedIdent')) {
    k -= 2;
  }
  if (k < 0 || !isWord(prev[k], 'TABLE')) return false;
  for (let m = k - 1; m >= Math.max(0, k - 8); m--) {
    const tok = prev[m];
    if (isWord(tok, 'CREATE')) return true;
    if (isPunct(tok, ';')) return false;
  }
  return false;
}

interface CursorContext {
  prefix: string;
  prev: Token[];
  /** Token the cursor is inside or directly after, when it is a word. */
  word?: Token;
}

function resolveCursorContext(text: string, offset: number, tokens: Token[]): CursorContext | undefined {
  const before = tokens.filter((t) => t.start < offset);
  const lastBefore = before[before.length - 1];
  if (lastBefore && (lastBefore.type === 'string' || lastBefore.type === 'comment' || lastBefore.type === 'quotedIdent')) {
    if (offset < lastBefore.end) return undefined;
    if (offset === lastBefore.end && lastBefore.end === text.length) {
      // Unterminated token running to EOF: the cursor is still inside it.
      return undefined;
    }
  }
  const codeBefore = before.filter((t) => t.type !== 'comment');
  const lastCode = codeBefore[codeBefore.length - 1];
  if (lastCode && offset < lastCode.end && lastCode.type !== 'word') return undefined;
  if (lastCode && lastCode.type === 'word' && lastCode.start < offset && offset <= lastCode.end) {
    const prefix = text.slice(lastCode.start, offset);
    const prev = tokens.filter((t) => t.type !== 'comment' && t.end <= lastCode.start);
    return { prefix, prev, word: lastCode };
  }
  const prev = tokens.filter((t) => t.type !== 'comment' && t.end <= offset);
  return { prefix: '', prev };
}

/**
 * Compute completion candidates at `offset`.
 * Returns `undefined` when completion is suppressed (disabled, inside a string / comment,
 * oversized file); returns an empty array when there is simply nothing to suggest.
 */
export function provideCompletions(request: CompletionRequest): CompletionCandidate[] | undefined {
  const { text, offset, dialect, settings, format } = request;
  if (!settings.enable) return undefined;
  if (settings.maxFileSizeKB > 0 && text.length > settings.maxFileSizeKB * 1024) return undefined;

  const { tokens } = scan(text, dialect);
  const cursor = resolveCursorContext(text, offset, tokens);
  if (!cursor) return undefined;
  const { prefix, prev } = cursor;
  const prefixLower = prefix.toLowerCase();
  const matches = (value: string): boolean => prefixLower === '' || value.toLowerCase().startsWith(prefixLower);

  const out: CompletionCandidate[] = [];
  const seen = new Set<string>();
  const add = (candidate: CompletionCandidate): void => {
    const key = candidate.label.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(candidate);
  };

  // Symbols come from the whole document (the FROM clause is often written below the
  // cursor), minus the word currently being typed so it is not suggested back.
  const symbols = settings.documentSymbols
    ? extractDocumentSymbols(tokens.filter((t) => t.type !== 'comment' && t !== cursor.word))
    : undefined;
  const last = prev[prev.length - 1];

  // 1. qualified identifier: `alias.` / `table.`
  if (isPunct(last, '.')) {
    if (!symbols) return [];
    const receiver = identValue(prev[prev.length - 2]);
    if (!receiver) return [];
    for (const column of columnsOf(receiver, symbols)) {
      if (matches(column)) add({ label: column, kind: 'column', group: GROUP_COLUMN });
    }
    return out;
  }

  // 2. table name position: FROM / JOIN / INTO / UPDATE / TABLE / VIEW
  if (last && last.type === 'word' && TABLE_CONTEXT_KEYWORDS.has(last.value.toUpperCase())) {
    if (symbols) {
      for (const table of symbols.tables.values()) {
        if (matches(table.name)) add({ label: table.name, kind: table.kind, group: GROUP_COLUMN });
      }
    }
    if (settings.keywords) {
      for (const keyword of keywordsForDialect(dialect)) {
        const label = applyCase(keyword, format.keywordCase, settings.caseMode);
        if (matches(label)) add({ label, kind: 'keyword', group: GROUP_KEYWORD });
      }
    }
    return out;
  }

  // 3. column definition inside CREATE TABLE ( ... )
  if (isColumnDefinitionContext(prev)) {
    if (settings.dataTypes) {
      for (const type of dataTypesForDialect(dialect)) {
        const label = applyCase(type, format.dataTypeCase, settings.caseMode);
        if (matches(label)) add({ label, kind: 'dataType', group: 0 });
      }
    }
    if (settings.keywords) {
      for (const constraint of COLUMN_CONSTRAINT_SNIPPETS) {
        const label = applyCase(constraint, format.keywordCase, settings.caseMode);
        if (matches(label)) add({ label, kind: 'keyword', group: 1 });
      }
    }
    return out;
  }

  // 4. general expression context
  if (symbols) {
    for (const column of allColumns(symbols)) {
      if (matches(column)) add({ label: column, kind: 'column', group: GROUP_COLUMN });
    }
    if (prefixLower !== '') {
      for (const table of symbols.tables.values()) {
        if (matches(table.name)) add({ label: table.name, kind: table.kind, group: GROUP_COLUMN });
      }
      for (const alias of symbols.aliases.keys()) {
        if (matches(alias)) add({ label: alias, kind: 'alias', group: GROUP_COLUMN });
      }
    }
  }
  if (settings.snippets) {
    for (const snippet of SNIPPETS) {
      if (matches(snippet.label)) {
        add({ label: snippet.label, kind: 'snippet', insertText: snippet.body, snippet: true, group: GROUP_SNIPPET });
      }
    }
  }
  if (settings.keywords) {
    for (const keyword of keywordsForDialect(dialect)) {
      const label = applyCase(keyword, format.keywordCase, settings.caseMode);
      if (matches(label)) add({ label, kind: 'keyword', group: GROUP_KEYWORD });
    }
  }
  if (settings.functions) {
    for (const fn of functionsForDialect(dialect)) {
      const label = applyCase(fn, format.functionCase, settings.caseMode);
      if (matches(label)) add({ label, kind: 'function', group: GROUP_FUNCTION });
    }
  }
  if (settings.dataTypes) {
    for (const type of dataTypesForDialect(dialect)) {
      const label = applyCase(type, format.dataTypeCase, settings.caseMode);
      if (matches(label)) add({ label, kind: 'dataType', group: GROUP_TYPE });
    }
  }

  out.sort((a, b) => a.group - b.group || a.label.localeCompare(b.label, 'en'));
  return out;
}
