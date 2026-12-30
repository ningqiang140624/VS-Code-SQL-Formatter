import { scan, type Token } from './scanner';
import type { SqlLanguage } from './dialects';

/**
 * Clause-level layout options applied after sql-formatter has produced its base layout.
 *
 * Every pass is token-aware and only ever inserts / removes whitespace (newlines and indentation):
 * a final token-stream signature comparison guarantees that non-whitespace characters are never
 * touched. If any pass would change the token stream (or throws), the original text is returned.
 */
export interface ClauseOptions {
  /** Insert a blank line before and after standalone set operators (UNION / EXCEPT / INTERSECT). */
  blankLineAroundSetOperators: boolean;
  /** Keep GROUP BY lists stacked one item per line (default). false collapses them to one line. */
  stackGroupByList: boolean;
  /** Keep ORDER BY lists stacked one item per line (default). false collapses them to one line. */
  stackOrderByList: boolean;
  /** Put the FROM target on its own line (default). false pulls the first FROM item onto FROM line. */
  newlineAfterFrom: boolean;
  /** Put the WHERE condition on its own line (default). false pulls it onto the WHERE line. */
  newlineAfterWhere: boolean;
  /** Put the HAVING condition on its own line (default). false pulls it onto the HAVING line. */
  newlineAfterHaving: boolean;
  /** Indent top-level AND / OR continuation lines of a WHERE clause one extra unit. */
  indentWhereLogicalOperators: boolean;
  /** Indent top-level AND / OR continuation lines of a HAVING clause one extra unit. */
  indentHavingLogicalOperators: boolean;
  /** Indent top-level AND / OR continuation lines of a JOIN ... ON clause one extra unit. */
  indentJoinOnLogicalOperators: boolean;
  /** Split `JOIN ... ON ...` onto two lines (`ON ...` gets its own line, indented one unit). */
  newlineBeforeJoinOn: boolean;
  /** Move the ON condition to the next line, leaving `ON` at the end of the JOIN line. */
  newlineAfterJoinOn: boolean;
  /** Align JOIN ON logical operators with the column of the ON keyword (overrides indentJoinOn). */
  alignJoinOnLogicalOperators: boolean;
}

interface LineModel {
  raw: string;
  start: number;
  indent: string;
  /** False when the line intersects or continues a multi-line string / comment token. */
  safe: boolean;
  tokens: Token[];
  /** tokens without comments */
  code: Token[];
}

interface Analysis {
  lines: LineModel[];
  tokens: Token[];
  /** Line index each token starts on (comments included). */
  tokenLine: number[];
}

type ClauseKind = 'where' | 'having' | 'joinOn';

interface ClauseInfo {
  id: number;
  kind: ClauseKind;
  depth: number;
  kwIndex: number;
  kwLine: number;
  firstCondIndex: number;
  condLine: number;
  usable: boolean;
  /** Indentation of the clause's child / condition level (first condition line, or ON line). */
  baseIndent: string;
  /** One indentation step for this clause. */
  unit: string;
  /** 0-based character column of the ON keyword on its line (JOIN ON alignment). */
  onColumn: number;
  /** True when the ON keyword is the first token on its line. */
  onStandalone: boolean;
}

interface OpInfo {
  kind: ClauseKind;
  clauseId: number;
}

/** Words that end any clause at the current parenthesis depth (start of a new clause). */
const CLAUSE_BOUNDARY_WORDS = new Set([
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
  'WINDOW',
  'QUALIFY',
  'RETURNING',
  'FOR',
  'FETCH',
  'SET',
  'VALUES',
  'INTO',
  'INSERT',
  'UPDATE',
  'DELETE',
  'MERGE',
]);

/** Words that may not start an item of a GROUP BY / ORDER BY list. */
const LIST_STOP_WORDS = new Set([
  ...CLAUSE_BOUNDARY_WORDS,
  'WITH',
  'JOIN',
  'STRAIGHT_JOIN',
  'LEFT',
  'RIGHT',
  'INNER',
  'OUTER',
  'FULL',
  'CROSS',
  'NATURAL',
  'ON',
  'AND',
  'OR',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
]);

/** Clause starters that must not appear after ON on the same line when splitting ON. */
const FORBIDDEN_AFTER_ON = new Set([
  ...CLAUSE_BOUNDARY_WORDS,
  'JOIN',
  'STRAIGHT_JOIN',
  'ON',
]);

function analyze(text: string, dialect: SqlLanguage): Analysis {
  const rawLines = text.split('\n');
  const starts: number[] = [];
  const lines: LineModel[] = [];
  let pos = 0;
  for (const raw of rawLines) {
    starts.push(pos);
    const indent = /^[ \t]*/.exec(raw)?.[0] ?? '';
    lines.push({ raw, start: pos, indent, safe: true, tokens: [], code: [] });
    pos += raw.length + 1;
  }
  const { tokens } = scan(text, dialect);
  const tokenLine: number[] = new Array(tokens.length).fill(-1);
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
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    const first = lineAt(t.start);
    const last = lineAt(Math.max(t.start, t.end - 1));
    tokenLine[i] = first;
    if (first !== last) {
      // Multi-line string / block comment: mark every covered line unsafe.
      for (let k = first; k <= last && k < lines.length; k++) lines[k]!.safe = false;
      continue;
    }
    lines[first]!.tokens.push(t);
  }
  for (const line of lines) line.code = line.tokens.filter((t) => t.type !== 'comment');
  return { lines, tokens, tokenLine };
}

function isPureCodeLine(line: LineModel): boolean {
  return line.safe && line.tokens.length > 0 && line.tokens.every((t) => t.type !== 'comment');
}

/**
 * Infer the document's indentation unit from the lines themselves (never hard-coded).
 * Uses the shortest non-empty indentation prefix such that every observed indentation is a
 * repetition of it (e.g. "  ", "    " -> "  "; "\t", "\t\t" -> "\t"). Falls back to two spaces
 * when the document has no indented lines or uses inconsistent indentation.
 */
function inferIndentUnit(lines: LineModel[]): string {
  const indents = new Set<string>();
  for (const l of lines) {
    if (l.safe && l.indent) indents.add(l.indent);
  }
  if (indents.size === 0) return '  ';
  const sorted = [...indents].sort((a, b) => a.length - b.length);
  for (const cand of sorted) {
    if (!cand) continue;
    let ok = true;
    for (const ind of sorted) {
      if (ind.length % cand.length !== 0 || ind !== cand.repeat(ind.length / cand.length)) {
        ok = false;
        break;
      }
    }
    if (ok) return cand;
  }
  return '  ';
}

/** Number of whitespace characters `child` is indented deeper than `base`, or null. */
function indentDiff(base: string, child: string): string | null {
  if (child.length <= base.length || !child.startsWith(base)) return null;
  return child.slice(base.length);
}

function indentChildByUnit(base: string, child: string, unit: string): boolean {
  const diff = indentDiff(base, child);
  return diff !== null && diff === unit;
}

// ---------------------------------------------------------------------------
// Clause / logical operator analysis (paren depth + CASE depth aware)
// ---------------------------------------------------------------------------

function computeClauses(
  a: Analysis,
  globalUnit: string,
): { clauses: Map<number, ClauseInfo>; ops: Map<number, OpInfo> } {
  const { tokens, lines, tokenLine } = a;
  const clauses: ClauseInfo[] = [];
  const clauseAt = new Map<number, ClauseInfo>();
  const pendingJoin = new Set<number>();
  const betweenDepths: number[] = [];
  const ops = new Map<number, OpInfo>();
  let paren = 0;
  let caseDepth = 0;
  let nextId = 0;

  const clearAtOrAbove = (d: number): void => {
    for (const k of [...clauseAt.keys()]) if (k >= d) clauseAt.delete(k);
    for (const k of [...pendingJoin]) if (k >= d) pendingJoin.delete(k);
  };
  const clearBetween = (d: number): void => {
    while (betweenDepths.length > 0 && betweenDepths[betweenDepths.length - 1]! >= d) betweenDepths.pop();
  };
  const createClause = (kind: ClauseKind, depth: number, kwIndex: number): void => {
    const c: ClauseInfo = {
      id: nextId++,
      kind,
      depth,
      kwIndex,
      kwLine: tokenLine[kwIndex]!,
      firstCondIndex: -1,
      condLine: -1,
      usable: false,
      baseIndent: '',
      unit: globalUnit,
      onColumn: 0,
      onStandalone: false,
    };
    clauses.push(c);
    clauseAt.set(depth, c);
  };

  for (let idx = 0; idx < tokens.length; idx++) {
    const t = tokens[idx]!;
    if (t.type === 'comment') continue;
    const d = paren;
    const up = t.type === 'word' ? t.value.toUpperCase() : '';

    // Closing bracket: drop everything scoped at or inside the closed level.
    if (t.type === 'punct' && (t.value === ')' || t.value === ']')) {
      clearAtOrAbove(d);
      clearBetween(d);
      paren = Math.max(0, d - 1);
      continue;
    }
    // Statement terminator resets all clause state.
    if (t.type === 'punct' && t.value === ';') {
      clearAtOrAbove(0);
      betweenDepths.length = 0;
      continue;
    }

    let boundaryHandled = false;
    if (caseDepth === 0 && t.type === 'word') {
      if (up === 'JOIN' || up === 'STRAIGHT_JOIN') {
        // A new join ends any previous ON clause at this level.
        clearAtOrAbove(d);
        pendingJoin.add(d);
        boundaryHandled = true;
      } else if (up === 'ON') {
        if (pendingJoin.has(d)) {
          pendingJoin.delete(d);
          clearAtOrAbove(d);
          createClause('joinOn', d, idx);
          boundaryHandled = true;
        }
      } else if (CLAUSE_BOUNDARY_WORDS.has(up)) {
        clearAtOrAbove(d);
        clearBetween(d);
        if (up === 'WHERE' || up === 'HAVING') {
          createClause(up === 'WHERE' ? 'where' : 'having', d, idx);
        }
        boundaryHandled = true;
      }
    }

    // BETWEEN ... AND: the first AND at the same depth belongs to BETWEEN, not to the clause.
    let isBetweenAnd = false;
    if (t.type === 'word' && up === 'BETWEEN') {
      betweenDepths.push(d);
    } else if (
      t.type === 'word' &&
      up === 'AND' &&
      betweenDepths.length > 0 &&
      betweenDepths[betweenDepths.length - 1] === d
    ) {
      betweenDepths.pop();
      isBetweenAnd = true;
    }

    // Record line-leading logical operators at clause top level (not in parens, not in CASE).
    if (caseDepth === 0 && t.type === 'word' && (up === 'AND' || up === 'OR') && !isBetweenAnd) {
      const c = clauseAt.get(d);
      if (c) ops.set(idx, { kind: c.kind, clauseId: c.id });
    }

    // First condition token of the active clause at this depth.
    if (!boundaryHandled && caseDepth === 0) {
      const c = clauseAt.get(d);
      if (c && c.kwIndex !== idx && c.firstCondIndex < 0) c.firstCondIndex = idx;
    }

    if (t.type === 'punct' && (t.value === '(' || t.value === '[')) {
      paren = d + 1;
    }
    if (t.type === 'word') {
      if (up === 'CASE') caseDepth++;
      else if (up === 'END' && caseDepth > 0) caseDepth--;
    }
  }

  const result = new Map<number, ClauseInfo>();
  for (const c of clauses) {
    result.set(c.id, c);
    const kwLine = lines[c.kwLine];
    const kwTok = tokens[c.kwIndex]!;
    if (!kwLine) continue;
    c.onColumn = kwTok.start - kwLine.start;
    c.onStandalone = kwLine.tokens[0] === kwTok;
    if (c.firstCondIndex < 0) continue;
    const condLineIdx = tokenLine[c.firstCondIndex]!;
    const condLine = condLineIdx >= 0 ? lines[condLineIdx] : undefined;
    if (!kwLine.safe || !condLine || !condLine.safe) continue;
    const kwIndent = kwLine.indent;
    const condIndent = condLine.indent;
    if (condLineIdx === c.kwLine) {
      // Condition sits on the keyword line itself (normal for `JOIN t ON a = b`).
      // For WHERE / HAVING there is no child indent to infer from, so skip those clauses.
      if (c.kind === 'joinOn') {
        c.baseIndent = kwIndent;
        c.unit = globalUnit;
        c.usable = true;
      }
      continue;
    }
    const diff = indentDiff(kwIndent, condIndent);
    if (diff === null) {
      // WHERE / HAVING: cannot infer child level -> skip ("推断不出则跳过").
      // JOIN ON: condition line gives the base indent; fall back to the document unit.
      if (c.kind === 'joinOn') {
        c.baseIndent = condIndent;
        c.unit = globalUnit;
        c.usable = true;
      }
      continue;
    }
    c.baseIndent = condIndent;
    c.unit = diff;
    c.usable = true;
  }
  return { clauses: result, ops };
}

// ---------------------------------------------------------------------------
// Pass: blank lines around set operators
// ---------------------------------------------------------------------------

function isSetOperatorLine(line: LineModel): boolean {
  if (!isPureCodeLine(line)) return false;
  const code = line.code;
  if (code.length < 1 || code.length > 2) return false;
  const first = code[0]!;
  if (first.type !== 'word') return false;
  const up = first.value.toUpperCase();
  if (up === 'UNION') {
    if (code.length === 1) return true;
    const second = code[1]!;
    if (second.type !== 'word') return false;
    const up2 = second.value.toUpperCase();
    return up2 === 'ALL' || up2 === 'DISTINCT';
  }
  if (up === 'EXCEPT' || up === 'INTERSECT') {
    if (code.length === 1) return true;
    const second = code[1]!;
    if (second.type !== 'word') return false;
    const up2 = second.value.toUpperCase();
    return up2 === 'ALL' || up2 === 'DISTINCT';
  }
  return false;
}

function passSetOperators(text: string, dialect: SqlLanguage): string {
  const { lines } = analyze(text, dialect);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!isSetOperatorLine(line)) {
      out.push(line.raw);
      continue;
    }
    if (out.length > 0 && out[out.length - 1]!.trim() !== '') out.push('');
    out.push(line.raw);
    const next = lines[i + 1];
    if (next && next.raw.trim() !== '' && !next.raw.trimStart().startsWith('(')) {
      out.push('');
    }
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// Pass: collapse stacked GROUP BY / ORDER BY lists (stack*List = false)
// ---------------------------------------------------------------------------

function passStackList(text: string, dialect: SqlLanguage, kind: 'GROUP' | 'ORDER'): string {
  const a = analyze(text, dialect);
  const unit = inferIndentUnit(a.lines);
  const lines = a.lines;
  const skip = new Set<number>();
  const out: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (skip.has(i)) continue;
    const line = lines[i]!;
    if (!isPureCodeLine(line) || line.code.length !== 2) {
      out.push(line.raw);
      continue;
    }
    const w1 = line.code[0]!;
    const w2 = line.code[1]!;
    if (
      w1.type !== 'word' ||
      w1.value.toUpperCase() !== kind ||
      w2.type !== 'word' ||
      w2.value.toUpperCase() !== 'BY'
    ) {
      out.push(line.raw);
      continue;
    }
    if (i + 1 >= lines.length) {
      out.push(line.raw);
      continue;
    }
    const first = lines[i + 1]!;
    if (!first.safe || first.raw.trim() === '' || !isPureCodeLine(first)) {
      out.push(line.raw);
      continue;
    }
    // The first item establishes the relative indentation base (keyword indent + one unit).
    if (!indentChildByUnit(line.indent, first.indent, unit)) {
      out.push(line.raw);
      continue;
    }
    const targetIndent = first.indent;
    const items: string[] = [];
    let j = i + 1;
    let lastHasComma = false;
    let failed = false;
    while (j < lines.length) {
      const L = lines[j]!;
      if (L.raw.trim() === '') break;
      if (!L.safe) {
        failed = true;
        break;
      }
      if (!isPureCodeLine(L)) {
        // Comment-only line or a line carrying a comment: abort if it interrupts the list.
        if (items.length === 0 || lastHasComma) failed = true;
        break;
      }
      if (L.indent === targetIndent) {
        const firstTok = L.code[0]!;
        if (firstTok.type === 'word' && LIST_STOP_WORDS.has(firstTok.value.toUpperCase())) break;
        if (firstTok.type === 'punct' && [')', ']', ';', ','].includes(firstTok.value)) break;
        const itemText = L.raw.trim();
        items.push(itemText);
        lastHasComma = itemText.endsWith(',');
        j++;
        if (!lastHasComma) break;
        continue;
      }
      if (L.indent.startsWith(targetIndent) && L.indent.length > targetIndent.length) {
        // Deeper indentation inside the list (e.g. multi-line expression): bail out.
        failed = true;
        break;
      }
      // Different (shallower / sibling) indentation ends the list.
      break;
    }
    if (failed || items.length === 0 || lastHasComma) {
      out.push(line.raw);
      continue;
    }
    for (let k = i + 1; k < j; k++) skip.add(k);
    out.push(line.indent + line.raw.trim() + ' ' + items.join(' '));
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// Pass: pull the first item after FROM / WHERE / HAVING onto the keyword line
// ---------------------------------------------------------------------------

function passNewlineAfterKeyword(text: string, dialect: SqlLanguage, keyword: 'FROM' | 'WHERE' | 'HAVING'): string {
  const a = analyze(text, dialect);
  const unit = inferIndentUnit(a.lines);
  const lines = a.lines;
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!isPureCodeLine(line) || line.code.length !== 1) {
      out.push(line.raw);
      continue;
    }
    const kw = line.code[0]!;
    if (kw.type !== 'word' || kw.value.toUpperCase() !== keyword) {
      out.push(line.raw);
      continue;
    }
    const next = lines[i + 1];
    if (!next || !isPureCodeLine(next) || next.raw.trim() === '') {
      out.push(line.raw);
      continue;
    }
    if (!indentChildByUnit(line.indent, next.indent, unit)) {
      out.push(line.raw);
      continue;
    }
    const t0 = next.code[0]!;
    if (t0.type === 'punct' && ['(', ')', ']', ';', ','].includes(t0.value)) {
      out.push(line.raw);
      continue;
    }
    if (t0.type === 'word' && CLAUSE_BOUNDARY_WORDS.has(t0.value.toUpperCase())) {
      out.push(line.raw);
      continue;
    }
    if (t0.type === 'word' && ['JOIN', 'STRAIGHT_JOIN', 'ON'].includes(t0.value.toUpperCase())) {
      out.push(line.raw);
      continue;
    }
    out.push(line.indent + line.raw.trim() + ' ' + next.raw.trim());
    i++;
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// Pass: split JOIN ... ON ... onto two lines (newlineBeforeJoinOn)
// ---------------------------------------------------------------------------

interface SplitPlan {
  left: string;
  right: string;
  newIndent: string;
  clauseId: number;
}

function hasJoinBefore(line: LineModel, onTok: Token): boolean {
  for (const t of line.code) {
    if (t.start >= onTok.start) break;
    if (t.type === 'word') {
      const up = t.value.toUpperCase();
      if (up === 'JOIN' || up === 'STRAIGHT_JOIN') return true;
    }
  }
  return false;
}

function lineOnCount(line: LineModel): number {
  let count = 0;
  for (const t of line.code) {
    if (t.type === 'word' && t.value.toUpperCase() === 'ON') count++;
  }
  return count;
}

function forbiddenAfter(line: LineModel, after: Token[]): boolean {
  return after.some((t) => t.type === 'word' && FORBIDDEN_AFTER_ON.has(t.value.toUpperCase()));
}

function applySplitPlans(
  lines: LineModel[],
  tokens: Token[],
  tokenLine: number[],
  plans: Map<number, SplitPlan>,
  ops: Map<number, OpInfo>,
  splitOpIndent: Map<number, string>,
): string {
  const opIndent = new Map<number, string>();
  for (const [tokIdx, info] of ops) {
    const target = splitOpIndent.get(info.clauseId);
    if (target === undefined) continue;
    const lineIdx = tokenLine[tokIdx]!;
    if (lineIdx < 0 || plans.has(lineIdx)) continue;
    const line = lines[lineIdx]!;
    if (!line.safe) continue;
    if (line.tokens[0] !== tokens[tokIdx]) continue;
    if (line.indent !== target) opIndent.set(lineIdx, target);
  }
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const plan = plans.get(i);
    if (plan) {
      out.push(plan.left);
      out.push(plan.newIndent + plan.right);
      continue;
    }
    const newIndent = opIndent.get(i);
    if (newIndent !== undefined) {
      out.push(newIndent + line.raw.slice(line.indent.length));
      continue;
    }
    out.push(line.raw);
  }
  return out.join('\n');
}

function passNewlineBeforeJoinOn(text: string, dialect: SqlLanguage): string {
  const a = analyze(text, dialect);
  const unit = inferIndentUnit(a.lines);
  const { clauses, ops } = computeClauses(a, unit);
  const plans = new Map<number, SplitPlan>();
  const splitOpIndent = new Map<number, string>();

  for (const c of clauses.values()) {
    if (c.kind !== 'joinOn') continue;
    const line = a.lines[c.kwLine];
    if (!line || !isPureCodeLine(line)) continue;
    const onTok = a.tokens[c.kwIndex]!;
    if (line.tokens[0] === onTok) continue; // ON already starts its own line
    if (!hasJoinBefore(line, onTok)) continue;
    if (lineOnCount(line) !== 1) continue;
    const after = line.code.filter((t) => t.start >= onTok.end);
    if (after.length === 0) continue; // ON without condition
    if (forbiddenAfter(line, after)) continue;
    if (plans.has(c.kwLine)) continue;
    const onCol = onTok.start - line.start;
    const left = line.raw.slice(0, onCol).trimEnd();
    const right = line.raw.slice(onCol);
    const newIndent = line.indent + unit;
    plans.set(c.kwLine, { left, right, newIndent, clauseId: c.id });
    splitOpIndent.set(c.id, newIndent);
  }
  if (plans.size === 0) return text;
  return applySplitPlans(a.lines, a.tokens, a.tokenLine, plans, ops, splitOpIndent);
}

// ---------------------------------------------------------------------------
// Pass: move ON condition to the next line (newlineAfterJoinOn)
// ---------------------------------------------------------------------------

function passNewlineAfterJoinOn(text: string, dialect: SqlLanguage): string {
  const a = analyze(text, dialect);
  const unit = inferIndentUnit(a.lines);
  const { clauses, ops } = computeClauses(a, unit);
  const plans = new Map<number, SplitPlan>();
  const splitOpIndent = new Map<number, string>();

  for (const c of clauses.values()) {
    if (c.kind !== 'joinOn') continue;
    const line = a.lines[c.kwLine];
    if (!line || !isPureCodeLine(line)) continue;
    const onTok = a.tokens[c.kwIndex]!;
    // ON already starts its own line (including after newlineBeforeJoinOn): skip so
    // newlineBeforeJoinOn wins when both options are enabled.
    if (line.tokens[0] === onTok) continue;
    if (!hasJoinBefore(line, onTok)) continue;
    if (lineOnCount(line) !== 1) continue;
    const after = line.code.filter((t) => t.start >= onTok.end);
    if (after.length === 0) continue;
    const firstAfter = after[0]!;
    // Never split a parenthesized condition group.
    if (firstAfter.type === 'punct' && firstAfter.value === '(') continue;
    if (forbiddenAfter(line, after)) continue;
    if (plans.has(c.kwLine)) continue;
    const left = line.raw.slice(0, onTok.end - line.start).trimEnd();
    const right = line.raw.slice(firstAfter.start - line.start);
    const newIndent = line.indent + unit;
    plans.set(c.kwLine, { left, right, newIndent, clauseId: c.id });
    splitOpIndent.set(c.id, newIndent);
  }
  if (plans.size === 0) return text;
  return applySplitPlans(a.lines, a.tokens, a.tokenLine, plans, ops, splitOpIndent);
}

// ---------------------------------------------------------------------------
// Pass: indent / align logical operators of WHERE / HAVING / JOIN ON
// ---------------------------------------------------------------------------

function passIndentLogical(text: string, dialect: SqlLanguage, opts: ClauseOptions): string {
  const a = analyze(text, dialect);
  const unit = inferIndentUnit(a.lines);
  const { clauses, ops } = computeClauses(a, unit);
  const targets = new Map<number, string>();

  for (const [tokIdx, info] of ops) {
    const clause = clauses.get(info.clauseId);
    if (!clause || !clause.usable) continue;
    if (!['where', 'having', 'joinOn'].includes(clause.kind)) continue;
    const lineIdx = a.tokenLine[tokIdx]!;
    if (lineIdx < 0) continue;
    const line = a.lines[lineIdx];
    if (!line || !line.safe) continue;
    if (line.tokens[0] !== a.tokens[tokIdx]) continue; // only lines that start with AND / OR

    let newIndent: string | null = null;

    if (clause.kind === 'joinOn' && opts.alignJoinOnLogicalOperators) {
      const kwIndent = a.lines[clause.kwLine]!.indent;
      const hasTab = clause.unit.includes('\t') || kwIndent.includes('\t') || line.indent.includes('\t');
      if (!hasTab) {
        newIndent = ' '.repeat(clause.onColumn);
      }
      // With tabs the alignment option is skipped; indentJoinOnLogicalOperators may still apply.
    }

    if (newIndent === null) {
      if (clause.kind === 'where' && opts.indentWhereLogicalOperators) {
        if (line.indent === clause.baseIndent) newIndent = clause.baseIndent + clause.unit;
      } else if (clause.kind === 'having' && opts.indentHavingLogicalOperators) {
        if (line.indent === clause.baseIndent) newIndent = clause.baseIndent + clause.unit;
      } else if (clause.kind === 'joinOn' && opts.indentJoinOnLogicalOperators) {
        // Idempotent: only operators at the clause's base indent are pushed one level deeper.
        if (line.indent === clause.baseIndent) newIndent = clause.baseIndent + clause.unit;
      }
    }

    if (newIndent !== null && newIndent !== line.indent) targets.set(lineIdx, newIndent);
  }
  if (targets.size === 0) return text;
  return a.lines
    .map((line, i) => {
      const ind = targets.get(i);
      return ind === undefined ? line.raw : ind + line.raw.slice(line.indent.length);
    })
    .join('\n');
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function normalizeOptions(opts: ClauseOptions): ClauseOptions {
  return {
    blankLineAroundSetOperators: opts.blankLineAroundSetOperators === true,
    stackGroupByList: opts.stackGroupByList !== false,
    stackOrderByList: opts.stackOrderByList !== false,
    newlineAfterFrom: opts.newlineAfterFrom !== false,
    newlineAfterWhere: opts.newlineAfterWhere !== false,
    newlineAfterHaving: opts.newlineAfterHaving !== false,
    indentWhereLogicalOperators: opts.indentWhereLogicalOperators === true,
    indentHavingLogicalOperators: opts.indentHavingLogicalOperators === true,
    indentJoinOnLogicalOperators: opts.indentJoinOnLogicalOperators === true,
    newlineBeforeJoinOn: opts.newlineBeforeJoinOn === true,
    newlineAfterJoinOn: opts.newlineAfterJoinOn === true,
    alignJoinOnLogicalOperators: opts.alignJoinOnLogicalOperators === true,
  };
}

function isDefaultOptions(o: ClauseOptions): boolean {
  return (
    !o.blankLineAroundSetOperators &&
    o.stackGroupByList &&
    o.stackOrderByList &&
    o.newlineAfterFrom &&
    o.newlineAfterWhere &&
    o.newlineAfterHaving &&
    !o.indentWhereLogicalOperators &&
    !o.indentHavingLogicalOperators &&
    !o.indentJoinOnLogicalOperators &&
    !o.newlineBeforeJoinOn &&
    !o.newlineAfterJoinOn &&
    !o.alignJoinOnLogicalOperators
  );
}

/** Token-stream signature: only whitespace may change between input and output. */
function tokenSignature(text: string, dialect: SqlLanguage): string {
  const { tokens } = scan(text, dialect);
  return tokens.map((t) => `${t.type}:${t.value}`).join('\u0001');
}

/**
 * Apply clause-level line breaking / indentation to sql-formatter output.
 * Returns text unchanged when all options are at their defaults (fast path).
 */
export function applyClauseLayout(text: string, dialect: SqlLanguage, opts: ClauseOptions): string {
  const o = normalizeOptions(opts);
  if (!text || isDefaultOptions(o)) return text;
  try {
    const before = tokenSignature(text, dialect);
    let out = text;
    if (o.blankLineAroundSetOperators) out = passSetOperators(out, dialect);
    if (!o.stackGroupByList) out = passStackList(out, dialect, 'GROUP');
    if (!o.stackOrderByList) out = passStackList(out, dialect, 'ORDER');
    if (o.newlineBeforeJoinOn) out = passNewlineBeforeJoinOn(out, dialect);
    if (o.newlineAfterJoinOn) out = passNewlineAfterJoinOn(out, dialect);
    if (
      o.indentWhereLogicalOperators ||
      o.indentHavingLogicalOperators ||
      o.indentJoinOnLogicalOperators ||
      o.alignJoinOnLogicalOperators
    ) {
      out = passIndentLogical(out, dialect, o);
    }
    // Merge keyword + first condition after logical operator indentation has been computed on the
    // multi-line layout, so `newlineAfterWhere=false` can be combined with `indentWhere...=true`.
    if (!o.newlineAfterFrom) out = passNewlineAfterKeyword(out, dialect, 'FROM');
    if (!o.newlineAfterWhere) out = passNewlineAfterKeyword(out, dialect, 'WHERE');
    if (!o.newlineAfterHaving) out = passNewlineAfterKeyword(out, dialect, 'HAVING');
    if (out !== text && tokenSignature(out, dialect) !== before) return text;
    return out;
  } catch {
    return text;
  }
}
