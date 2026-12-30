import { scan, type Token } from './scanner';
import type { SqlLanguage } from './dialects';
import { applyClauseLayout, type ClauseOptions } from './postprocess-clause';
import {
  applySpacingPasses,
  applyConvertLineComments,
  type BracketSpacing,
  type EmptyLines,
  type SpacingOptions,
} from './postprocess-spacing';
import { applyStructureLayout, type StructureOptions } from './postprocess-structure';
import type { CaseRule, CommaSpacing, CommaStyle, IndentStyle } from './settings';

/**
 * SQLinForm-inspired fine-grained styling options applied after sql-formatter has produced its
 * base layout. Every pass is token-aware (using the built-in scanner) and the complete pipeline
 * is verified against the token stream of the input: if a pass would ever change anything except
 * whitespace (or move a comma across lines), the original sql-formatter output is returned.
 */
export interface PostprocessOptions extends ClauseOptions, StructureOptions {
  indentUnit: string;
  indentStyle: IndentStyle;
  indentLogicalOperators: boolean;
  commaStyle: CommaStyle;
  commasPerLine: number;
  commaSpacing: CommaSpacing;
  alignAliases: boolean;
  aliasPosition: number;
  alignEquals: boolean;
  alignComments: boolean;
  alignCommas: boolean;
  newlineBeforeLineComment: boolean;
  bracketSpacing: BracketSpacing;
  emptyLines: EmptyLines;
  smallStatementWidth: number;
  doubleNewlineAfterSemicolon: boolean;
  alignOperators: boolean;
  alignConcat: boolean;
  newlineBeforeConcat: boolean;
  newlineAfterConcat: boolean;
  blockCommentNewline: boolean;
  convertLineComments: boolean;
  customKeywords: string[];
  customFunctions: string[];
  keywordCase: CaseRule;
  functionCase: CaseRule;
}

interface LineModel {
  raw: string;
  start: number;
  indent: string;
  /** False when the line intersects or continues a multi-line string / comment. */
  safe: boolean;
  tokens: Token[];
}

const CLAUSE_WORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'GROUP',
  'ORDER',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'UNION',
  'EXCEPT',
  'INTERSECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'MERGE',
  'WITH',
  'VALUES',
  'SET',
  'ON',
  'JOIN',
  'LEFT',
  'RIGHT',
  'INNER',
  'OUTER',
  'FULL',
  'CROSS',
  'NATURAL',
  'WINDOW',
  'QUALIFY',
  'RETURNING',
  'FETCH',
  'FOR',
  'INTO',
]);

const RESERVED_ALIAS_WORDS = new Set([
  ...CLAUSE_WORDS,
  'ALL',
  'AND',
  'ANY',
  'AS',
  'ASC',
  'BEGIN',
  'BETWEEN',
  'BY',
  'CASE',
  'CREATE',
  'DECLARE',
  'DESC',
  'DISTINCT',
  'DROP',
  'ELSE',
  'END',
  'EXISTS',
  'FALSE',
  'FIRST',
  'IF',
  'ILIKE',
  'IN',
  'INDEX',
  'IS',
  'LAST',
  'LIKE',
  'LOCKED',
  'LOOP',
  'NOT',
  'NOWAIT',
  'NULL',
  'NULLS',
  'OR',
  'OVER',
  'PARTITION',
  'PIVOT',
  'SAMPLE',
  'SKIP',
  'SOME',
  'START',
  'TABLE',
  'THEN',
  'TOP',
  'TRUE',
  'UNPIVOT',
  'VIEW',
  'WHEN',
  'WHILE',
  'ALTER',
  'TRUNCATE',
  'LATERAL',
  'APPLY',
  'CONNECT',
]);

const COMPARISON_OPS = new Set(['=', '==', '<>', '!=', '>=', '<=', '>', '<']);

function analyzeLines(text: string, dialect: SqlLanguage): LineModel[] {
  const rawLines = text.split('\n');
  const lines: LineModel[] = [];
  const starts: number[] = [];
  let pos = 0;
  for (const raw of rawLines) {
    starts.push(pos);
    lines.push({ raw, start: pos, indent: /^[ \t]*/.exec(raw)?.[0] ?? '', safe: true, tokens: [] });
    pos += raw.length + 1;
  }
  const { tokens } = scan(text, dialect);
  const lineAt = (offset: number): number => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  for (const t of tokens) {
    const first = lineAt(t.start);
    const last = lineAt(Math.max(t.start, t.end - 1));
    if (first !== last) {
      for (let k = first; k <= last && k < lines.length; k++) lines[k].safe = false;
      continue;
    }
    lines[first].tokens.push(t);
  }
  return lines;
}

function joinLines(lines: LineModel[]): string {
  return lines.map((l) => l.raw).join('\n');
}

interface TextEdit {
  start: number;
  end: number;
  text: string;
}

function applyTextEdits(text: string, edits: TextEdit[]): string {
  if (edits.length === 0) return text;
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  let out = text;
  let limit = Number.POSITIVE_INFINITY;
  for (const e of sorted) {
    if (e.end > limit || e.start < 0 || e.start > e.end) continue;
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    limit = e.start;
  }
  return out;
}

function scanLine(line: string, dialect: SqlLanguage): Token[] | null {
  const { tokens, errors } = scan(line, dialect);
  return errors.length > 0 ? null : tokens;
}

function applyCustomCase(text: string, dialect: SqlLanguage, opts: PostprocessOptions): string {
  const keywords =
    opts.customKeywords.length > 0 && opts.keywordCase !== 'preserve'
      ? new Set(opts.customKeywords.map((w) => w.toUpperCase()))
      : undefined;
  const functions =
    opts.customFunctions.length > 0 && opts.functionCase !== 'preserve'
      ? new Set(opts.customFunctions.map((w) => w.toUpperCase()))
      : undefined;
  if (!keywords && !functions) return text;

  const { tokens } = scan(text, dialect);
  let out = '';
  let last = 0;
  let changed = false;
  for (const t of tokens) {
    if (t.type !== 'word') continue;
    const upper = t.value.toUpperCase();
    let next = t.value;
    if (keywords?.has(upper) && opts.keywordCase !== 'preserve') {
      next = opts.keywordCase === 'upper' ? upper : upper.toLowerCase();
    } else if (functions?.has(upper) && opts.functionCase !== 'preserve') {
      next = opts.functionCase === 'upper' ? upper : upper.toLowerCase();
    }
    if (next !== t.value) {
      out += text.slice(last, t.start) + next;
      last = t.end;
      changed = true;
    }
  }
  if (!changed) return text;
  return out + text.slice(last);
}

function applyCommaSpacing(text: string, dialect: SqlLanguage, spacing: CommaSpacing): string {
  if (spacing === 'after') return text;
  const beforeSpace = spacing === 'before' || spacing === 'around' ? ' ' : '';
  const afterSpace = spacing === 'around' ? ' ' : '';
  const lines = analyzeLines(text, dialect);
  const edits: TextEdit[] = [];
  for (const line of lines) {
    if (!line.safe) continue;
    const toks = line.tokens;
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k];
      if (!(t.type === 'punct' && t.value === ',')) continue;
      const prev = toks[k - 1];
      const next = toks[k + 1];
      if (prev && prev.type !== 'comment') {
        const gap = text.slice(prev.end, t.start);
        if (/^[ \t]*$/.test(gap)) edits.push({ start: prev.end, end: t.start, text: beforeSpace });
      }
      if (next && next.type !== 'comment') {
        const gap = text.slice(t.end, next.start);
        if (/^[ \t]*$/.test(gap)) edits.push({ start: t.end, end: next.start, text: afterSpace });
      }
    }
  }
  return applyTextEdits(text, edits);
}

function applyNewlineBeforeLineComment(text: string, dialect: SqlLanguage): string {
  const lines = analyzeLines(text, dialect);
  const out: string[] = [];
  for (const line of lines) {
    let handled = false;
    if (line.safe) {
      for (let k = 0; k < line.tokens.length; k++) {
        const t = line.tokens[k];
        if (t.type !== 'comment' || t.value.startsWith('/*')) continue;
        const hasCodeBefore = line.tokens.slice(0, k).some((x) => x.type !== 'comment');
        if (!hasCodeBefore) continue;
        const code = line.raw.slice(0, t.start - line.start).replace(/[ \t]+$/, '');
        if (!code) continue;
        out.push(code);
        out.push(line.indent + t.value);
        handled = true;
        break;
      }
    }
    if (!handled) out.push(line.raw);
  }
  return out.join('\n');
}

function applyLeadingCommas(text: string, dialect: SqlLanguage): string {
  const models = analyzeLines(text, dialect);
  const lines = models.map((m) => m.raw);
  const tokenCache: (Token[] | null | undefined)[] = models.map((m) => (m.safe ? scanLine(m.raw, dialect) : null));
  const getTokens = (index: number): Token[] | null => {
    if (tokenCache[index] === undefined) tokenCache[index] = scanLine(lines[index], dialect);
    return tokenCache[index] ?? null;
  };

  for (let i = 0; i < lines.length; i++) {
    const toks = getTokens(i);
    if (!toks) continue;
    const code = toks.filter((t) => t.type !== 'comment');
    if (code.length < 2) continue;
    const last = code[code.length - 1];
    if (!(last.type === 'punct' && last.value === ',')) continue;

    let j = i + 1;
    let targetCode: Token[] | null = null;
    let bail = false;
    while (j < lines.length) {
      const tj = getTokens(j);
      if (!tj) {
        bail = true;
        break;
      }
      const cj = tj.filter((t) => t.type !== 'comment');
      if (cj.length === 0) {
        j++;
        continue;
      }
      targetCode = cj;
      break;
    }
    if (bail || j >= lines.length || !targetCode) continue;
    const first = targetCode[0];
    if (first.type === 'punct' && [')', ']', ';', ','].includes(first.value)) continue;
    if (first.type === 'word' && CLAUSE_WORDS.has(first.value.toUpperCase())) continue;

    lines[i] = (lines[i].slice(0, last.start) + lines[i].slice(last.end)).replace(/[ \t]+$/, '');
    const targetIndent = /^[ \t]*/.exec(lines[j])?.[0] ?? '';
    const targetRest = lines[j].slice(targetIndent.length);
    lines[j] = targetIndent + ', ' + targetRest;
    tokenCache[i] = undefined;
    tokenCache[j] = undefined;
  }
  return lines.join('\n');
}

function isPlainCodeLine(line: LineModel): boolean {
  return line.safe && line.tokens.every((t) => t.type !== 'comment');
}

function startsCommaItem(line: LineModel): boolean {
  if (!isPlainCodeLine(line) || line.tokens.length === 0) return false;
  const last = line.tokens[line.tokens.length - 1];
  return last.type === 'punct' && last.value === ',';
}

function endsCommaItem(line: LineModel): boolean {
  if (!isPlainCodeLine(line) || line.tokens.length === 0) return false;
  const first = line.tokens[0];
  const last = line.tokens[line.tokens.length - 1];
  if (last.type === 'punct' && last.value === ',') return false;
  if (first.type === 'punct' && [')', ']', ';', ','].includes(first.value)) return false;
  if (first.type === 'word' && CLAUSE_WORDS.has(first.value.toUpperCase())) return false;
  return true;
}

function applyCommasPerLine(text: string, dialect: SqlLanguage, perLine: number): string {
  if (perLine <= 1) return text;
  const lines = analyzeLines(text, dialect);
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!startsCommaItem(lines[i])) {
      out.push(lines[i].raw);
      i++;
      continue;
    }
    const indent = lines[i].indent;
    let j = i;
    while (j < lines.length && lines[j].indent === indent && startsCommaItem(lines[j])) j++;
    let hasFinal = false;
    let end = j;
    if (j < lines.length && lines[j].indent === indent && endsCommaItem(lines[j])) {
      hasFinal = true;
      end = j + 1;
    }
    const count = end - i;
    if (count <= 1) {
      for (let k = i; k < end; k++) out.push(lines[k].raw);
      i = end;
      continue;
    }
    const items: string[] = [];
    for (let k = i; k < end; k++) {
      items.push(lines[k].raw.trim().replace(/,\s*$/, '').trimEnd());
    }
    for (let s = 0; s < items.length; s += perLine) {
      const chunk = items.slice(s, s + perLine).join(', ');
      const lastChunk = s + perLine >= items.length;
      out.push(indent + chunk + (!lastChunk || !hasFinal ? ',' : ''));
    }
    i = end;
  }
  return out.join('\n');
}

function isAliasToken(t: Token): boolean {
  if (t.type === 'quotedIdent') return true;
  if (t.type !== 'word') return false;
  return !RESERVED_ALIAS_WORDS.has(t.value.toUpperCase());
}

interface AliasMatch {
  exprEnd: number;
  asStart: number;
}

function aliasMatch(line: LineModel): AliasMatch | null {
  if (!line.safe) return null;
  const code = line.tokens.filter((t) => t.type !== 'comment');
  let endIdx = code.length - 1;
  if (endIdx < 0) return null;
  if (code[endIdx].type === 'punct' && code[endIdx].value === ',') endIdx--;
  if (endIdx < 2) return null;
  const alias = code[endIdx];
  const asTok = code[endIdx - 1];
  if (asTok.type !== 'word' || asTok.value.toUpperCase() !== 'AS') return null;
  if (!isAliasToken(alias)) return null;

  let depth = 0;
  for (let i = 0; i < endIdx - 1; i++) {
    const t = code[i];
    if (t.type !== 'punct') continue;
    if (t.value === '(' || t.value === '[') depth++;
    else if ((t.value === ')' || t.value === ']') && depth > 0) depth--;
  }
  if (depth !== 0) return null;

  const exprTok = code[endIdx - 2];
  if (exprTok.type === 'operator') return null;
  if (exprTok.type === 'punct' && [',', '.', '='].includes(exprTok.value)) return null;
  const exprEnd = exprTok.end - line.start;
  const asStart = asTok.start - line.start;
  if (!/^[ \t]+$/.test(line.raw.slice(exprEnd, asStart))) return null;
  return { exprEnd, asStart };
}

function sameGroup(first: LineModel, other: LineModel, opts: PostprocessOptions): boolean {
  return opts.indentStyle !== 'standard' || other.indent === first.indent;
}

function applyAlignAliases(text: string, dialect: SqlLanguage, opts: PostprocessOptions): string {
  const lines = analyzeLines(text, dialect);
  const matches = lines.map(aliasMatch);
  let i = 0;
  while (i < lines.length) {
    if (!matches[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < lines.length && matches[j + 1] && sameGroup(lines[i], lines[j + 1], opts)) j++;
    if (j > i || opts.aliasPosition > 0) {
      let maxExpr = 0;
      for (let k = i; k <= j; k++) maxExpr = Math.max(maxExpr, matches[k]!.exprEnd);
      for (let k = i; k <= j; k++) {
        const m = matches[k]!;
        const target = opts.aliasPosition > 0 ? Math.max(opts.aliasPosition - 1, m.exprEnd + 1) : maxExpr + 1;
        const pad = Math.max(1, target - m.exprEnd);
        const raw = lines[k].raw;
        lines[k].raw = raw.slice(0, m.exprEnd) + ' '.repeat(pad) + raw.slice(m.asStart);
      }
    }
    i = j + 1;
  }
  return joinLines(lines);
}

interface EqualsMatch {
  leftEnd: number;
  opStart: number;
}

function equalsMatch(line: LineModel): EqualsMatch | null {
  if (!line.safe) return null;
  const toks = line.tokens;
  if (toks.length < 3) return null;
  const code = toks.filter((t) => t.type !== 'comment');
  let depth = 0;
  for (let ci = 0; ci < code.length; ci++) {
    const t = code[ci];
    if (t.type === 'punct') {
      if (t.value === '(' || t.value === '[') depth++;
      else if ((t.value === ')' || t.value === ']') && depth > 0) depth--;
      continue;
    }
    if (depth !== 0 || t.type !== 'operator' || !COMPARISON_OPS.has(t.value)) continue;
    if (ci === 0) return null;
    const idx = toks.indexOf(t);
    if (idx <= 0) return null;
    const prev = toks[idx - 1];
    if (prev.type === 'comment') return null;
    const leftEnd = prev.end - line.start;
    const opStart = t.start - line.start;
    if (!/^[ \t]*$/.test(line.raw.slice(leftEnd, opStart))) return null;
    return { leftEnd, opStart };
  }
  return null;
}

function applyAlignEquals(text: string, dialect: SqlLanguage, opts: PostprocessOptions): string {
  const lines = analyzeLines(text, dialect);
  const matches = lines.map(equalsMatch);
  let i = 0;
  while (i < lines.length) {
    if (!matches[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < lines.length && matches[j + 1] && sameGroup(lines[i], lines[j + 1], opts)) j++;
    if (j > i) {
      let maxLeft = 0;
      for (let k = i; k <= j; k++) maxLeft = Math.max(maxLeft, matches[k]!.leftEnd);
      for (let k = i; k <= j; k++) {
        const m = matches[k]!;
        const pad = Math.max(1, maxLeft + 1 - m.leftEnd);
        const raw = lines[k].raw;
        lines[k].raw = raw.slice(0, m.leftEnd) + ' '.repeat(pad) + raw.slice(m.opStart);
      }
    }
    i = j + 1;
  }
  return joinLines(lines);
}

interface CommaMatch {
  codeEnd: number;
  commaEnd: number;
  suffix: string;
}

function commaMatch(line: LineModel): CommaMatch | null {
  if (!line.safe) return null;
  const code = line.tokens.filter((t) => t.type !== 'comment');
  if (code.length < 2) return null;
  const last = code[code.length - 1];
  if (!(last.type === 'punct' && last.value === ',')) return null;
  let codeEnd = last.start - line.start;
  while (codeEnd > 0 && (line.raw[codeEnd - 1] === ' ' || line.raw[codeEnd - 1] === '\t')) codeEnd--;
  if (codeEnd === 0) return null;
  const commaEnd = last.end - line.start;
  return { codeEnd, commaEnd, suffix: line.raw.slice(commaEnd) };
}

function applyAlignCommas(text: string, dialect: SqlLanguage, opts: PostprocessOptions): string {
  const lines = analyzeLines(text, dialect);
  const matches = lines.map(commaMatch);
  let i = 0;
  while (i < lines.length) {
    if (!matches[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < lines.length && matches[j + 1] && sameGroup(lines[i], lines[j + 1], opts)) j++;
    if (j > i) {
      let maxCodeEnd = 0;
      for (let k = i; k <= j; k++) maxCodeEnd = Math.max(maxCodeEnd, matches[k]!.codeEnd);
      for (let k = i; k <= j; k++) {
        const m = matches[k]!;
        const pad = Math.max(0, maxCodeEnd - m.codeEnd);
        const raw = lines[k].raw;
        lines[k].raw = raw.slice(0, m.codeEnd) + ' '.repeat(pad) + ',' + m.suffix;
      }
    }
    i = j + 1;
  }
  return joinLines(lines);
}

interface CommentMatch {
  codeEnd: number;
  commentStart: number;
}

function commentMatch(line: LineModel): CommentMatch | null {
  if (!line.safe) return null;
  const toks = line.tokens;
  if (toks.length < 2) return null;
  const last = toks[toks.length - 1];
  if (last.type !== 'comment') return null;
  if (!last.value.startsWith('--') && !last.value.startsWith('#')) return null;
  if (!toks.slice(0, -1).some((t) => t.type !== 'comment')) return null;
  let codeEnd = last.start - line.start;
  while (codeEnd > 0 && (line.raw[codeEnd - 1] === ' ' || line.raw[codeEnd - 1] === '\t')) codeEnd--;
  if (codeEnd === 0) return null;
  return { codeEnd, commentStart: last.start - line.start };
}

function applyAlignComments(text: string, dialect: SqlLanguage, opts: PostprocessOptions): string {
  const lines = analyzeLines(text, dialect);
  const matches = lines.map(commentMatch);
  let i = 0;
  while (i < lines.length) {
    if (!matches[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < lines.length && matches[j + 1] && sameGroup(lines[i], lines[j + 1], opts)) j++;
    if (j > i) {
      let maxCodeEnd = 0;
      for (let k = i; k <= j; k++) maxCodeEnd = Math.max(maxCodeEnd, matches[k]!.codeEnd);
      for (let k = i; k <= j; k++) {
        const m = matches[k]!;
        const pad = Math.max(1, maxCodeEnd + 1 - m.codeEnd);
        const raw = lines[k].raw;
        lines[k].raw = raw.slice(0, m.codeEnd) + ' '.repeat(pad) + raw.slice(m.commentStart);
      }
    }
    i = j + 1;
  }
  return joinLines(lines);
}

function applyIndentLogicalOperators(text: string, dialect: SqlLanguage, indentUnit: string): string {
  if (!indentUnit) return text;
  const lines = analyzeLines(text, dialect);
  for (const line of lines) {
    if (!line.safe) continue;
    if (/^(AND|OR)\b/i.test(line.raw.slice(line.indent.length))) {
      line.raw = indentUnit + line.raw;
    }
  }
  return joinLines(lines);
}

interface TokenSignature {
  code: string;
  comments: string;
  normalizedComments: string;
}

function normalizeCommentText(value: string): string {
  let text = value.trim();
  if (text.startsWith('--')) text = text.slice(2);
  else if (text.startsWith('#')) text = text.slice(1);
  else if (text.startsWith('/*')) text = text.slice(2);
  if (text.endsWith('*/')) text = text.slice(0, -2);
  return text.trim();
}

function tokenSignature(text: string, dialect: SqlLanguage): TokenSignature {
  const { tokens } = scan(text, dialect);
  const code: string[] = [];
  const comments: string[] = [];
  const normalized: string[] = [];
  for (const t of tokens) {
    if (t.type === 'comment') {
      comments.push(t.value);
      normalized.push(normalizeCommentText(t.value));
      continue;
    }
    const value = t.type === 'word' ? t.value.toLowerCase() : t.value;
    code.push(`${t.type}:${value}`);
  }
  comments.sort();
  normalized.sort();
  return {
    code: code.join('\u0001'),
    comments: comments.join('\u0001'),
    normalizedComments: normalized.join('\u0001'),
  };
}

/** Keep the caller from double-indenting logical operators when the global switch is on. */
function clauseOptionsFor(opts: PostprocessOptions): ClauseOptions {
  if (!opts.indentLogicalOperators) return opts;
  return {
    ...opts,
    indentWhereLogicalOperators: false,
    indentHavingLogicalOperators: false,
    indentJoinOnLogicalOperators: false,
  };
}

/** smallStatementWidth is only safe when no other line-oriented style option is active. */
function spacingOptionsFor(opts: PostprocessOptions): SpacingOptions {
  const allowSmall =
    opts.indentStyle === 'standard' &&
    opts.commaStyle === 'trailing' &&
    !opts.alignAliases &&
    !opts.alignEquals &&
    !opts.alignComments &&
    !opts.alignCommas &&
    !opts.indentLogicalOperators &&
    !opts.alignOperators &&
    !opts.alignConcat &&
    opts.bracketSpacing === 'none' &&
    opts.conditionBracketStyle === 'auto' &&
    opts.caseCompactWidth === 0 &&
    !opts.caseKeywordNewline &&
    opts.insertItemsPerLine === 0 &&
    !opts.expandCreateTable &&
    !opts.newlineBeforeJoinOn &&
    !opts.newlineAfterJoinOn &&
    !opts.blankLineAroundSetOperators;
  if (allowSmall) return opts;
  return { ...opts, smallStatementWidth: 0 };
}

export function hasActivePostprocess(opts: PostprocessOptions): boolean {
  return (
    opts.indentLogicalOperators ||
    opts.commaStyle === 'leading' ||
    opts.commasPerLine > 1 ||
    opts.commaSpacing !== 'after' ||
    opts.alignAliases ||
    opts.alignEquals ||
    opts.alignComments ||
    opts.alignCommas ||
    opts.newlineBeforeLineComment ||
    opts.blankLineAroundSetOperators ||
    !opts.stackGroupByList ||
    !opts.stackOrderByList ||
    !opts.newlineAfterFrom ||
    !opts.newlineAfterWhere ||
    !opts.newlineAfterHaving ||
    opts.indentWhereLogicalOperators ||
    opts.indentHavingLogicalOperators ||
    opts.indentJoinOnLogicalOperators ||
    opts.newlineBeforeJoinOn ||
    opts.newlineAfterJoinOn ||
    opts.alignJoinOnLogicalOperators ||
    opts.conditionBracketStyle !== 'auto' ||
    opts.caseCompactWidth > 0 ||
    opts.caseWhenNewlineAfter ||
    opts.caseThenNewlineBefore ||
    opts.caseThenNewlineAfter ||
    opts.caseElseNewlineAfter ||
    opts.caseKeywordNewline ||
    opts.insertItemsPerLine > 0 ||
    opts.singleLineInsert ||
    opts.expandCreateTable ||
    opts.overBracketNewlineBefore ||
    opts.bracketSpacing !== 'none' ||
    opts.emptyLines !== 'all' ||
    opts.smallStatementWidth > 0 ||
    opts.doubleNewlineAfterSemicolon ||
    opts.alignOperators ||
    opts.alignConcat ||
    opts.newlineBeforeConcat ||
    opts.newlineAfterConcat ||
    opts.blockCommentNewline ||
    opts.convertLineComments ||
    (opts.customKeywords.length > 0 && opts.keywordCase !== 'preserve') ||
    (opts.customFunctions.length > 0 && opts.functionCase !== 'preserve')
  );
}

export function postprocessSql(sql: string, dialect: SqlLanguage, opts: PostprocessOptions): string {
  if (!sql || !hasActivePostprocess(opts)) return sql;
  try {
    const before = tokenSignature(sql, dialect);
    let out = sql;
    if (
      (opts.customKeywords.length > 0 && opts.keywordCase !== 'preserve') ||
      (opts.customFunctions.length > 0 && opts.functionCase !== 'preserve')
    ) {
      out = applyCustomCase(out, dialect, opts);
    }
    if (opts.indentStyle === 'standard') {
      out = applyStructureLayout(out, dialect, opts);
      out = applyClauseLayout(out, dialect, clauseOptionsFor(opts));
    }
    out = applySpacingPasses(out, dialect, spacingOptionsFor(opts), opts.indentUnit);
    if (opts.commaSpacing !== 'after') out = applyCommaSpacing(out, dialect, opts.commaSpacing);
    if (opts.newlineBeforeLineComment) out = applyNewlineBeforeLineComment(out, dialect);
    if (opts.commaStyle === 'leading') {
      out = applyLeadingCommas(out, dialect);
    } else if (opts.commasPerLine > 1 && opts.indentStyle === 'standard') {
      out = applyCommasPerLine(out, dialect, opts.commasPerLine);
    }
    if (opts.alignEquals) out = applyAlignEquals(out, dialect, opts);
    if (opts.alignAliases) out = applyAlignAliases(out, dialect, opts);
    if (opts.alignCommas && opts.commaStyle === 'trailing') out = applyAlignCommas(out, dialect, opts);
    if (opts.alignComments && !opts.newlineBeforeLineComment) out = applyAlignComments(out, dialect, opts);
    if (opts.indentLogicalOperators && opts.indentStyle === 'standard') {
      out = applyIndentLogicalOperators(out, dialect, opts.indentUnit);
    }
    if (opts.convertLineComments) out = applyConvertLineComments(out, dialect);
    const after = tokenSignature(out, dialect);
    if (after.code !== before.code) return sql;
    if (opts.convertLineComments) {
      if (after.normalizedComments !== before.normalizedComments) return sql;
    } else if (after.comments !== before.comments) {
      return sql;
    }
    return out;
  } catch {
    return sql;
  }
}
