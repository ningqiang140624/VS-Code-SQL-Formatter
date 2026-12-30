import { scan, type Token } from './scanner';
import type { SqlLanguage } from './dialects';

export type ConditionBracketStyle = 'auto' | 'expand' | 'stacked';

export interface StructureOptions {
  conditionBracketStyle: ConditionBracketStyle;
  caseCompactWidth: number;
  caseWhenNewlineAfter: boolean;
  caseThenNewlineBefore: boolean;
  caseThenNewlineAfter: boolean;
  caseElseNewlineAfter: boolean;
  caseKeywordNewline: boolean;
  insertItemsPerLine: number;
  singleLineInsert: boolean;
  expandCreateTable: boolean;
  overBracketNewlineBefore: boolean;
}

interface Edit {
  start: number;
  end: number;
  text: string;
}

interface CaseBlock {
  caseIdx: number;
  endIdx: number;
}

interface CaseMarker {
  idx: number;
  kind: 'WHEN' | 'THEN' | 'ELSE';
}

const COMPARISON_OPERATORS = new Set(['=', '==', '<>', '!=', '>=', '<=', '>', '<']);
const COMPARISON_WORDS = new Set(['LIKE', 'ILIKE', 'BETWEEN', 'IS', 'IN']);
const BOOLEAN_BRACKET_PREDECESSORS = new Set(['AND', 'OR', 'NOT', 'WHERE', 'HAVING', 'ON', 'WHEN', 'IF']);
const INSERT_MODIFIERS = new Set(['LOW_PRIORITY', 'DELAYED', 'HIGH_PRIORITY', 'IGNORE', 'OVERWRITE']);
const INSERT_FOLLOW_WORDS = new Set(['VALUES', 'VALUE', 'SELECT', 'WITH']);
const PAREN_SPACE_WORDS = new Set([
  'ALL',
  'AND',
  'ANY',
  'AS',
  'BETWEEN',
  'BY',
  'CASE',
  'DISTINCT',
  'ELSE',
  'END',
  'EXISTS',
  'FROM',
  'HAVING',
  'IN',
  'INDEX',
  'INTO',
  'IS',
  'KEY',
  'LIKE',
  'ILIKE',
  'NOT',
  'ON',
  'OR',
  'OVER',
  'RETURNING',
  'SELECT',
  'SET',
  'SOME',
  'THEN',
  'UNION',
  'USING',
  'VALUES',
  'WHEN',
  'WHERE',
  'WITH',
]);

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function isWord(t: Token | undefined, word: string): boolean {
  return !!t && t.type === 'word' && t.value.toUpperCase() === word;
}

function upperOf(t: Token | undefined): string {
  return t && t.type === 'word' ? t.value.toUpperCase() : '';
}

function lineStartOf(text: string, offset: number): number {
  return text.lastIndexOf('\n', offset - 1) + 1;
}

function lineEndOf(text: string, offset: number): number {
  const nl = text.indexOf('\n', offset);
  return nl === -1 ? text.length : nl;
}

function indentTextAt(text: string, lineStart: number): string {
  const le = lineEndOf(text, lineStart);
  return /^[ \t]*/.exec(text.slice(lineStart, le))![0];
}

function isFirstOnLine(text: string, tok: Token): boolean {
  const ls = lineStartOf(text, tok.start);
  return /^[ \t]*$/.test(text.slice(ls, tok.start));
}

function tokenSpansLines(tok: Token): boolean {
  return tok.value.includes('\n');
}

function applyEdits(text: string, edits: Edit[]): string {
  if (edits.length === 0) return text;
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  let limit = Number.POSITIVE_INFINITY;
  for (const e of sorted) {
    if (e.start < 0 || e.start > e.end || e.end > limit) continue;
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    limit = e.start;
  }
  return out;
}

function detectIndentUnit(text: string): string {
  const indents = new Set<number>();
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    const m = /^[ \t]*/.exec(line)![0];
    if (m.includes('\t')) return '\t';
    indents.add(m.length);
  }
  const sorted = [...indents].sort((a, b) => a - b);
  if (sorted.length < 2) return '  ';
  let unit = Number.POSITIVE_INFINITY;
  for (let i = 1; i < sorted.length; i++) {
    const d = sorted[i] - sorted[i - 1];
    if (d > 0 && d < unit) unit = d;
  }
  if (!Number.isFinite(unit)) return '  ';
  unit = Math.max(1, Math.min(8, unit));
  return ' '.repeat(unit);
}

/** Line starts that intersect a comment or a token spanning multiple lines. */
function computeUnsafeLines(text: string, tokens: Token[]): Set<number> {
  const set = new Set<number>();
  for (const tk of tokens) {
    if (tk.type !== 'comment' && !tokenSpansLines(tk)) continue;
    let pos = tk.start;
    for (;;) {
      const ls = lineStartOf(text, pos);
      set.add(ls);
      const nl = text.indexOf('\n', pos);
      if (nl === -1 || nl >= tk.end) break;
      pos = nl + 1;
    }
  }
  return set;
}

function linesRangeSafe(text: string, unsafe: Set<number>, fromLineStart: number, toLineStart: number): boolean {
  if (fromLineStart > toLineStart) return true;
  let ls = fromLineStart;
  for (;;) {
    if (unsafe.has(ls)) return false;
    if (ls >= toLineStart) return true;
    const nl = text.indexOf('\n', ls);
    if (nl === -1) return true;
    ls = nl + 1;
  }
}

function hasCommentOrMultiline(tokens: Token[], fromIdx: number, toIdx: number): boolean {
  for (let k = fromIdx; k <= toIdx; k++) {
    const tk = tokens[k];
    if (!tk) continue;
    if (tk.type === 'comment' || tokenSpansLines(tk)) return true;
  }
  return false;
}

/**
 * True when the range contains a line comment (which would swallow the closing paren when
 * joined) or any token spanning several lines. Single-line block comments are allowed.
 */
function hasLineCommentOrMultiline(tokens: Token[], fromIdx: number, toIdx: number): boolean {
  for (let k = fromIdx; k <= toIdx; k++) {
    const tk = tokens[k];
    if (!tk) continue;
    if (tk.type === 'comment') {
      if (!tk.value.startsWith('/*') || tokenSpansLines(tk)) return true;
      continue;
    }
    if (tokenSpansLines(tk)) return true;
  }
  return false;
}

function matchParens(tokens: Token[]): Map<number, number> {
  const map = new Map<number, number>();
  const stack: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.type !== 'punct') continue;
    if (tk.value === '(') stack.push(i);
    else if (tk.value === ')') {
      const open = stack.pop();
      if (open !== undefined) map.set(open, i);
    }
  }
  return map;
}

function findMatchingParen(tokens: Token[], openIdx: number): number {
  let depth = 0;
  for (let k = openIdx; k < tokens.length; k++) {
    const tk = tokens[k];
    if (tk.type !== 'punct') continue;
    if (tk.value === '(') depth++;
    else if (tk.value === ')') {
      depth--;
      if (depth === 0) return k;
    }
  }
  return -1;
}

function needsSpace(prev: Token, cur: Token): boolean {
  if (cur.type === 'punct') {
    if (cur.value === ',' || cur.value === ')' || cur.value === ']' || cur.value === ';' || cur.value === '.') {
      return false;
    }
    if (cur.value === '(') {
      if (prev.type === 'punct' && (prev.value === '(' || prev.value === '.')) return false;
      if (prev.type === 'word' || prev.type === 'quotedIdent') {
        if (prev.type === 'word' && PAREN_SPACE_WORDS.has(prev.value.toUpperCase())) return true;
        return false;
      }
      return true;
    }
    return true;
  }
  if (prev.type === 'punct') {
    if (prev.value === '(' || prev.value === '[' || prev.value === '.') return false;
    if (prev.value === ',') return true;
  }
  return true;
}

/** Canonical single-space join of tokens in [fromIdx, toIdx] (inclusive). */
function joinTokens(tokens: Token[], fromIdx: number, toIdx: number): string {
  if (toIdx < fromIdx) return '';
  let out = tokens[fromIdx].value;
  for (let k = fromIdx + 1; k <= toIdx; k++) {
    const prev = tokens[k - 1];
    const cur = tokens[k];
    if (needsSpace(prev, cur)) out += ' ';
    out += cur.value;
  }
  return out;
}

/** Split tokens [fromIdx, toIdx] on top-level commas. Returns null on malformed nesting. */
function splitTopLevel(
  tokens: Token[],
  fromIdx: number,
  toIdx: number,
  allowBlockComments = false,
): Array<[number, number]> | null {
  if (fromIdx > toIdx) return [];
  const parts: Array<[number, number]> = [];
  let depth = 0;
  let start = fromIdx;
  for (let k = fromIdx; k <= toIdx; k++) {
    const tk = tokens[k];
    if (tk.type === 'punct') {
      if (tk.value === '(') depth++;
      else if (tk.value === ')') {
        depth--;
        if (depth < 0) return null;
      } else if (tk.value === ',' && depth === 0) {
        if (k === start) return null;
        parts.push([start, k - 1]);
        start = k + 1;
      }
    }
    if (tk.type === 'comment') {
      if (!allowBlockComments || !tk.value.startsWith('/*') || tokenSpansLines(tk)) return null;
    }
    if (tokenSpansLines(tk)) return null;
  }
  if (depth !== 0) return null;
  if (start > toIdx) return null;
  parts.push([start, toIdx]);
  return parts;
}

// ---------------------------------------------------------------------------
// CASE block matching
// ---------------------------------------------------------------------------

function findCaseBlocks(tokens: Token[]): CaseBlock[] {
  const stack: number[] = [];
  const blocks: CaseBlock[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.type !== 'word') continue;
    const up = tk.value.toUpperCase();
    if (up === 'CASE') stack.push(i);
    else if (up === 'END' && stack.length > 0) {
      const caseIdx = stack.pop()!;
      blocks.push({ caseIdx, endIdx: i });
    }
  }
  return blocks;
}

function caseTopLevelMarkers(tokens: Token[], block: CaseBlock): CaseMarker[] {
  const markers: CaseMarker[] = [];
  let nested = 0;
  for (let k = block.caseIdx + 1; k < block.endIdx; k++) {
    const tk = tokens[k];
    if (tk.type !== 'word') continue;
    const up = tk.value.toUpperCase();
    if (up === 'CASE') {
      nested++;
      continue;
    }
    if (up === 'END') {
      if (nested > 0) nested--;
      continue;
    }
    if (nested > 0) continue;
    if (up === 'WHEN' || up === 'THEN' || up === 'ELSE') markers.push({ idx: k, kind: up });
  }
  return markers;
}

function blockClean(text: string, tokens: Token[], block: CaseBlock, unsafe: Set<number>): boolean {
  const caseTok = tokens[block.caseIdx];
  const endTok = tokens[block.endIdx];
  if (!caseTok || !endTok) return false;
  let depth = 0;
  for (let k = block.caseIdx; k <= block.endIdx; k++) {
    const tk = tokens[k];
    if (tk.type === 'comment' || tokenSpansLines(tk)) return false;
    if (tk.type === 'punct') {
      if (tk.value === '(') depth++;
      else if (tk.value === ')') depth--;
      else if (tk.value === ';' && depth === 0) return false;
    }
  }
  const caseLs = lineStartOf(text, caseTok.start);
  const endLs = lineStartOf(text, endTok.start);
  return linesRangeSafe(text, unsafe, caseLs, endLs);
}

// ---------------------------------------------------------------------------
// Pass: INSERT INTO ... (columns) VALUES (...), (...)
// ---------------------------------------------------------------------------

function insertPass(text: string, dialect: SqlLanguage, perLine: number): string {
  const unit = detectIndentUnit(text);
  const { tokens } = scan(text, dialect);
  const edits: Edit[] = [];
  let i = 0;
  while (i < tokens.length) {
    if (!isWord(tokens[i], 'INSERT')) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < tokens.length && tokens[j].type === 'word' && INSERT_MODIFIERS.has(tokens[j].value.toUpperCase())) j++;
    if (!isWord(tokens[j], 'INTO')) {
      i++;
      continue;
    }
    const intoIdx = j;

    // statement limit: first top-level semicolon
    let depth = 0;
    let limitIdx = tokens.length - 1;
    for (let k = i; k < tokens.length; k++) {
      const tk = tokens[k];
      if (tk.type !== 'punct') continue;
      if (tk.value === '(') depth++;
      else if (tk.value === ')') depth = Math.max(0, depth - 1);
      else if (tk.value === ';' && depth === 0) {
        limitIdx = k;
        break;
      }
    }
    const skipStatement = () => {
      i = limitIdx + 1;
    };

    if (hasCommentOrMultiline(tokens, i, limitIdx)) {
      skipStatement();
      continue;
    }

    // table reference
    let k = intoIdx + 1;
    const firstTable = tokens[k];
    if (!firstTable || (firstTable.type !== 'word' && firstTable.type !== 'quotedIdent')) {
      skipStatement();
      continue;
    }
    k++;
    while (
      k + 1 <= limitIdx &&
      tokens[k].type === 'punct' &&
      tokens[k].value === '.' &&
      (tokens[k + 1].type === 'word' || tokens[k + 1].type === 'quotedIdent')
    ) {
      k += 2;
    }
    const tableEnd = k - 1;

    let colOpen = -1;
    let colClose = -1;
    let nextIdx = tableEnd + 1;
    if (
      nextIdx < limitIdx &&
      tokens[nextIdx].type === 'punct' &&
      tokens[nextIdx].value === '('
    ) {
      const close = findMatchingParen(tokens, nextIdx);
      if (close < 0 || close > limitIdx) {
        skipStatement();
        continue;
      }
      if (!INSERT_FOLLOW_WORDS.has(upperOf(tokens[close + 1]))) {
        skipStatement();
        continue;
      }
      colOpen = nextIdx;
      colClose = close;
      nextIdx = close + 1;
    }
    if (nextIdx > limitIdx) {
      skipStatement();
      continue;
    }
    const followWord = upperOf(tokens[nextIdx]);
    if (!INSERT_FOLLOW_WORDS.has(followWord)) {
      skipStatement();
      continue;
    }

    const stmtTok = tokens[i];
    const insertLineStart = lineStartOf(text, stmtTok.start);
    const prefix = text.slice(insertLineStart, stmtTok.start);
    const atLineStart = /^[ \t]*$/.test(prefix);
    const regionStart = atLineStart ? insertLineStart : stmtTok.start;
    const indent = atLineStart ? prefix : '';

    const valuesMode = followWord === 'VALUES' || followWord === 'VALUE';
    if (!valuesMode && colOpen === -1) {
      skipStatement();
      continue;
    }

    let tuples: Array<{ open: number; close: number }> = [];
    if (valuesMode) {
      let cur = nextIdx + 1;
      let ok = true;
      for (;;) {
        if (cur > limitIdx) {
          ok = false;
          break;
        }
        const tk = tokens[cur];
        if (!(tk.type === 'punct' && tk.value === '(')) {
          ok = false;
          break;
        }
        const close = findMatchingParen(tokens, cur);
        if (close < 0 || close > limitIdx) {
          ok = false;
          break;
        }
        tuples.push({ open: cur, close });
        const after = close + 1;
        if (after <= limitIdx && tokens[after].type === 'punct' && tokens[after].value === ',') {
          cur = after + 1;
          continue;
        }
        break;
      }
      if (!ok || tuples.length === 0) {
        skipStatement();
        continue;
      }
    }

    const outLines: string[] = [];
    if (colOpen >= 0) {
      const header = joinTokens(tokens, i, colOpen - 1) + ' (';
      const colParts = splitTopLevel(tokens, colOpen + 1, colClose - 1);
      if (!colParts || colParts.length === 0) {
        skipStatement();
        continue;
      }
      outLines.push(indent + header);
      const colTexts = colParts.map(([a, b]) => joinTokens(tokens, a, b));
      for (let s = 0; s < colTexts.length; s += perLine) {
        const chunk = colTexts.slice(s, s + perLine).join(', ');
        const isLast = s + perLine >= colTexts.length;
        outLines.push(indent + unit + chunk + (isLast ? '' : ','));
      }
      outLines.push(indent + ')');
    } else {
      outLines.push(indent + joinTokens(tokens, i, tableEnd));
    }

    let regionEnd: number;
    if (valuesMode) {
      const valuesTok = tokens[nextIdx];
      outLines.push(indent + valuesTok.value + ' (');
      let lastClose = -1;
      for (let tIdx = 0; tIdx < tuples.length; tIdx++) {
        const tuple = tuples[tIdx];
        if (tIdx > 0) {
          outLines[outLines.length - 1] += ',';
          outLines.push(indent + '(');
        }
        const parts = splitTopLevel(tokens, tuple.open + 1, tuple.close - 1);
        if (!parts || parts.length === 0) {
          lastClose = -2;
          break;
        }
        const itemTexts = parts.map(([a, b]) => joinTokens(tokens, a, b));
        for (let s = 0; s < itemTexts.length; s += perLine) {
          const chunk = itemTexts.slice(s, s + perLine).join(', ');
          const isLast = s + perLine >= itemTexts.length;
          outLines.push(indent + unit + chunk + (isLast ? '' : ','));
        }
        outLines.push(indent + ')');
        lastClose = tuple.close;
      }
      if (lastClose === -2) {
        skipStatement();
        continue;
      }
      regionEnd = tokens[lastClose].end;
    } else {
      regionEnd = tokens[colClose].end;
    }

    edits.push({ start: regionStart, end: regionEnd, text: outLines.join('\n') });
    i = limitIdx + 1;
  }
  return applyEdits(text, edits);
}

// ---------------------------------------------------------------------------
// Pass: single-line INSERT (collapse a single-row INSERT onto one line)
// ---------------------------------------------------------------------------

function inlineTokenSpan(text: string, tokens: Token[], fromIdx: number, toIdx: number): string {
  let out = '';
  for (let k = fromIdx; k <= toIdx; k++) {
    if (k > fromIdx) {
      const prev = tokens[k - 1];
      const cur = tokens[k];
      const gap = text.slice(prev.end, cur.start);
      if (gap.length > 0) {
        const hasNewline = /[\r\n]/.test(gap);
        if (!hasNewline) {
          out += ' ';
        } else {
          const tightBefore =
            cur.type === 'punct' && [',', ';', ')', ']', '.'].includes(cur.value);
          const tightAfter = prev.type === 'punct' && ['(', '[', '.'].includes(prev.value);
          if (!tightBefore && !tightAfter) out += ' ';
        }
      }
    }
    out += tokens[k].value;
  }
  return out;
}

function singleLineInsertPass(text: string, dialect: SqlLanguage): string {
  const { tokens } = scan(text, dialect);
  const edits: Edit[] = [];
  let depth = 0;
  let i = 0;
  while (i < tokens.length) {
    const tk = tokens[i];
    if (tk.type === 'punct') {
      if (tk.value === '(') depth++;
      else if (tk.value === ')') depth = Math.max(0, depth - 1);
      i++;
      continue;
    }
    if (depth !== 0 || !isWord(tk, 'INSERT')) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < tokens.length && tokens[j].type === 'word' && INSERT_MODIFIERS.has(tokens[j].value.toUpperCase())) {
      j++;
    }
    if (!isWord(tokens[j], 'INTO')) {
      i++;
      continue;
    }

    // Statement limit: first top-level semicolon (or last token).
    let d = 0;
    let limitIdx = tokens.length - 1;
    for (let k = i; k < tokens.length; k++) {
      const t = tokens[k];
      if (t.type !== 'punct') continue;
      if (t.value === '(') d++;
      else if (t.value === ')') d = Math.max(0, d - 1);
      else if (t.value === ';' && d === 0) {
        limitIdx = k;
        break;
      }
    }

    if (hasCommentOrMultiline(tokens, i, limitIdx)) {
      i = limitIdx + 1;
      continue;
    }

    // Find top-level VALUES (skip INSERT ... SELECT / SET and table/column list).
    let d2 = 0;
    let valuesIdx = -1;
    for (let k = j + 1; k <= limitIdx; k++) {
      const t = tokens[k];
      if (t.type === 'punct') {
        if (t.value === '(') d2++;
        else if (t.value === ')') d2 = Math.max(0, d2 - 1);
        continue;
      }
      if (d2 !== 0 || t.type !== 'word') continue;
      const up = t.value.toUpperCase();
      if (up === 'VALUES' || up === 'VALUE') {
        valuesIdx = k;
        break;
      }
      if (up === 'SELECT' || up === 'SET' || up === 'WITH') break;
    }
    if (valuesIdx < 0) {
      i = limitIdx + 1;
      continue;
    }

    // Require exactly one VALUES tuple, optionally followed by a semicolon.
    const tupleOpen = valuesIdx + 1;
    if (
      tupleOpen > limitIdx ||
      !(tokens[tupleOpen].type === 'punct' && tokens[tupleOpen].value === '(')
    ) {
      i = limitIdx + 1;
      continue;
    }
    const close = findMatchingParen(tokens, tupleOpen);
    if (close < 0 || close > limitIdx) {
      i = limitIdx + 1;
      continue;
    }
    const after = close + 1;
    const endsWithSemicolon = after <= limitIdx && tokens[after].type === 'punct' && tokens[after].value === ';';
    if (after !== limitIdx + 1 && !(endsWithSemicolon && after === limitIdx)) {
      i = limitIdx + 1;
      continue;
    }

    const endIdx = endsWithSemicolon ? after : close;
    const start = tokens[i].start;
    const end = tokens[endIdx].end;
    const inline = inlineTokenSpan(text, tokens, i, endIdx);
    if (text.slice(start, end) !== inline) edits.push({ start, end, text: inline });
    i = limitIdx + 1;
  }
  return applyEdits(text, edits);
}

// ---------------------------------------------------------------------------
// Pass: condition bracket layout (expand / stacked)
// ---------------------------------------------------------------------------

function conditionPass(text: string, dialect: SqlLanguage, style: ConditionBracketStyle): string {
  const unit = detectIndentUnit(text);
  const { tokens } = scan(text, dialect);
  const pairs = matchParens(tokens);
  const unsafe = computeUnsafeLines(text, tokens);

  const candidates: Array<{ openIdx: number; closeIdx: number; prevIdx: number }> = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const t = tokens[idx];
    if (!(t.type === 'punct' && t.value === '(')) continue;
    const closeIdx = pairs.get(idx);
    if (closeIdx === undefined || closeIdx <= idx + 1) continue;

    // Only single-line groups are expanded.
    if (text.slice(t.start, tokens[closeIdx].end).includes('\n')) continue;

    const prevIdx = idx - 1;
    if (prevIdx < 0) continue;
    const prev = tokens[prevIdx];
    if (prev.type === 'comment') continue;
    const prevIsKeyword = prev.type === 'word' && BOOLEAN_BRACKET_PREDECESSORS.has(prev.value.toUpperCase());
    const prevIsParen = prev.type === 'punct' && prev.value === '(';
    if (!prevIsKeyword && !prevIsParen) continue;

    const firstInner = tokens[idx + 1];
    if (firstInner.type === 'word' && (firstInner.value.toUpperCase() === 'SELECT' || firstInner.value.toUpperCase() === 'WITH')) {
      continue;
    }
    if (hasCommentOrMultiline(tokens, idx, closeIdx)) continue;

    let depth = 0;
    let hasLogicOrComparison = false;
    let hasComma = false;
    for (let k = idx + 1; k < closeIdx; k++) {
      const tk = tokens[k];
      if (tk.type === 'punct') {
        if (tk.value === '(') {
          depth++;
          continue;
        }
        if (tk.value === ')') {
          depth--;
          continue;
        }
        if (depth === 0 && tk.value === ',') hasComma = true;
      }
      if (depth !== 0) continue;
      if (tk.type === 'word') {
        const up = tk.value.toUpperCase();
        if (up === 'AND' || up === 'OR' || COMPARISON_WORDS.has(up)) hasLogicOrComparison = true;
      } else if (tk.type === 'operator' && COMPARISON_OPERATORS.has(tk.value)) {
        hasLogicOrComparison = true;
      }
    }
    if (hasComma || !hasLogicOrComparison) continue;

    const lineStart = lineStartOf(text, t.start);
    if (unsafe.has(lineStart)) continue;

    candidates.push({ openIdx: idx, closeIdx, prevIdx });
  }

  const edits: Edit[] = [];
  let lastHandledClose = -1;
  for (const cand of candidates) {
    if (cand.openIdx < lastHandledClose) continue;
    lastHandledClose = cand.closeIdx;

    const openTok = tokens[cand.openIdx];
    const closeTok = tokens[cand.closeIdx];
    const firstInner = tokens[cand.openIdx + 1];
    const lastInner = tokens[cand.closeIdx - 1];
    const prev = tokens[cand.prevIdx];
    const lineStart = lineStartOf(text, openTok.start);
    const lineIndent = indentTextAt(text, lineStart);

    let stacked = false;
    if (style === 'stacked' && prev.type === 'word') {
      const up = prev.value.toUpperCase();
      if ((up === 'AND' || up === 'OR') && !text.slice(prev.end, openTok.start).includes('\n')) {
        stacked = true;
      }
    }

    if (stacked) {
      edits.push({ start: prev.end, end: openTok.start, text: '\n' + lineIndent + unit });
      edits.push({ start: openTok.end, end: firstInner.start, text: '\n' + lineIndent + unit + unit });
      edits.push({ start: lastInner.end, end: closeTok.start, text: '\n' + lineIndent + unit });
    } else {
      edits.push({ start: openTok.end, end: firstInner.start, text: '\n' + lineIndent + unit });
      edits.push({ start: lastInner.end, end: closeTok.start, text: '\n' + lineIndent });
    }
  }
  return applyEdits(text, edits);
}

// ---------------------------------------------------------------------------
// Pass: CASE compaction
// ---------------------------------------------------------------------------

function compactSuffix(
  text: string,
  tokens: Token[],
  endIdx: number,
  unsafe: Set<number>,
): { endOffset: number; extra: string } {
  const endTok = tokens[endIdx];
  const base = { endOffset: endTok.end, extra: '' };
  const k = endIdx + 1;
  if (k >= tokens.length) return base;
  const endLine = lineStartOf(text, endTok.start);
  const nextLine = lineStartOf(text, tokens[k].start);
  if (nextLine === endLine) return base;
  if (nextLine !== lineEndOf(text, endLine) + 1 || unsafe.has(nextLine)) return base;

  const collectLine = (lineStart: number, fromIdx: number): number[] | null => {
    const lineEnd = lineEndOf(text, lineStart);
    const idxs: number[] = [];
    for (let j = fromIdx; j < tokens.length; j++) {
      const tk = tokens[j];
      if (tk.start < lineStart) continue;
      if (tk.start >= lineEnd) break;
      if (lineStartOf(text, tk.start) !== lineStart) continue;
      if (tk.type === 'comment' || tokenSpansLines(tk)) return null;
      idxs.push(j);
    }
    return idxs;
  };

  const firstLineToks = collectLine(nextLine, k);
  if (!firstLineToks || firstLineToks.length === 0) return base;
  const merged: number[] = [];
  const t0 = tokens[firstLineToks[0]];
  if (
    firstLineToks.length >= 2 &&
    isWord(t0, 'AS') &&
    (tokens[firstLineToks[1]].type === 'word' || tokens[firstLineToks[1]].type === 'quotedIdent')
  ) {
    if (firstLineToks.length === 2) merged.push(firstLineToks[0], firstLineToks[1]);
    else if (
      firstLineToks.length === 3 &&
      tokens[firstLineToks[2]].type === 'punct' &&
      tokens[firstLineToks[2]].value === ','
    ) {
      merged.push(firstLineToks[0], firstLineToks[1], firstLineToks[2]);
    } else {
      return base;
    }
  } else if (firstLineToks.length === 1 && t0.type === 'punct' && t0.value === ',') {
    merged.push(firstLineToks[0]);
  } else {
    return base;
  }

  let lastMergedIdx = merged[merged.length - 1];
  let lastLineStart = nextLine;
  for (let round = 0; round < 2; round++) {
    const lastMerged = tokens[lastMergedIdx];
    if (lastMerged.type === 'punct' && lastMerged.value === ',') break;
    const after = lastMergedIdx + 1;
    if (after >= tokens.length) break;
    const ls = lineStartOf(text, tokens[after].start);
    if (ls === lastLineStart || ls !== lineEndOf(text, lastLineStart) + 1) break;
    if (unsafe.has(ls)) break;
    const toks = collectLine(ls, after);
    if (!toks || toks.length !== 1) break;
    const tk = tokens[toks[0]];
    if (!(tk.type === 'punct' && tk.value === ',')) break;
    merged.push(toks[0]);
    lastMergedIdx = toks[0];
    lastLineStart = ls;
  }

  let extra = '';
  let prevIdx = endIdx;
  for (const mi of merged) {
    if (needsSpace(tokens[prevIdx], tokens[mi])) extra += ' ';
    extra += tokens[mi].value;
    prevIdx = mi;
  }
  return { endOffset: tokens[lastMergedIdx].end, extra };
}

function caseCompactPass(text: string, dialect: SqlLanguage, width: number): string {
  let out = text;
  for (let iter = 0; iter < 500; iter++) {
    const { tokens } = scan(out, dialect);
    const unsafe = computeUnsafeLines(out, tokens);
    const blocks = findCaseBlocks(tokens);
    let best: { block: CaseBlock; flat: string; span: number } | null = null;
    for (const block of blocks) {
      const caseTok = tokens[block.caseIdx];
      const endTok = tokens[block.endIdx];
      if (!out.slice(caseTok.start, endTok.end).includes('\n')) continue;
      if (!blockClean(out, tokens, block, unsafe)) continue;
      const flat = joinTokens(tokens, block.caseIdx, block.endIdx);
      if (flat.length > width) continue;
      const span = endTok.start - caseTok.start;
      if (!best || span > best.span) best = { block, flat, span };
    }
    if (!best) break;

    const caseTok = tokens[best.block.caseIdx];
    const suffix = compactSuffix(out, tokens, best.block.endIdx, unsafe);
    const replacement = best.flat + suffix.extra;
    const next = out.slice(0, caseTok.start) + replacement + out.slice(suffix.endOffset);
    if (next === out) break;
    out = next;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pass: CASE layout toggles
// ---------------------------------------------------------------------------

function caseLayoutPass(text: string, dialect: SqlLanguage, opts: StructureOptions): string {
  const unit = detectIndentUnit(text);
  const { tokens } = scan(text, dialect);
  const unsafe = computeUnsafeLines(text, tokens);
  const blocks = findCaseBlocks(tokens);
  const edits: Edit[] = [];

  for (const block of blocks) {
    const caseTok = tokens[block.caseIdx];
    const endTok = tokens[block.endIdx];
    if (lineStartOf(text, caseTok.start) === lineStartOf(text, endTok.start)) continue;
    if (!blockClean(text, tokens, block, unsafe)) continue;

    const markers = caseTopLevelMarkers(tokens, block);
    const whens: number[] = [];
    const thens: Array<{ idx: number; whenIdx: number }> = [];
    const elses: number[] = [];
    let lastWhen = -1;
    for (const m of markers) {
      if (m.kind === 'WHEN') {
        whens.push(m.idx);
        lastWhen = m.idx;
      } else if (m.kind === 'THEN') {
        thens.push({ idx: m.idx, whenIdx: lastWhen });
      } else {
        elses.push(m.idx);
      }
    }

    if (opts.caseWhenNewlineAfter) {
      for (const wi of whens) {
        const wt = tokens[wi];
        if (!isFirstOnLine(text, wt)) continue;
        const nx = tokens[wi + 1];
        if (!nx || lineStartOf(text, nx.start) !== lineStartOf(text, wt.start)) continue;
        if (nx.type === 'word' && ['THEN', 'ELSE', 'END', 'WHEN'].includes(nx.value.toUpperCase())) continue;
        const gap = text.slice(wt.end, nx.start);
        if (!/^[ \t]*$/.test(gap)) continue;
        const indent = indentTextAt(text, lineStartOf(text, wt.start));
        edits.push({ start: wt.end, end: nx.start, text: '\n' + indent + unit });
      }
    }

    if (opts.caseThenNewlineBefore) {
      for (const item of thens) {
        const tt = tokens[item.idx];
        if (isFirstOnLine(text, tt)) continue;
        const prev = tokens[item.idx - 1];
        if (!prev || prev.type === 'comment') continue;
        const gap = text.slice(prev.end, tt.start);
        if (gap.includes('\n') || !/^[ \t]*$/.test(gap)) continue;
        let indent: string;
        if (item.whenIdx >= 0) {
          indent = indentTextAt(text, lineStartOf(text, tokens[item.whenIdx].start));
          if (!isFirstOnLine(text, tokens[item.whenIdx])) {
            indent = indentTextAt(text, lineStartOf(text, tt.start)) + unit;
          }
        } else {
          indent = indentTextAt(text, lineStartOf(text, caseTok.start)) + unit;
        }
        edits.push({ start: prev.end, end: tt.start, text: '\n' + indent });
      }
    }

    if (opts.caseThenNewlineAfter) {
      for (const item of thens) {
        const tt = tokens[item.idx];
        const nx = tokens[item.idx + 1];
        if (!nx) continue;
        if (lineStartOf(text, nx.start) !== lineStartOf(text, tt.start)) continue;
        if (nx.type === 'word' && nx.value.toUpperCase() === 'CASE') continue;
        const gap = text.slice(tt.end, nx.start);
        if (!/^[ \t]*$/.test(gap)) continue;
        const lineIndent = indentTextAt(text, lineStartOf(text, tt.start));
        edits.push({ start: tt.end, end: nx.start, text: '\n' + lineIndent + unit });
      }
    }

    if (opts.caseElseNewlineAfter) {
      for (const ei of elses) {
        const et = tokens[ei];
        const nx = tokens[ei + 1];
        if (!nx) continue;
        if (lineStartOf(text, nx.start) !== lineStartOf(text, et.start)) continue;
        if (nx.type === 'word' && nx.value.toUpperCase() === 'CASE') continue;
        const gap = text.slice(et.end, nx.start);
        if (!/^[ \t]*$/.test(gap)) continue;
        const lineIndent = indentTextAt(text, lineStartOf(text, et.start));
        edits.push({ start: et.end, end: nx.start, text: '\n' + lineIndent + unit });
      }
    }
  }

  return applyEdits(text, edits);
}

// ---------------------------------------------------------------------------
// Pass: CASE keyword newline
// ---------------------------------------------------------------------------

function buildStandardCase(tokens: Token[], block: CaseBlock, caseIndent: string, unit: string): string | null {
  const markers = caseTopLevelMarkers(tokens, block);
  if (markers.length === 0 || markers[0].kind === 'THEN') return null;
  const firstMarker = markers[0];
  const expr =
    firstMarker.idx > block.caseIdx + 1 ? joinTokens(tokens, block.caseIdx + 1, firstMarker.idx - 1) : '';
  const lines: string[] = [caseIndent + 'CASE' + (expr ? ' ' + expr : '')];
  const innerIndent = caseIndent + unit;
  let mIdx = 0;
  while (mIdx < markers.length) {
    const m = markers[mIdx];
    if (m.kind === 'WHEN') {
      if (mIdx + 1 >= markers.length || markers[mIdx + 1].kind !== 'THEN') return null;
      const thenM = markers[mIdx + 1];
      const cond = thenM.idx > m.idx + 1 ? joinTokens(tokens, m.idx + 1, thenM.idx - 1) : '';
      if (!cond) return null;
      const nextMarkerIdx = mIdx + 2 < markers.length ? markers[mIdx + 2].idx : block.endIdx;
      const res = nextMarkerIdx > thenM.idx + 1 ? joinTokens(tokens, thenM.idx + 1, nextMarkerIdx - 1) : '';
      if (!res) return null;
      lines.push(innerIndent + 'WHEN ' + cond + ' THEN ' + res);
      mIdx += 2;
    } else if (m.kind === 'ELSE') {
      const nextMarkerIdx = mIdx + 1 < markers.length ? markers[mIdx + 1].idx : block.endIdx;
      const res = nextMarkerIdx > m.idx + 1 ? joinTokens(tokens, m.idx + 1, nextMarkerIdx - 1) : '';
      if (!res) return null;
      lines.push(innerIndent + 'ELSE ' + res);
      mIdx += 1;
    } else {
      return null;
    }
  }
  lines.push(caseIndent + 'END');
  return lines.join('\n');
}

function caseKeywordPass(text: string, dialect: SqlLanguage, compactWidth: number): string {
  let out = text;
  for (let iter = 0; iter < 500; iter++) {
    const unit = detectIndentUnit(out);
    const { tokens } = scan(out, dialect);
    const unsafe = computeUnsafeLines(out, tokens);
    const blocks = findCaseBlocks(tokens);
    let applied = false;

    for (const block of blocks) {
      const caseTok = tokens[block.caseIdx];
      const endTok = tokens[block.endIdx];
      if (isFirstOnLine(out, caseTok)) continue;
      if (!blockClean(out, tokens, block, unsafe)) continue;
      if (compactWidth > 0) {
        const flat = joinTokens(tokens, block.caseIdx, block.endIdx);
        if (flat.length <= compactWidth) continue;
      }

      const caseLineStart = lineStartOf(out, caseTok.start);
      const endLineStart = lineStartOf(out, endTok.start);
      const lineIndent = indentTextAt(out, caseLineStart);
      const newIndent = lineIndent + unit;

      if (caseLineStart === endLineStart) {
        const built = buildStandardCase(tokens, block, newIndent, unit);
        if (!built) continue;
        const prefix = out.slice(caseLineStart, caseTok.start).replace(/[ \t]+$/, '');
        out = out.slice(0, caseLineStart) + prefix + '\n' + built + out.slice(endTok.end);
        applied = true;
        break;
      }

      const endIndent = indentTextAt(out, endLineStart);
      const edits: Edit[] = [];
      let gapStart = caseTok.start;
      while (gapStart > caseLineStart && (out[gapStart - 1] === ' ' || out[gapStart - 1] === '\t')) gapStart--;
      edits.push({ start: gapStart, end: caseTok.start, text: '\n' + newIndent });

      let invalid = false;
      if (unit === '\t') {
        if (endIndent !== lineIndent) invalid = true;
        else {
          let ls = out.indexOf('\n', caseLineStart) + 1;
          while (ls > 0 && ls <= endLineStart) {
            const le = lineEndOf(out, ls);
            if (out.slice(ls, le).trim() !== '') edits.push({ start: ls, end: ls, text: '\t' });
            if (le >= endLineStart || le >= out.length) break;
            ls = le + 1;
          }
        }
      } else {
        const delta = newIndent.length - endIndent.length;
        let ls = out.indexOf('\n', caseLineStart) + 1;
        while (ls > 0 && ls <= endLineStart) {
          const le = lineEndOf(out, ls);
          const line = out.slice(ls, le);
          if (line.trim() !== '') {
            const curIndent = /^[ \t]*/.exec(line)![0];
            if (curIndent.includes('\t')) {
              invalid = true;
              break;
            }
            const newLen = curIndent.length + delta;
            if (newLen < 0) {
              invalid = true;
              break;
            }
            edits.push({ start: ls, end: ls + curIndent.length, text: ' '.repeat(newLen) });
          }
          if (le >= endLineStart || le >= out.length) break;
          ls = le + 1;
        }
      }
      if (invalid) continue;
      out = applyEdits(out, edits);
      applied = true;
      break;
    }
    if (!applied) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pass: OVER ( ... )
// ---------------------------------------------------------------------------

function overPass(text: string, dialect: SqlLanguage): string {
  let out = text;
  for (let iter = 0; iter < 500; iter++) {
    const unit = detectIndentUnit(out);
    const { tokens } = scan(out, dialect);
    const pairs = matchParens(tokens);
    const unsafe = computeUnsafeLines(out, tokens);
    let applied = false;

    for (let i = 0; i < tokens.length; i++) {
      if (!isWord(tokens[i], 'OVER')) continue;
      const openIdx = i + 1;
      const openTok = tokens[openIdx];
      if (!openTok || !(openTok.type === 'punct' && openTok.value === '(')) continue;
      const prev = tokens[i - 1];
      if (prev && prev.type === 'word' && ['AS', 'WINDOW'].includes(prev.value.toUpperCase())) continue;
      const closeIdx = pairs.get(openIdx);
      if (closeIdx === undefined || closeIdx <= openIdx + 1) continue;
      if (isFirstOnLine(out, openTok)) continue;
      const overLineStart = lineStartOf(out, tokens[i].start);
      const openLineStart = lineStartOf(out, openTok.start);
      if (overLineStart !== openLineStart) continue;
      const closeLineStart = lineStartOf(out, tokens[closeIdx].start);
      if (!linesRangeSafe(out, unsafe, overLineStart, closeLineStart)) continue;
      if (hasCommentOrMultiline(tokens, openIdx, closeIdx)) continue;

      const overIndent = indentTextAt(out, overLineStart);
      const newParenIndent = overIndent + unit;
      const edits: Edit[] = [];
      edits.push({ start: tokens[i].end, end: openTok.start, text: '\n' + newParenIndent });
      if (closeLineStart !== openLineStart) {
        let ls = out.indexOf('\n', openLineStart) + 1;
        while (ls > 0 && ls <= closeLineStart) {
          const le = lineEndOf(out, ls);
          if (out.slice(ls, le).trim() !== '') edits.push({ start: ls, end: ls, text: unit });
          if (le >= closeLineStart || le >= out.length) break;
          ls = le + 1;
        }
      }
      out = applyEdits(out, edits);
      applied = true;
      break;
    }
    if (!applied) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pass: CREATE TABLE ( ... )
// ---------------------------------------------------------------------------

function isIdentToken(t: Token | undefined): boolean {
  return !!t && (t.type === 'word' || t.type === 'quotedIdent');
}

function createTablePass(text: string, dialect: SqlLanguage): string {
  const unit = detectIndentUnit(text);
  const { tokens } = scan(text, dialect);
  const pairs = matchParens(tokens);
  const edits: Edit[] = [];

  for (let i = 0; i < tokens.length; i++) {
    if (!isWord(tokens[i], 'CREATE')) continue;
    let k = i + 1;
    if (isWord(tokens[k], 'OR') && isWord(tokens[k + 1], 'REPLACE')) k += 2;
    if (isWord(tokens[k], 'TEMPORARY') || isWord(tokens[k], 'TEMP')) k++;
    if (!isWord(tokens[k], 'TABLE')) continue;
    k++;
    if (isWord(tokens[k], 'IF') && isWord(tokens[k + 1], 'NOT') && isWord(tokens[k + 2], 'EXISTS')) k += 3;
    if (!isIdentToken(tokens[k])) continue;
    k++;
    while (
      k + 1 < tokens.length &&
      tokens[k].type === 'punct' &&
      tokens[k].value === '.' &&
      isIdentToken(tokens[k + 1])
    ) {
      k += 2;
    }
    if (!(tokens[k] && tokens[k].type === 'punct' && tokens[k].value === '(')) continue;
    const openIdx = k;
    const closeIdx = pairs.get(openIdx);
    if (closeIdx === undefined) continue;
    if (tokens[closeIdx + 1] && isWord(tokens[closeIdx + 1], 'AS')) continue;

    const openLineStart = lineStartOf(text, tokens[openIdx].start);
    const closeLineStart = lineStartOf(text, tokens[closeIdx].start);
    if (openLineStart !== closeLineStart) continue;
    if (hasLineCommentOrMultiline(tokens, i, closeIdx)) continue;

    const createTok = tokens[i];
    const createLineStart = lineStartOf(text, createTok.start);
    const prefix = text.slice(createLineStart, createTok.start);
    if (!/^[ \t]*$/.test(prefix)) continue;
    if (createLineStart !== openLineStart) continue;

    const items = splitTopLevel(tokens, openIdx + 1, closeIdx - 1, true);
    if (!items || items.length === 0) continue;

    // Slice the original source so string literals, block comments and identifier spacing are
    // preserved verbatim (collapsing whitespace would corrupt e.g. DEFAULT 'a  b').
    const header = text.slice(tokens[i].start, tokens[openIdx].end).trim();
    const lines: string[] = [prefix + header];
    const itemTexts = items.map(([a, b]) => text.slice(tokens[a].start, tokens[b].end).trim());
    for (let idx = 0; idx < itemTexts.length; idx++) {
      lines.push(prefix + unit + itemTexts[idx] + (idx < itemTexts.length - 1 ? ',' : ''));
    }
    lines.push(prefix + ')');
    edits.push({ start: createLineStart, end: tokens[closeIdx].end, text: lines.join('\n') });
  }
  return applyEdits(text, edits);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function isDefaultOptions(opts: StructureOptions): boolean {
  return (
    opts.conditionBracketStyle === 'auto' &&
    !(opts.caseCompactWidth > 0) &&
    !opts.caseWhenNewlineAfter &&
    !opts.caseThenNewlineBefore &&
    !opts.caseThenNewlineAfter &&
    !opts.caseElseNewlineAfter &&
    !opts.caseKeywordNewline &&
    !(opts.insertItemsPerLine >= 1) &&
    !opts.singleLineInsert &&
    !opts.expandCreateTable &&
    !opts.overBracketNewlineBefore
  );
}

/** Returns text unchanged when all options are at their defaults (fast path). */
export function applyStructureLayout(text: string, dialect: SqlLanguage, opts: StructureOptions): string {
  if (!text) return text;
  try {
    if (isDefaultOptions(opts)) return text;

    const compactWidth = Math.max(0, Math.min(200, Math.floor(Number(opts.caseCompactWidth) || 0)));
    const insertPerLine = Math.max(0, Math.min(10, Math.floor(Number(opts.insertItemsPerLine) || 0)));
    const style: ConditionBracketStyle =
      opts.conditionBracketStyle === 'expand' || opts.conditionBracketStyle === 'stacked'
        ? opts.conditionBracketStyle
        : 'auto';

    let out = text;
    const run = (fn: (input: string) => string): void => {
      try {
        out = fn(out);
      } catch {
        // keep previous output; conservative fallback
      }
    };

    if (insertPerLine >= 1) run((s) => insertPass(s, dialect, insertPerLine));
    if (opts.singleLineInsert) run((s) => singleLineInsertPass(s, dialect));
    if (style !== 'auto') run((s) => conditionPass(s, dialect, style));
    if (compactWidth > 0) run((s) => caseCompactPass(s, dialect, compactWidth));
    if (
      opts.caseWhenNewlineAfter ||
      opts.caseThenNewlineBefore ||
      opts.caseThenNewlineAfter ||
      opts.caseElseNewlineAfter
    ) {
      run((s) => caseLayoutPass(s, dialect, opts));
    }
    if (opts.caseKeywordNewline) run((s) => caseKeywordPass(s, dialect, compactWidth));
    if (opts.overBracketNewlineBefore) run((s) => overPass(s, dialect));
    if (opts.expandCreateTable) run((s) => createTablePass(s, dialect));
    return out;
  } catch {
    return text;
  }
}
