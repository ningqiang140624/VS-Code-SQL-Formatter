import { scan, type Token } from './scanner';
import type { SqlLanguage } from './dialects';

export type BracketSpacing = 'none' | 'noAround' | 'oneInside' | 'oneOutside' | 'oneAround';
export type EmptyLines = 'all' | 'one' | 'none';

export interface SpacingOptions {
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
}

interface LineModel {
  raw: string;
  start: number;
  indent: string;
  /** False when the line intersects or continues a multi-line string / comment. */
  safe: boolean;
  tokens: Token[];
}

interface TextEdit {
  start: number;
  end: number;
  text: string;
}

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

function applyTextEdits(text: string, edits: TextEdit[]): string {
  if (edits.length === 0) return text;
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  let limit = Number.POSITIVE_INFINITY;
  for (const e of sorted) {
    if (e.end > limit || e.start < 0 || e.start > e.end) continue;
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    limit = e.start;
  }
  return out;
}

function isHorizontalWs(s: string): boolean {
  return /^[ \t]*$/.test(s);
}

function lineStartOf(text: string, offset: number): number {
  if (offset <= 0) return 0;
  return text.lastIndexOf('\n', offset - 1) + 1;
}

// ---------------------------------------------------------------------------
// bracketSpacing
// ---------------------------------------------------------------------------

/** Offsets of `(` / `)` tokens whose matching partner is not on the same line (or has none). */
function parenSkipOffsets(text: string, dialect: SqlLanguage): Set<number> {
  const { tokens } = scan(text, dialect);
  const stack: Token[] = [];
  const skip = new Set<number>();
  for (const t of tokens) {
    if (t.type !== 'punct') continue;
    if (t.value === '(') {
      stack.push(t);
    } else if (t.value === ')') {
      const open = stack.pop();
      if (!open) {
        skip.add(t.start);
        continue;
      }
      if (lineStartOf(text, open.start) !== lineStartOf(text, t.start)) {
        skip.add(open.start);
        skip.add(t.start);
      }
    }
  }
  for (const open of stack) skip.add(open.start);
  return skip;
}

function isOperandToken(t: Token): boolean {
  return t.type === 'word' || t.type === 'number' || t.type === 'quotedIdent' || t.type === 'param';
}

function applyNoAroundBrackets(text: string, dialect: SqlLanguage): string {
  const skip = parenSkipOffsets(text, dialect);
  const lines = analyzeLines(text, dialect);
  const edits: TextEdit[] = [];
  for (const line of lines) {
    if (!line.safe) continue;
    const toks = line.tokens;
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k];
      if (t.type !== 'punct' || skip.has(t.start)) continue;
      if (t.value === '(') {
        const prev = toks[k - 1];
        if (!prev) continue;
        const okPrev = isOperandToken(prev) || (prev.type === 'punct' && prev.value === ')');
        if (!okPrev) continue;
        const gap = text.slice(prev.end, t.start);
        if (gap !== '' && isHorizontalWs(gap)) edits.push({ start: prev.end, end: t.start, text: '' });
      } else if (t.value === ')') {
        const next = toks[k + 1];
        if (!next) continue;
        const okNext = isOperandToken(next) || (next.type === 'punct' && next.value === '(');
        if (!okNext) continue;
        const gap = text.slice(t.end, next.start);
        if (gap !== '' && isHorizontalWs(gap)) edits.push({ start: t.end, end: next.start, text: '' });
      }
    }
  }
  return applyTextEdits(text, edits);
}

function applyBracketSpacing(text: string, dialect: SqlLanguage, mode: BracketSpacing): string {
  if (mode === 'none') return text;
  if (mode === 'noAround') return applyNoAroundBrackets(text, dialect);
  const inside = mode === 'oneInside' || mode === 'oneAround';
  const outside = mode === 'oneOutside' || mode === 'oneAround';
  const skip = parenSkipOffsets(text, dialect);
  const lines = analyzeLines(text, dialect);
  const edits: TextEdit[] = [];
  for (const line of lines) {
    if (!line.safe) continue;
    const toks = line.tokens;
    if (inside) {
      const stack: number[] = [];
      for (let k = 0; k < toks.length; k++) {
        const t = toks[k];
        if (t.type !== 'punct') continue;
        if (t.value === '(') {
          if (!skip.has(t.start)) stack.push(k);
          continue;
        }
        if (t.value !== ')') continue;
        if (skip.has(t.start)) continue;
        const openIdx = stack.pop();
        if (openIdx === undefined || k - openIdx <= 1) continue;
        const open = toks[openIdx];
        const close = toks[k];
        const firstInner = toks[openIdx + 1];
        const lastInner = toks[k - 1];
        const g1Start = open.end;
        const g1End = firstInner.start;
        const g2Start = lastInner.end;
        const g2End = close.start;
        const g1 = text.slice(g1Start, g1End);
        const g2 = text.slice(g2Start, g2End);
        if (g1 !== ' ' && isHorizontalWs(g1)) edits.push({ start: g1Start, end: g1End, text: ' ' });
        if (g2 !== ' ' && isHorizontalWs(g2)) edits.push({ start: g2Start, end: g2End, text: ' ' });
      }
    }
    if (outside) {
      for (let k = 0; k < toks.length; k++) {
        const t = toks[k];
        if (t.type !== 'punct' || skip.has(t.start)) continue;
        if (t.value === '(') {
          const prev = toks[k - 1];
          if (!prev || prev.type === 'comment') continue;
          const gap = text.slice(prev.end, t.start);
          if (gap !== ' ' && isHorizontalWs(gap)) edits.push({ start: prev.end, end: t.start, text: ' ' });
        } else if (t.value === ')') {
          const next = toks[k + 1];
          if (!next || next.type === 'comment') continue;
          if (next.type === 'punct' && [',', ';', '.', ')', ']', '['].includes(next.value)) continue;
          const gap = text.slice(t.end, next.start);
          if (gap !== ' ' && isHorizontalWs(gap)) edits.push({ start: t.end, end: next.start, text: ' ' });
        }
      }
    }
  }
  return applyTextEdits(text, edits);
}

// ---------------------------------------------------------------------------
// emptyLines
// ---------------------------------------------------------------------------

function applyEmptyLines(text: string, mode: EmptyLines): string {
  if (mode === 'all') return text;
  const endsWithNewline = text.endsWith('\n');
  const parts = text.split('\n');
  const body = endsWithNewline ? parts.slice(0, -1) : parts;
  const out: string[] = [];
  if (mode === 'none') {
    for (const l of body) {
      if (!isHorizontalWs(l)) out.push(l);
    }
  } else {
    let prevBlank = false;
    for (const l of body) {
      const blank = isHorizontalWs(l);
      if (blank) {
        if (prevBlank) continue;
        out.push('');
        prevBlank = true;
      } else {
        out.push(l);
        prevBlank = false;
      }
    }
  }
  return out.join('\n') + (endsWithNewline ? '\n' : '');
}

// ---------------------------------------------------------------------------
// smallStatementWidth
// ---------------------------------------------------------------------------

const SMALL_STATEMENT_BLOCKED_WORDS = new Set([
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'BEGIN',
  'DECLARE',
  'IF',
  'WHILE',
  'LOOP',
  'GO',
]);

function cleanupJoinedSpacing(line: string, dialect: SqlLanguage): string {
  const { tokens } = scan(line, dialect);
  const edits: TextEdit[] = [];
  for (let k = 1; k < tokens.length; k++) {
    const t = tokens[k];
    if (!(t.type === 'punct' && (t.value === ';' || t.value === ','))) continue;
    const prev = tokens[k - 1];
    const gap = line.slice(prev.end, t.start);
    if (/^[ \t]+$/.test(gap)) edits.push({ start: prev.end, end: t.start, text: '' });
  }
  return applyTextEdits(line, edits);
}

function tryMergeBlock(block: LineModel[], dialect: SqlLanguage, width: number): string | null {
  if (block.length < 2) return null;
  let semiCount = 0;
  for (let idx = 0; idx < block.length; idx++) {
    const line = block[idx];
    if (!line.safe) return null;
    if (line.tokens.length === 0) return null;
    if (line.tokens.some((t) => t.type === 'comment')) return null;
    const trimmed = line.raw.trim();
    if (trimmed.startsWith('(') || trimmed.startsWith(')')) return null;
    if (idx > 0 && trimmed.startsWith(',')) return null;
    for (const t of line.tokens) {
      if (t.type === 'word' && SMALL_STATEMENT_BLOCKED_WORDS.has(t.value.toUpperCase())) return null;
      if (t.type === 'punct' && t.value === ';') semiCount++;
    }
  }
  if (semiCount > 1) return null;
  let depth = 0;
  for (const line of block) {
    for (const t of line.tokens) {
      if (t.type !== 'punct') continue;
      if (t.value === '(' || t.value === '[') depth++;
      else if (t.value === ')' || t.value === ']') {
        if (depth === 0) return null;
        depth--;
      } else if (t.value === ';' && depth !== 0) return null;
    }
  }
  if (depth !== 0) return null;
  if (semiCount === 1) {
    const lastLine = block[block.length - 1];
    const code = lastLine.tokens.filter((t) => t.type !== 'comment');
    const last = code[code.length - 1];
    if (!(last && last.type === 'punct' && last.value === ';')) return null;
  }
  const indent = block[0].indent;
  const parts = block.map((l) => l.raw.trim());
  let merged = indent + parts.join(' ');
  merged = cleanupJoinedSpacing(merged, dialect);
  if (merged.length >= width) return null;
  return merged;
}

function applySmallStatements(text: string, dialect: SqlLanguage, width: number): string {
  if (!(width > 0)) return text;
  const lines = analyzeLines(text, dialect);
  const isBlank = (l: LineModel): boolean => isHorizontalWs(l.raw);
  const endsStatement = (l: LineModel): boolean => {
    if (!l.safe || l.tokens.length === 0) return false;
    if (l.tokens.some((t) => t.type === 'comment')) return false;
    const last = l.tokens[l.tokens.length - 1];
    if (!(last.type === 'punct' && last.value === ';')) return false;
    let depth = 0;
    let topSemicolons = 0;
    for (const t of l.tokens) {
      if (t.type !== 'punct') continue;
      if (t.value === '(' || t.value === '[') depth++;
      else if ((t.value === ')' || t.value === ']') && depth > 0) depth--;
      else if (t.value === ';' && depth === 0) topSemicolons++;
    }
    return topSemicolons === 1;
  };

  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    if (isBlank(lines[i])) {
      out.push(lines[i].raw);
      i++;
      continue;
    }
    let runEnd = i;
    while (runEnd < lines.length && !isBlank(lines[runEnd])) runEnd++;
    let bStart = i;
    while (bStart < runEnd) {
      let bEnd = bStart;
      while (bEnd < runEnd) {
        const ends = endsStatement(lines[bEnd]);
        bEnd++;
        if (ends) break;
      }
      const block = lines.slice(bStart, bEnd);
      const merged = tryMergeBlock(block, dialect, width);
      if (merged !== null) {
        out.push(merged);
      } else {
        for (const l of block) out.push(l.raw);
      }
      bStart = bEnd;
    }
    i = runEnd;
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// doubleNewlineAfterSemicolon
// ---------------------------------------------------------------------------

function endsWithTopLevelSemicolon(line: LineModel): boolean {
  if (!line.safe || line.tokens.length === 0) return false;
  const last = line.tokens[line.tokens.length - 1];
  if (!(last.type === 'punct' && last.value === ';')) return false;
  let depth = 0;
  for (const t of line.tokens) {
    if (t.type !== 'punct') continue;
    if (t.value === '(' || t.value === '[') depth++;
    else if ((t.value === ')' || t.value === ']') && depth > 0) depth--;
  }
  return depth === 0;
}

function applyDoubleNewlineAfterSemicolon(text: string, dialect: SqlLanguage): string {
  const lines = analyzeLines(text, dialect);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    out.push(line.raw);
    if (!endsWithTopLevelSemicolon(line)) continue;
    if (i + 1 >= lines.length) continue;
    if (isHorizontalWs(lines[i + 1].raw)) continue;
    let hasContent = false;
    for (let k = i + 1; k < lines.length; k++) {
      if (!isHorizontalWs(lines[k].raw)) {
        hasContent = true;
        break;
      }
    }
    if (!hasContent) continue;
    out.push('');
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// blockCommentNewline
// ---------------------------------------------------------------------------

function isSplittableBlockComment(t: Token): boolean {
  if (t.type !== 'comment') return false;
  if (!t.value.startsWith('/*')) return false;
  if (t.value.startsWith('/*+') || t.value.startsWith('/*!')) return false;
  if (t.value.includes('\n') || t.value.includes('\r')) return false;
  return t.value.endsWith('*/');
}

function splitBlockCommentLine(rawLine: string, dialect: SqlLanguage): string[] | null {
  const { tokens, errors } = scan(rawLine, dialect);
  if (errors.length > 0 || tokens.length < 2) return null;
  const indent = /^[ \t]*/.exec(rawLine)?.[0] ?? '';
  const toks = tokens;
  const first = toks[0];
  const last = toks[toks.length - 1];
  const leading = isSplittableBlockComment(first) && toks[1].type !== 'comment';
  const prevOfLast = toks[toks.length - 2];
  const trailing =
    isSplittableBlockComment(last) &&
    prevOfLast.type !== 'comment' &&
    !(prevOfLast.type === 'punct' && (prevOfLast.value === ',' || prevOfLast.value === '('));
  if (leading && trailing) {
    if (toks.length < 3) return null;
    const middle = rawLine.slice(toks[1].start, prevOfLast.end).trim();
    if (!middle) return null;
    return [indent + first.value, indent + middle, indent + last.value];
  }
  if (leading) {
    const rest = rawLine.slice(first.end).replace(/^[ \t]+/, '');
    if (!rest) return null;
    return [indent + first.value, indent + rest];
  }
  if (trailing) {
    const code = rawLine.slice(0, last.start).replace(/[ \t]+$/, '');
    if (!code.trim()) return null;
    return [code, indent + last.value];
  }
  return null;
}

function applyBlockCommentNewline(text: string, dialect: SqlLanguage): string {
  const lines = analyzeLines(text, dialect);
  const out: string[] = [];
  for (const line of lines) {
    if (!line.safe) {
      out.push(line.raw);
      continue;
    }
    const split = splitBlockCommentLine(line.raw, dialect);
    if (split) out.push(...split);
    else out.push(line.raw);
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// concat newlines
// ---------------------------------------------------------------------------

function topLevelConcatIndices(line: LineModel): number[] {
  const res: number[] = [];
  const toks = line.tokens;
  let depth = 0;
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.type === 'punct') {
      if (t.value === '(' || t.value === '[') depth++;
      else if ((t.value === ')' || t.value === ']') && depth > 0) depth--;
      continue;
    }
    if (depth === 0 && t.type === 'operator' && t.value === '||') res.push(k);
  }
  return res;
}

function hasCommentOrEmpty(line: LineModel): boolean {
  return line.tokens.length === 0 || line.tokens.some((t) => t.type === 'comment');
}

function applyNewlineBeforeConcat(text: string, dialect: SqlLanguage, indentUnit: string): string {
  const lines = analyzeLines(text, dialect);
  const out: string[] = [];
  for (const line of lines) {
    if (!line.safe || hasCommentOrEmpty(line)) {
      out.push(line.raw);
      continue;
    }
    const toks = line.tokens;
    if (toks[0].type === 'operator' && toks[0].value === '||') {
      out.push(line.raw);
      continue;
    }
    const ops = topLevelConcatIndices(line).filter((k) => {
      if (k <= 0 || k + 1 >= toks.length) return false;
      const prev = toks[k - 1];
      const next = toks[k + 1];
      if (prev.type === 'operator' && prev.value === '||') return false;
      if (next.type === 'operator' && next.value === '||') return false;
      const gapBefore = text.slice(prev.end, toks[k].start);
      const gapAfter = text.slice(toks[k].end, next.start);
      return isHorizontalWs(gapBefore) && isHorizontalWs(gapAfter);
    });
    if (ops.length === 0) {
      out.push(line.raw);
      continue;
    }
    const raw = line.raw;
    const shift = line.start;
    const firstOp = toks[ops[0]];
    const head = raw.slice(0, firstOp.start - shift).replace(/[ \t]+$/, '');
    out.push(head);
    const contIndent = line.indent + indentUnit;
    for (let idx = 0; idx < ops.length; idx++) {
      const k = ops[idx];
      const op = toks[k];
      const segStartAbs = op.end;
      const segEndAbs = idx + 1 < ops.length ? toks[ops[idx + 1]].start : line.start + raw.length;
      const seg = raw.slice(segStartAbs - shift, segEndAbs - shift).trim();
      out.push(contIndent + op.value + (seg ? ' ' + seg : ''));
    }
  }
  return out.join('\n');
}

function applyNewlineAfterConcat(text: string, dialect: SqlLanguage, indentUnit: string): string {
  const lines = analyzeLines(text, dialect);
  const out: string[] = [];
  for (const line of lines) {
    if (!line.safe || hasCommentOrEmpty(line)) {
      out.push(line.raw);
      continue;
    }
    const toks = line.tokens;
    const ops = topLevelConcatIndices(line).filter((k) => {
      if (k + 1 >= toks.length) return false;
      const next = toks[k + 1];
      if (next.type === 'operator' && next.value === '||') return false;
      if (k > 0 && toks[k - 1].type === 'operator' && toks[k - 1].value === '||') return false;
      if (k > 0) {
        const gapBefore = text.slice(toks[k - 1].end, toks[k].start);
        if (!isHorizontalWs(gapBefore)) return false;
      }
      const gapAfter = text.slice(toks[k].end, next.start);
      return isHorizontalWs(gapAfter);
    });
    if (ops.length === 0) {
      out.push(line.raw);
      continue;
    }
    const raw = line.raw;
    const shift = line.start;
    const leading = toks[0].type === 'operator' && toks[0].value === '||';
    const contIndent = leading ? line.indent : line.indent + indentUnit;
    const firstOp = toks[ops[0]];
    const chunk0 = raw.slice(0, firstOp.end - shift).replace(/[ \t]+$/, '');
    out.push(chunk0);
    for (let idx = 0; idx < ops.length; idx++) {
      const k = ops[idx];
      const startAbs = toks[k].end;
      const endAbs = idx + 1 < ops.length ? toks[ops[idx + 1]].end : line.start + raw.length;
      const seg = raw.slice(startAbs - shift, endAbs - shift).trim();
      if (seg) out.push(contIndent + seg);
    }
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// alignOperators / alignConcat
// ---------------------------------------------------------------------------

const ARITHMETIC_OPS = new Set(['+', '-', '*', '/', '%']);

const NON_OPERAND_WORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'AND',
  'OR',
  'NOT',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'ON',
  'HAVING',
  'BY',
  'SET',
  'VALUES',
  'DISTINCT',
  'ALL',
  'AS',
  'IN',
  'IS',
  'LIKE',
  'ILIKE',
  'BETWEEN',
  'UNION',
  'EXCEPT',
  'INTERSECT',
  'JOIN',
  'LEFT',
  'RIGHT',
  'INNER',
  'OUTER',
  'FULL',
  'CROSS',
  'NATURAL',
  'INTO',
  'RETURNING',
  'ORDER',
  'GROUP',
  'LIMIT',
  'OFFSET',
  'WITH',
  'INSERT',
  'UPDATE',
  'DELETE',
  'EXISTS',
  'ANY',
  'SOME',
  'OVER',
  'PARTITION',
  'ROWS',
  'RANGE',
  'NULL',
  'TRUE',
  'FALSE',
  'ASC',
  'DESC',
  'CURRENT_DATE',
  'CURRENT_TIMESTAMP',
]);

function isBinaryLeftOperand(t: Token): boolean {
  if (t.type === 'number' || t.type === 'string' || t.type === 'quotedIdent' || t.type === 'param') return true;
  if (t.type === 'punct') return t.value === ')' || t.value === ']';
  if (t.type === 'word') return !NON_OPERAND_WORDS.has(t.value.toUpperCase());
  return false;
}

interface BinaryOpMatch {
  op: Token;
  /** Column (relative to line start) where the left operand ends. */
  leftEnd: number;
  /** Column (relative to line start) where the operator starts. */
  opStart: number;
}

/**
 * First top-level binary operator among `+ - * / % ||` (operator whose previous token is an
 * operand). A line whose first such operator is `||` is claimed by alignConcat only.
 */
function firstBinaryOp(line: LineModel): BinaryOpMatch | null {
  if (!line.safe) return null;
  const toks = line.tokens;
  if (toks.some((t) => t.type === 'comment')) return null;
  let depth = 0;
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.type === 'punct') {
      if (t.value === '(' || t.value === '[') depth++;
      else if ((t.value === ')' || t.value === ']') && depth > 0) depth--;
      continue;
    }
    if (depth !== 0 || t.type !== 'operator') continue;
    if (!ARITHMETIC_OPS.has(t.value) && t.value !== '||') continue;
    const prev = toks[k - 1];
    if (!prev) continue;
    if (!isBinaryLeftOperand(prev)) continue;
    const leftEnd = prev.end - line.start;
    const opStart = t.start - line.start;
    if (!isHorizontalWs(line.raw.slice(leftEnd, opStart))) continue;
    return { op: t, leftEnd, opStart };
  }
  return null;
}

function applyAlignBinary(text: string, dialect: SqlLanguage, kind: 'arithmetic' | 'concat'): string {
  const lines = analyzeLines(text, dialect);
  const matches = lines.map((line) => {
    const m = firstBinaryOp(line);
    if (!m) return null;
    if (kind === 'arithmetic') return ARITHMETIC_OPS.has(m.op.value) ? m : null;
    return m.op.value === '||' ? m : null;
  });
  let i = 0;
  while (i < lines.length) {
    if (!matches[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < lines.length && matches[j + 1] && lines[j + 1].indent === lines[i].indent) j++;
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
  return lines.map((l) => l.raw).join('\n');
}

// ---------------------------------------------------------------------------
// applySpacingPasses
// ---------------------------------------------------------------------------

/** All whitespace-structure passes except line comment conversion; returns text unchanged when those options are at defaults. */
export function applySpacingPasses(
  text: string,
  dialect: SqlLanguage,
  opts: SpacingOptions,
  indentUnit: string,
): string {
  const atDefaults =
    opts.bracketSpacing === 'none' &&
    opts.emptyLines === 'all' &&
    !(opts.smallStatementWidth > 0) &&
    !opts.doubleNewlineAfterSemicolon &&
    !opts.alignOperators &&
    !opts.alignConcat &&
    !opts.newlineBeforeConcat &&
    !opts.newlineAfterConcat &&
    !opts.blockCommentNewline;
  if (atDefaults || !text) return text;

  let out = text;
  if (opts.smallStatementWidth > 0) out = applySmallStatements(out, dialect, opts.smallStatementWidth);
  if (opts.bracketSpacing !== 'none') out = applyBracketSpacing(out, dialect, opts.bracketSpacing);
  if (opts.blockCommentNewline) out = applyBlockCommentNewline(out, dialect);
  if (opts.newlineBeforeConcat) out = applyNewlineBeforeConcat(out, dialect, indentUnit);
  if (opts.newlineAfterConcat) out = applyNewlineAfterConcat(out, dialect, indentUnit);
  if (opts.alignOperators) out = applyAlignBinary(out, dialect, 'arithmetic');
  if (opts.alignConcat) out = applyAlignBinary(out, dialect, 'concat');
  if (opts.doubleNewlineAfterSemicolon) out = applyDoubleNewlineAfterSemicolon(out, dialect);
  if (opts.emptyLines !== 'all') out = applyEmptyLines(out, opts.emptyLines);
  return out;
}

// ---------------------------------------------------------------------------
// applyConvertLineComments
// ---------------------------------------------------------------------------

function codeSignature(text: string, dialect: SqlLanguage): string {
  const { tokens } = scan(text, dialect);
  return tokens
    .filter((t) => t.type !== 'comment')
    .map((t) => `${t.type}:${t.value}`)
    .join('\u0001');
}

/** Converts `-- ...` / `# ...` line comments to block comments; returns text unchanged when disabled. */
export function applyConvertLineComments(text: string, dialect: SqlLanguage): string {
  if (!text) return text;
  const { tokens } = scan(text, dialect);
  const edits: TextEdit[] = [];
  for (const t of tokens) {
    if (t.type !== 'comment') continue;
    let rest: string | null = null;
    let isDash = false;
    if (t.value.startsWith('--')) {
      rest = t.value.slice(2);
      isDash = true;
    } else if (t.value.startsWith('#')) {
      rest = t.value.slice(1);
    }
    if (rest === null) continue;
    // A line comment must run to the end of its line; anything after it would be swallowed.
    if (t.end < text.length && text[t.end] !== '\n') continue;
    if (isDash) {
      if (rest.startsWith('+') || rest.startsWith('!')) continue;
      if (/^\s*sql-formatter\b/i.test(rest)) continue;
    } else if (rest.startsWith('+') || rest.startsWith('!')) {
      continue;
    }
    const content = rest.replace(/^ /, '').trimEnd();
    if (!content) continue;
    if (content.includes('*/') || content.includes('/*')) continue;
    edits.push({ start: t.start, end: t.end, text: `/* ${content} */` });
  }
  if (edits.length === 0) return text;
  const out = applyTextEdits(text, edits);
  if (codeSignature(out, dialect) !== codeSignature(text, dialect)) return text;
  return out;
}
