import { format as sqlFormat, type FormatOptionsWithLanguage, type ParamTypes } from 'sql-formatter';
import type { SqlLanguage } from './dialects';
import { postprocessSql, type PostprocessOptions } from './postprocess';
import { findStatementAt, scan, splitStatements } from './scanner';
import type {
  BracketSpacing,
  CaseRule,
  CommaSpacing,
  CommaStyle,
  ConditionBracketStyle,
  EmptyLines,
  FinalNewline,
  FormatSettings,
  IndentMode,
  IndentStyle,
  LogicalOperatorNewline,
  ParamTypesSettings,
} from './settings';
import { DEFAULT_FORMAT_SETTINGS } from './settings';

export interface EditorFormatOptions {
  tabSize: number;
  insertSpaces: boolean;
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(num)));
}

function normalizeCase(value: unknown, fallback: CaseRule): CaseRule {
  return value === 'preserve' || value === 'upper' || value === 'lower' ? value : fallback;
}

function normalizeIndentMode(value: unknown, fallback: IndentMode): IndentMode {
  return value === 'editor' || value === 'spaces' || value === 'tabs' ? value : fallback;
}

function normalizeLogicalNewline(value: unknown, fallback: LogicalOperatorNewline): LogicalOperatorNewline {
  return value === 'before' || value === 'after' ? value : fallback;
}

function normalizeIndentStyle(value: unknown, fallback: IndentStyle): IndentStyle {
  return value === 'standard' || value === 'tabularLeft' || value === 'tabularRight' ? value : fallback;
}

function normalizeCommaStyle(value: unknown, fallback: CommaStyle): CommaStyle {
  return value === 'trailing' || value === 'leading' ? value : fallback;
}

function normalizeCommaSpacing(value: unknown, fallback: CommaSpacing): CommaSpacing {
  return value === 'after' || value === 'none' || value === 'before' || value === 'around' ? value : fallback;
}

function normalizeFinalNewline(value: unknown, fallback: FinalNewline): FinalNewline {
  return value === 'preserve' || value === 'always' || value === 'never' ? value : fallback;
}

function normalizeConditionBracketStyle(value: unknown, fallback: ConditionBracketStyle): ConditionBracketStyle {
  return value === 'auto' || value === 'expand' || value === 'stacked' ? value : fallback;
}

function normalizeBracketSpacing(value: unknown, fallback: BracketSpacing): BracketSpacing {
  return value === 'none' ||
    value === 'noAround' ||
    value === 'oneInside' ||
    value === 'oneOutside' ||
    value === 'oneAround'
    ? value
    : fallback;
}

function normalizeEmptyLines(value: unknown, fallback: EmptyLines): EmptyLines {
  return value === 'all' || value === 'one' || value === 'none' ? value : fallback;
}

/** Trim, drop non-strings/empties and de-duplicate (case-insensitive) a word list setting. */
function normalizeWordList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const word = item.trim();
    if (!word) continue;
    const key = word.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(word);
    if (out.length >= 500) break;
  }
  return out;
}

function normalizeDirectiveText(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

/** Validate and convert the settings paramTypes object into sql-formatter's shape. */
export function buildParamTypes(input: ParamTypesSettings | undefined): ParamTypes | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const out: ParamTypes = {};
  let any = false;
  const filterChars = (value: unknown, allowed: string[]): string[] | undefined => {
    if (!Array.isArray(value)) return undefined;
    const list = value.filter((v): v is string => typeof v === 'string' && allowed.includes(v));
    return list.length ? Array.from(new Set(list)) : undefined;
  };
  if (typeof input.positional === 'boolean') {
    out.positional = input.positional;
    any = true;
  }
  const numbered = filterChars(input.numbered, ['?', ':', '$']);
  if (numbered) {
    out.numbered = numbered as ParamTypes['numbered'];
    any = true;
  }
  const named = filterChars(input.named, [':', '@', '$']);
  if (named) {
    out.named = named as ParamTypes['named'];
    any = true;
  }
  const quoted = filterChars(input.quoted, [':', '@', '$']);
  if (quoted) {
    out.quoted = quoted as ParamTypes['quoted'];
    any = true;
  }
  if (Array.isArray(input.custom)) {
    const custom: NonNullable<ParamTypes['custom']> = [];
    for (const item of input.custom) {
      if (!item || typeof item.regex !== 'string' || item.regex.length === 0) continue;
      try {
        // Validate the expression up front so sql-formatter never throws at format time.
        new RegExp(item.regex);
      } catch {
        continue;
      }
      const entry: { regex: string; key?: (text: string) => string } = { regex: item.regex };
      if (typeof item.key === 'string' && item.key.trim().length > 0) {
        try {
          const fn = new Function('text', item.key) as (text: string) => string;
          entry.key = (text: string) => String(fn(text));
        } catch {
          // Ignore an invalid key function; the regex alone still works.
        }
      }
      custom.push(entry);
    }
    if (custom.length) {
      out.custom = custom;
      any = true;
    }
  }
  return any ? out : undefined;
}

/** Merge user settings with defaults and sanitize every value before handing it to sql-formatter. */
export function normalizeFormatSettings(input: Partial<FormatSettings> | undefined): FormatSettings {
  const s = { ...DEFAULT_FORMAT_SETTINGS, ...(input ?? {}) };
  return {
    ...s,
    keywordCase: normalizeCase(s.keywordCase, DEFAULT_FORMAT_SETTINGS.keywordCase),
    dataTypeCase: normalizeCase(s.dataTypeCase, DEFAULT_FORMAT_SETTINGS.dataTypeCase),
    functionCase: normalizeCase(s.functionCase, DEFAULT_FORMAT_SETTINGS.functionCase),
    identifierCase: normalizeCase(s.identifierCase, DEFAULT_FORMAT_SETTINGS.identifierCase),
    indentMode: normalizeIndentMode(s.indentMode, DEFAULT_FORMAT_SETTINGS.indentMode),
    indentSize: clampInt(s.indentSize, 1, 8, DEFAULT_FORMAT_SETTINGS.indentSize),
    indentStyle: normalizeIndentStyle(s.indentStyle, DEFAULT_FORMAT_SETTINGS.indentStyle),
    indentLogicalOperators: Boolean(s.indentLogicalOperators),
    expressionWidth: clampInt(s.expressionWidth, 1, 500, DEFAULT_FORMAT_SETTINGS.expressionWidth),
    linesBetweenQueries: clampInt(s.linesBetweenQueries, 0, 10, DEFAULT_FORMAT_SETTINGS.linesBetweenQueries),
    logicalOperatorNewline: normalizeLogicalNewline(
      s.logicalOperatorNewline,
      DEFAULT_FORMAT_SETTINGS.logicalOperatorNewline,
    ),
    denseOperators: Boolean(s.denseOperators),
    newlineBeforeSemicolon: Boolean(s.newlineBeforeSemicolon),
    commaStyle: normalizeCommaStyle(s.commaStyle, DEFAULT_FORMAT_SETTINGS.commaStyle),
    commasPerLine: clampInt(s.commasPerLine, 1, 10, DEFAULT_FORMAT_SETTINGS.commasPerLine),
    commaSpacing: normalizeCommaSpacing(s.commaSpacing, DEFAULT_FORMAT_SETTINGS.commaSpacing),
    alignAliases: Boolean(s.alignAliases),
    aliasPosition: clampInt(s.aliasPosition, 0, 300, DEFAULT_FORMAT_SETTINGS.aliasPosition),
    alignEquals: Boolean(s.alignEquals),
    alignComments: Boolean(s.alignComments),
    alignCommas: Boolean(s.alignCommas),
    newlineBeforeLineComment: Boolean(s.newlineBeforeLineComment),
    blankLineAroundSetOperators: Boolean(s.blankLineAroundSetOperators),
    stackGroupByList: s.stackGroupByList !== false,
    stackOrderByList: s.stackOrderByList !== false,
    newlineAfterFrom: s.newlineAfterFrom !== false,
    newlineAfterWhere: s.newlineAfterWhere !== false,
    newlineAfterHaving: s.newlineAfterHaving !== false,
    indentWhereLogicalOperators: Boolean(s.indentWhereLogicalOperators),
    indentHavingLogicalOperators: Boolean(s.indentHavingLogicalOperators),
    indentJoinOnLogicalOperators: Boolean(s.indentJoinOnLogicalOperators),
    newlineBeforeJoinOn: Boolean(s.newlineBeforeJoinOn),
    newlineAfterJoinOn: Boolean(s.newlineAfterJoinOn),
    alignJoinOnLogicalOperators: Boolean(s.alignJoinOnLogicalOperators),
    conditionBracketStyle: normalizeConditionBracketStyle(
      s.conditionBracketStyle,
      DEFAULT_FORMAT_SETTINGS.conditionBracketStyle,
    ),
    caseCompactWidth: clampInt(s.caseCompactWidth, 0, 200, DEFAULT_FORMAT_SETTINGS.caseCompactWidth),
    caseWhenNewlineAfter: Boolean(s.caseWhenNewlineAfter),
    caseThenNewlineBefore: Boolean(s.caseThenNewlineBefore),
    caseThenNewlineAfter: Boolean(s.caseThenNewlineAfter),
    caseElseNewlineAfter: Boolean(s.caseElseNewlineAfter),
    caseKeywordNewline: Boolean(s.caseKeywordNewline),
    insertItemsPerLine: clampInt(s.insertItemsPerLine, 0, 10, DEFAULT_FORMAT_SETTINGS.insertItemsPerLine),
    singleLineInsert: Boolean(s.singleLineInsert),
    expandCreateTable: Boolean(s.expandCreateTable),
    overBracketNewlineBefore: Boolean(s.overBracketNewlineBefore),
    bracketSpacing: normalizeBracketSpacing(s.bracketSpacing, DEFAULT_FORMAT_SETTINGS.bracketSpacing),
    emptyLines: normalizeEmptyLines(s.emptyLines, DEFAULT_FORMAT_SETTINGS.emptyLines),
    smallStatementWidth: clampInt(s.smallStatementWidth, 0, 500, DEFAULT_FORMAT_SETTINGS.smallStatementWidth),
    doubleNewlineAfterSemicolon: Boolean(s.doubleNewlineAfterSemicolon),
    alignOperators: Boolean(s.alignOperators),
    alignConcat: Boolean(s.alignConcat),
    newlineBeforeConcat: Boolean(s.newlineBeforeConcat),
    newlineAfterConcat: Boolean(s.newlineAfterConcat),
    blockCommentNewline: Boolean(s.blockCommentNewline),
    convertLineComments: Boolean(s.convertLineComments),
    initialIndent: clampInt(s.initialIndent, 0, 40, DEFAULT_FORMAT_SETTINGS.initialIndent),
    keepFirstLineIndent: Boolean(s.keepFirstLineIndent),
    customKeywords: normalizeWordList(s.customKeywords),
    customFunctions: normalizeWordList(s.customFunctions),
    noFormatStart: normalizeDirectiveText(s.noFormatStart, DEFAULT_FORMAT_SETTINGS.noFormatStart),
    noFormatEnd: normalizeDirectiveText(s.noFormatEnd, DEFAULT_FORMAT_SETTINGS.noFormatEnd),
    finalNewline: normalizeFinalNewline(s.finalNewline, DEFAULT_FORMAT_SETTINGS.finalNewline),
    ignoreDirectives: s.ignoreDirectives !== false,
    maxFileSizeKB: clampInt(s.maxFileSizeKB, 16, 8192, DEFAULT_FORMAT_SETTINGS.maxFileSizeKB),
    paramTypes: s.paramTypes && typeof s.paramTypes === 'object' ? s.paramTypes : {},
  };
}

function indentUnitFor(settings: FormatSettings, editor: EditorFormatOptions): string {
  const editorTabSize = clampInt(editor?.tabSize, 1, 16, 2);
  const useTabs =
    settings.indentMode === 'tabs' || (settings.indentMode === 'editor' && editor?.insertSpaces === false);
  if (useTabs) return '\t';
  const width = settings.indentMode === 'editor' ? editorTabSize : settings.indentSize;
  return ' '.repeat(width);
}

function postprocessOptionsFor(settings: FormatSettings, editor: EditorFormatOptions): PostprocessOptions {
  return {
    indentUnit: indentUnitFor(settings, editor),
    indentStyle: settings.indentStyle,
    indentLogicalOperators: settings.indentLogicalOperators,
    commaStyle: settings.commaStyle,
    commasPerLine: settings.commasPerLine,
    commaSpacing: settings.commaSpacing,
    alignAliases: settings.alignAliases,
    aliasPosition: settings.aliasPosition,
    alignEquals: settings.alignEquals,
    alignComments: settings.alignComments,
    alignCommas: settings.alignCommas,
    newlineBeforeLineComment: settings.newlineBeforeLineComment,
    blankLineAroundSetOperators: settings.blankLineAroundSetOperators,
    stackGroupByList: settings.stackGroupByList,
    stackOrderByList: settings.stackOrderByList,
    newlineAfterFrom: settings.newlineAfterFrom,
    newlineAfterWhere: settings.newlineAfterWhere,
    newlineAfterHaving: settings.newlineAfterHaving,
    indentWhereLogicalOperators: settings.indentWhereLogicalOperators,
    indentHavingLogicalOperators: settings.indentHavingLogicalOperators,
    indentJoinOnLogicalOperators: settings.indentJoinOnLogicalOperators,
    newlineBeforeJoinOn: settings.newlineBeforeJoinOn,
    newlineAfterJoinOn: settings.newlineAfterJoinOn,
    alignJoinOnLogicalOperators: settings.alignJoinOnLogicalOperators,
    conditionBracketStyle: settings.conditionBracketStyle,
    caseCompactWidth: settings.caseCompactWidth,
    caseWhenNewlineAfter: settings.caseWhenNewlineAfter,
    caseThenNewlineBefore: settings.caseThenNewlineBefore,
    caseThenNewlineAfter: settings.caseThenNewlineAfter,
    caseElseNewlineAfter: settings.caseElseNewlineAfter,
    caseKeywordNewline: settings.caseKeywordNewline,
    insertItemsPerLine: settings.insertItemsPerLine,
    singleLineInsert: settings.singleLineInsert,
    expandCreateTable: settings.expandCreateTable,
    overBracketNewlineBefore: settings.overBracketNewlineBefore,
    bracketSpacing: settings.bracketSpacing,
    emptyLines: settings.emptyLines,
    smallStatementWidth: settings.smallStatementWidth,
    doubleNewlineAfterSemicolon: settings.doubleNewlineAfterSemicolon,
    alignOperators: settings.alignOperators,
    alignConcat: settings.alignConcat,
    newlineBeforeConcat: settings.newlineBeforeConcat,
    newlineAfterConcat: settings.newlineAfterConcat,
    blockCommentNewline: settings.blockCommentNewline,
    convertLineComments: settings.convertLineComments,
    customKeywords: settings.customKeywords,
    customFunctions: settings.customFunctions,
    keywordCase: settings.keywordCase,
    functionCase: settings.functionCase,
  };
}

/** Extra, optional inputs for formatSqlCore (all default to legacy behaviour when omitted). */
export interface FormatCoreExtras {
  post?: PostprocessOptions;
  directiveStart?: string;
  directiveEnd?: string;
}

export function buildFormatOptions(
  settings: FormatSettings,
  editor: EditorFormatOptions,
  language: SqlLanguage,
): FormatOptionsWithLanguage {
  const s = normalizeFormatSettings(settings);
  const editorTabSize = clampInt(editor?.tabSize, 1, 16, 2);
  const tabWidth =
    s.indentMode === 'editor' ? editorTabSize : s.indentMode === 'tabs' ? s.indentSize : s.indentSize;
  const useTabs = s.indentMode === 'tabs' || (s.indentMode === 'editor' && editor?.insertSpaces === false);

  const paramTypes = buildParamTypes(s.paramTypes);
  const options: FormatOptionsWithLanguage = {
    language,
    tabWidth,
    useTabs,
    keywordCase: s.keywordCase,
    dataTypeCase: s.dataTypeCase,
    functionCase: s.functionCase,
    identifierCase: s.identifierCase,
    indentStyle: s.indentStyle,
    logicalOperatorNewline: s.logicalOperatorNewline,
    expressionWidth: s.expressionWidth,
    linesBetweenQueries: s.linesBetweenQueries,
    denseOperators: s.denseOperators,
    newlineBeforeSemicolon: s.newlineBeforeSemicolon,
  };
  if (paramTypes) options.paramTypes = paramTypes;
  return options;
}

export function detectEol(text: string): '\n' | '\r\n' {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Build the line-comment matcher for a configured directive text, e.g. `sql-formatter: off`. */
function directiveRegex(text: string): RegExp | undefined {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return undefined;
  return new RegExp(`^--\\s*${words.map(escapeRegExp).join('\\s*')}\\s*$`, 'i');
}

/** Locate line comment directives (only when the comment starts the line, i.e. only whitespace before it). */
function findLineDirectives(
  sqlLf: string,
  dialect: SqlLanguage,
  startText: string,
  endText: string,
): Map<number, 'off' | 'on'> {
  const result = new Map<number, 'off' | 'on'>();
  const startKey = startText.trim().toLowerCase();
  const endKey = endText.trim().toLowerCase();
  if (!startKey || !endKey || startKey === endKey) return result;
  const startRe = directiveRegex(startText);
  const endRe = directiveRegex(endText);
  if (!startRe || !endRe) return result;
  if (!sqlLf.includes('--')) return result;
  const { tokens } = scan(sqlLf, dialect);
  let line = 0;
  let lineStart = 0;
  for (const t of tokens) {
    while (lineStart <= t.start) {
      const nl = sqlLf.indexOf('\n', lineStart);
      if (nl === -1 || nl >= t.start) break;
      line++;
      lineStart = nl + 1;
    }
    if (t.type !== 'comment' || !t.value.startsWith('--')) continue;
    const prefix = sqlLf.slice(lineStart, t.start);
    if (!/^[ \t]*$/.test(prefix)) continue;
    const trimmed = t.value.trim();
    if (startRe.test(trimmed)) result.set(line, 'off');
    else if (endRe.test(trimmed)) result.set(line, 'on');
  }
  return result;
}

/** Core formatting on LF-normalized text, returning LF-normalized text without trailing newline handling. */
export function formatSqlCore(
  sqlLf: string,
  options: FormatOptionsWithLanguage,
  ignoreDirectives: boolean,
  dialect: SqlLanguage,
  extras: FormatCoreExtras = {},
): string {
  if (sqlLf.trim().length === 0) return sqlLf;

  const post = (out: string): string => {
    if (!extras.post) return out;
    const once = postprocessSql(out, dialect, extras.post);
    // Converting line comments to block comments changes how sql-formatter lays them out on the
    // next run (a trailing block comment moves to its own line). Re-normalize once so the very
    // first format already produces the stable form.
    if (!extras.post.convertLineComments || once === out) return once;
    try {
      const rebased = sqlFormat(once, options);
      if (rebased.trim().length === 0) return once;
      return postprocessSql(rebased, dialect, extras.post);
    } catch {
      return once;
    }
  };
  const directiveStart = extras.directiveStart ?? DEFAULT_FORMAT_SETTINGS.noFormatStart;
  const directiveEnd = extras.directiveEnd ?? DEFAULT_FORMAT_SETTINGS.noFormatEnd;
  const directives = ignoreDirectives
    ? findLineDirectives(sqlLf, dialect, directiveStart, directiveEnd)
    : new Map<number, 'off' | 'on'>();

  if (directives.size === 0) {
    const out = sqlFormat(sqlLf, options);
    return out.trim().length === 0 ? sqlLf : post(out);
  }

  const lines = sqlLf.split('\n');
  const kinds: boolean[] = [];
  let active = true;
  for (let i = 0; i < lines.length; i++) {
    const d = directives.get(i);
    if (d === 'off') {
      active = false;
      kinds.push(false);
    } else if (d === 'on') {
      kinds.push(false);
      active = true;
    } else {
      kinds.push(active);
    }
  }

  const parts: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const kind = kinds[i];
    let j = i;
    while (j < lines.length && kinds[j] === kind) j++;
    const chunkLines = lines.slice(i, j);
    if (!kind) {
      parts.push(chunkLines.join('\n'));
    } else {
      const chunk = chunkLines.join('\n');
      if (chunk.trim().length === 0) {
        // Keep blank gaps between segments so protected regions stay visually separated.
        if (parts.length > 0 && j < lines.length) parts.push('');
      } else {
        parts.push(post(sqlFormat(chunk, options)));
      }
    }
    i = j;
  }
  const joined = parts.join('\n').trim();
  return joined.length === 0 ? sqlLf : joined;
}

export interface FormatTextResult {
  text: string;
  changed: boolean;
}

/** Whole-document left shift: keep the first line's indentation or apply a fixed number of spaces. */
function documentIndentShift(originalText: string, settings: FormatSettings): string {
  if (settings.keepFirstLineIndent) {
    for (const line of originalText.split('\n')) {
      if (line.trim().length === 0) continue;
      return /^[ \t]*/.exec(line)?.[0] ?? '';
    }
    return '';
  }
  return settings.initialIndent > 0 ? ' '.repeat(settings.initialIndent) : '';
}

/**
 * Last-resort fallback when the whole document fails to parse (typically because the user is
 * mid-edit and one statement has an unterminated string or missing parens): format the statements
 * that do parse, keep the broken ones verbatim. Returns null when nothing could be formatted so
 * the caller can surface the original error.
 */
function formatStatementsPartially(
  sqlLf: string,
  options: FormatOptionsWithLanguage,
  ignoreDirectives: boolean,
  dialect: SqlLanguage,
  extras: FormatCoreExtras,
): string | null {
  const statements = splitStatements(sqlLf, dialect);
  if (statements.length < 2) return null;
  let out = '';
  let cursor = 0;
  let formattedCount = 0;
  for (const stmt of statements) {
    out += sqlLf.slice(cursor, stmt.baseOffset);
    cursor = stmt.baseOffset;
    const raw = sqlLf.slice(stmt.baseOffset, stmt.end);
    try {
      const piece = formatSqlCore(raw, options, ignoreDirectives, dialect, extras);
      if (piece.trim().length > 0) {
        out += piece.trim();
        formattedCount++;
      } else {
        out += raw;
      }
    } catch {
      out += raw;
    }
    cursor = stmt.end;
  }
  out += sqlLf.slice(cursor);
  return formattedCount > 0 ? out : null;
}

/** Format a whole document, preserving the original EOL style and trailing newline. */
export function formatDocumentText(
  text: string,
  settings: FormatSettings,
  editor: EditorFormatOptions,
  language: SqlLanguage,
): FormatTextResult {
  if (text.trim().length === 0) return { text, changed: false };
  const s = normalizeFormatSettings(settings);
  const eol = detectEol(text);
  const hadTrailingNewline = /\r?\n$/.test(text);
  const sqlLf = text.replace(/\r\n?/g, '\n');
  const options = buildFormatOptions(s, editor, language);
  const extras: FormatCoreExtras = {
    post: postprocessOptionsFor(s, editor),
    directiveStart: s.noFormatStart,
    directiveEnd: s.noFormatEnd,
  };
  let formatted: string;
  try {
    formatted = formatSqlCore(sqlLf, options, s.ignoreDirectives, language, extras);
  } catch (err) {
    const partial = formatStatementsPartially(sqlLf, options, s.ignoreDirectives, language, extras);
    if (partial === null) throw err;
    formatted = partial;
  }
  formatted = formatted.replace(/^\n+/, '').replace(/\s+$/, '');
  if (formatted.length === 0) return { text, changed: false };
  const shift = documentIndentShift(sqlLf, s);
  if (shift) {
    formatted = formatted
      .split('\n')
      .map((line) => (line.length > 0 ? shift + line : line))
      .join('\n');
  }
  const wantTrailingNewline =
    s.finalNewline === 'always' ? true : s.finalNewline === 'never' ? false : hadTrailingNewline;
  if (wantTrailingNewline) formatted += '\n';
  const output = eol === '\r\n' ? formatted.replace(/\n/g, '\r\n') : formatted;
  return { text: output, changed: output !== text };
}

export interface OffsetEdit {
  start: number;
  end: number;
  newText: string;
}

/**
 * Format a range of a document (selection formatting).
 * Keeps the whitespace prefix/suffix outside the edit; re-indents lines with the base indentation.
 * Falls back to expanding to the enclosing complete statements when the selection is a partial statement.
 */
export function formatRangeEdit(
  fullText: string,
  rangeStart: number,
  rangeEnd: number,
  settings: FormatSettings,
  editor: EditorFormatOptions,
  language: SqlLanguage,
  allowExpand = true,
): OffsetEdit | null {
  const start = Math.max(0, Math.min(fullText.length, rangeStart));
  const end = Math.max(start, Math.min(fullText.length, rangeEnd));
  const selected = fullText.slice(start, end);
  if (selected.trim().length === 0) return null;

  const prefix = /^\s*/.exec(selected)?.[0] ?? '';
  const suffix = /\s*$/.exec(selected)?.[0] ?? '';
  const coreStart = start + prefix.length;
  const coreEnd = end - suffix.length;
  if (coreEnd <= coreStart) return null;

  // Base indentation comes from the document line where the selection starts, not only from
  // the selected text (a selection may begin after the leading indentation).
  const selLineStart = fullText.lastIndexOf('\n', start - 1) + 1;
  const beforeOnLine = fullText.slice(selLineStart, start);
  const lineIndent = /^[ \t]*$/.test(beforeOnLine)
    ? beforeOnLine
    : (/^[ \t]*/.exec(beforeOnLine)?.[0] ?? '');
  const baseIndent = lineIndent;
  const core = fullText.slice(coreStart, coreEnd);
  const eol = detectEol(fullText);
  const norm = normalizeFormatSettings(settings);
  const options = buildFormatOptions(norm, editor, language);
  const extras: FormatCoreExtras = {
    post: postprocessOptionsFor(norm, editor),
    directiveStart: norm.noFormatStart,
    directiveEnd: norm.noFormatEnd,
  };

  let formatted: string;
  try {
    formatted = formatSqlCore(core.replace(/\r\n?/g, '\n'), options, norm.ignoreDirectives, language, extras);
  } catch {
    // A selection inside an unterminated string / mid-edit statement cannot be parsed on its own;
    // expand to the enclosing complete statements when possible. If even those fail, leave the
    // document untouched instead of surfacing a raw parser error during save/format-on-save.
    if (!allowExpand) return null;
    try {
      const statements = splitStatements(fullText, language);
      const first = statements.find((s) => s.end > coreStart);
      const last = [...statements].reverse().find((s) => s.start < coreEnd);
      if (first && last && last.end >= first.start) {
        return formatRangeEdit(fullText, first.start, last.end, settings, editor, language, false);
      }
    } catch {
      // fall through
    }
    return null;
  }

  const lines = formatted.split('\n');
  const indented = lines.map((line, idx) => (idx === 0 || line.length === 0 ? line : baseIndent + line));
  let newText = prefix + indented.join('\n') + suffix;
  if (eol === '\r\n') newText = newText.replace(/\r?\n/g, '\r\n');
  const oldText = fullText.slice(start, end);
  if (newText === oldText) return null;
  return { start, end, newText };
}

/** Format the statement under the cursor. Leading indentation of the statement line is preserved. */
export function formatStatementEdit(
  fullText: string,
  offset: number,
  settings: FormatSettings,
  editor: EditorFormatOptions,
  language: SqlLanguage,
): OffsetEdit | null {
  const statements = splitStatements(fullText, language);
  if (statements.length === 0) return null;
  const stmt = findStatementAt(statements, offset);
  if (!stmt) return null;

  const raw = fullText.slice(stmt.baseOffset, stmt.end);
  if (raw.trim().length === 0) return null;

  const lineStart = fullText.lastIndexOf('\n', stmt.baseOffset - 1) + 1;
  const before = fullText.slice(lineStart, stmt.baseOffset);
  const baseIndent = /^[ \t]*$/.test(before) ? before : '';

  const eol = detectEol(fullText);
  const norm = normalizeFormatSettings(settings);
  const options = buildFormatOptions(norm, editor, language);
  const extras: FormatCoreExtras = {
    post: postprocessOptionsFor(norm, editor),
    directiveStart: norm.noFormatStart,
    directiveEnd: norm.noFormatEnd,
  };
  const formatted = formatSqlCore(raw.replace(/\r\n?/g, '\n'), options, norm.ignoreDirectives, language, extras);
  const lines = formatted.split('\n').map((line, idx) => (idx === 0 || line.length === 0 ? line : baseIndent + line));
  let newText = lines.join('\n');
  if (eol === '\r\n') newText = newText.replace(/\r?\n/g, '\r\n');

  if (newText === raw) return null;
  return { start: stmt.baseOffset, end: stmt.end, newText };
}

/** One-line summary of a formatter error for notifications (sql-formatter messages can be tens of KB). */
export function summarizeFormatError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const firstLine = raw.split('\n')[0] ?? raw;
  return firstLine.length > 220 ? firstLine.slice(0, 217) + '...' : firstLine;
}
