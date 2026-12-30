import { format as sqlFormat, type FormatOptionsWithLanguage, type ParamTypes } from 'sql-formatter';
import type { SqlLanguage } from './dialects';
import { findStatementAt, scan, splitStatements } from './scanner';
import type {
  CaseRule,
  FormatSettings,
  IndentMode,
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
    expressionWidth: clampInt(s.expressionWidth, 1, 500, DEFAULT_FORMAT_SETTINGS.expressionWidth),
    linesBetweenQueries: clampInt(s.linesBetweenQueries, 0, 10, DEFAULT_FORMAT_SETTINGS.linesBetweenQueries),
    logicalOperatorNewline: normalizeLogicalNewline(
      s.logicalOperatorNewline,
      DEFAULT_FORMAT_SETTINGS.logicalOperatorNewline,
    ),
    denseOperators: Boolean(s.denseOperators),
    newlineBeforeSemicolon: Boolean(s.newlineBeforeSemicolon),
    ignoreDirectives: s.ignoreDirectives !== false,
    maxFileSizeKB: clampInt(s.maxFileSizeKB, 16, 8192, DEFAULT_FORMAT_SETTINGS.maxFileSizeKB),
    paramTypes: s.paramTypes && typeof s.paramTypes === 'object' ? s.paramTypes : {},
  };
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
    indentStyle: 'standard',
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

const DIRECTIVE_RE = /^--\s*sql-formatter:\s*(off|on)\s*$/i;

/** Locate line comment directives (only when the comment starts the line, i.e. only whitespace before it). */
function findLineDirectives(sqlLf: string, dialect: SqlLanguage): Map<number, 'off' | 'on'> {
  const result = new Map<number, 'off' | 'on'>();
  if (!sqlLf.includes('sql-formatter:')) return result;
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
    const m = DIRECTIVE_RE.exec(t.value.trim());
    if (m) result.set(line, m[1].toLowerCase() as 'off' | 'on');
  }
  return result;
}

/** Core formatting on LF-normalized text, returning LF-normalized text without trailing newline handling. */
export function formatSqlCore(
  sqlLf: string,
  options: FormatOptionsWithLanguage,
  ignoreDirectives: boolean,
  dialect: SqlLanguage,
): string {
  if (sqlLf.trim().length === 0) return sqlLf;

  const directives = ignoreDirectives ? findLineDirectives(sqlLf, dialect) : new Map<number, 'off' | 'on'>();

  if (directives.size === 0) {
    const out = sqlFormat(sqlLf, options);
    return out.trim().length === 0 ? sqlLf : out;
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
        parts.push(sqlFormat(chunk, options));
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

/** Format a whole document, preserving the original EOL style and trailing newline. */
export function formatDocumentText(
  text: string,
  settings: FormatSettings,
  editor: EditorFormatOptions,
  language: SqlLanguage,
): FormatTextResult {
  if (text.trim().length === 0) return { text, changed: false };
  const eol = detectEol(text);
  const hadTrailingNewline = /\r?\n$/.test(text);
  const sqlLf = text.replace(/\r\n?/g, '\n');
  const options = buildFormatOptions(settings, editor, language);
  let formatted = formatSqlCore(sqlLf, options, normalizeFormatSettings(settings).ignoreDirectives, language);
  formatted = formatted.replace(/^\n+/, '').replace(/\s+$/, '');
  if (formatted.length === 0) return { text, changed: false };
  if (hadTrailingNewline) formatted += '\n';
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

  let formatted: string;
  try {
    formatted = formatSqlCore(core.replace(/\r\n?/g, '\n'), options, norm.ignoreDirectives, language);
  } catch (err) {
    if (allowExpand) {
      const statements = splitStatements(fullText, language);
      const first = statements.find((s) => s.end > coreStart);
      const last = [...statements].reverse().find((s) => s.start < coreEnd);
      if (first && last && last.end >= first.start) {
        const edit = formatRangeEdit(fullText, first.start, last.end, settings, editor, language, false);
        if (edit) return edit;
      }
    }
    throw err;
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
  const formatted = formatSqlCore(raw.replace(/\r\n?/g, '\n'), options, norm.ignoreDirectives, language);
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
