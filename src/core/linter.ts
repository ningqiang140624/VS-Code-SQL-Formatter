import { t, type Locale } from './messages';
import { scan, type Statement, type Token } from './scanner';
import type { LintSettings, RuleSeveritySetting } from './settings';

export type Severity = 'error' | 'warning' | 'information';

export interface RawDiagnostic {
  start: number;
  end: number;
  severity: Severity;
  code: string;
  message: string;
}

export const RULE_DEFAULTS: Record<string, RuleSeveritySetting> = {
  'lint.dml-without-where': 'warning',
  'lint.select-star': 'information',
  'lint.keyword-case': 'off',
  'lint.long-line': 'off',
  'lint.whitespace': 'off',
};

export function ruleSeverity(
  rules: Record<string, RuleSeveritySetting> | undefined,
  rule: string,
  fallback?: RuleSeveritySetting,
): Severity | null {
  const raw = rules && Object.prototype.hasOwnProperty.call(rules, rule) ? rules[rule] : fallback ?? RULE_DEFAULTS[rule];
  return settingToSeverity(raw);
}

export function settingToSeverity(setting: RuleSeveritySetting | string | undefined): Severity | null {
  switch (setting) {
    case 'error':
      return 'error';
    case 'warning':
      return 'warning';
    case 'info':
    case 'information':
      return 'information';
    default:
      return null;
  }
}

const KEYWORDS = new Set(
  `ADD ALL ALTER ANALYZE AND ANY AS ASC BEGIN BETWEEN BY CASCADE CASE CAST CHECK COLLATE COLUMN COMMIT
  CONSTRAINT CREATE CROSS CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP DATABASE DECLARE DEFAULT DELETE DESC
  DISTINCT DO DROP ELSE END EXCEPT EXEC EXECUTE EXISTS EXPLAIN FALSE FETCH FOR FOREIGN FROM FULL GRANT GROUP
  HAVING IF ILIKE IN INDEX INNER INSERT INTERSECT INTERVAL INTO IS JOIN KEY LEFT LIKE LIMIT MERGE NATURAL NOT
  NOTHING NULL OFFSET ON OR ORDER OUTER OVER PARTITION PRAGMA PRIMARY PROCEDURE RECURSIVE REFERENCES RENAME
  REPLACE RETURNING REVOKE RIGHT ROLLBACK SAVEPOINT SCHEMA SELECT SET TABLE TEMPORARY THEN TOP TRANSACTION
  TRIGGER TRUE TRUNCATE UNION UNIQUE UPDATE USING VACUUM VALUES VIEW WHEN WHERE WINDOW WITH`
    .split(/\s+/)
    .filter(Boolean),
);

const MYSQL_FAMILY = new Set(['mysql', 'mariadb', 'tidb', 'singlestoredb', 'clickhouse']);

export function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

export function offsetToLineCol(lineStarts: number[], offset: number): { line: number; col: number } {
  // line is 1-based, col is 1-based
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, col: offset - lineStarts[lo] + 1 };
}

export function offsetToLine(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function caseOf(word: string): 'upper' | 'lower' | 'mixed' | 'none' {
  if (!/[A-Za-z]/.test(word)) return 'none';
  if (word === word.toUpperCase()) return 'upper';
  if (word === word.toLowerCase()) return 'lower';
  return 'mixed';
}

/** Run token / line based lint rules on already split statements. */
export function runLinter(
  text: string,
  dialect: string,
  tokens: Token[],
  statements: Statement[],
  settings: LintSettings,
  locale: Locale,
): RawDiagnostic[] {
  const diagnostics: RawDiagnostic[] = [];
  const rules = settings.rules ?? {};
  const mysqlFamily = MYSQL_FAMILY.has(dialect);

  const dmlSeverity = ruleSeverity(rules, 'lint.dml-without-where');
  const selectStarSeverity = ruleSeverity(rules, 'lint.select-star');
  const keywordCaseSeverity = ruleSeverity(rules, 'lint.keyword-case');
  const longLineSeverity = ruleSeverity(rules, 'lint.long-line');
  const whitespaceSeverity = ruleSeverity(rules, 'lint.whitespace');

  // index tokens by statement for fast scans
  for (const stmt of statements) {
    const stmtTokens: Token[] = [];
    for (const tok of tokens) {
      if (tok.start < stmt.start) continue;
      if (tok.start >= stmt.end) break;
      if (tok.type !== 'comment') stmtTokens.push(tok);
    }
    if (stmtTokens.length === 0) continue;

    // lint.dml-without-where
    if (dmlSeverity) {
      const first = stmtTokens[0];
      if (first.type === 'word') {
        const kw = first.value.toUpperCase();
        if (kw === 'UPDATE' || kw === 'DELETE') {
          let depth = 0;
          let hasWhere = false;
          for (let i = 1; i < stmtTokens.length; i++) {
            const tok = stmtTokens[i];
            if (tok.type === 'punct' && tok.value === '(') depth++;
            else if (tok.type === 'punct' && tok.value === ')') depth = Math.max(0, depth - 1);
            else if (depth === 0 && tok.type === 'word' && tok.value.toUpperCase() === 'WHERE') {
              hasWhere = true;
              break;
            }
          }
          if (!hasWhere) {
            diagnostics.push({
              start: first.start,
              end: first.end,
              severity: dmlSeverity,
              code: 'lint.dml-without-where',
              message: t(locale, 'lint.dmlWithoutWhere', { kind: kw }),
            });
          }
        }
      }
    }

    // lint.select-star
    if (selectStarSeverity) {
      let depth = 0;
      for (let i = 0; i < stmtTokens.length; i++) {
        const tok = stmtTokens[i];
        if (tok.type === 'punct' && tok.value === '(') depth++;
        else if (tok.type === 'punct' && tok.value === ')') depth = Math.max(0, depth - 1);
        if (tok.type !== 'operator' || tok.value !== '*' || depth !== 0) continue;
        const prev = stmtTokens[i - 1];
        let matches = false;
        if (prev?.type === 'punct' && (prev.value === '.' || prev.value === ',')) matches = true;
        else if (prev?.type === 'word') {
          const p = prev.value.toUpperCase();
          if (p === 'SELECT' || p === 'DISTINCT') matches = true;
        }
        if (matches) {
          diagnostics.push({
            start: tok.start,
            end: tok.end,
            severity: selectStarSeverity,
            code: 'lint.select-star',
            message: t(locale, 'lint.selectStar'),
          });
          break; // one per statement
        }
      }
    }

    // lint.keyword-case
    if (keywordCaseSeverity) {
      let firstUpper: Token | undefined;
      let firstLower: Token | undefined;
      let mixedCount = 0;
      const keywordTokens: Token[] = [];
      for (const tok of stmtTokens) {
        if (tok.type !== 'word') continue;
        const upper = tok.value.toUpperCase();
        if (!KEYWORDS.has(upper)) continue;
        keywordTokens.push(tok);
        const c = caseOf(tok.value);
        if (c === 'upper' && !firstUpper) firstUpper = tok;
        else if (c === 'lower' && !firstLower) firstLower = tok;
        else if (c === 'mixed') mixedCount++;
      }
      if (firstUpper && firstLower) {
        const deviant = firstUpper.start < firstLower.start ? firstLower : firstUpper;
        diagnostics.push({
          start: deviant.start,
          end: deviant.end,
          severity: keywordCaseSeverity,
          code: 'lint.keyword-case',
          message: t(locale, 'lint.keywordCase'),
        });
      } else if (mixedCount > 0 && keywordTokens.length > 1) {
        // e.g. SeLeCt next to SELECT/FROM
        const first = keywordTokens[0];
        diagnostics.push({
          start: first.start,
          end: first.end,
          severity: keywordCaseSeverity,
          code: 'lint.keyword-case',
          message: t(locale, 'lint.keywordCase'),
        });
      }
    }
  }

  // line based rules
  if (longLineSeverity || whitespaceSeverity) {
    const lines = text.split('\n');
    let offset = 0;
    for (let idx = 0; idx < lines.length; idx++) {
      let line = lines[idx];
      const lineStart = offset;
      offset += lines[idx].length + 1;
      const hadCr = line.endsWith('\r');
      if (hadCr) line = line.slice(0, -1);
      const lineEnd = lineStart + line.length;

      if (longLineSeverity && line.length > settings.longLineLength) {
        diagnostics.push({
          start: lineStart,
          end: lineEnd,
          severity: longLineSeverity,
          code: 'lint.long-line',
          message: t(locale, 'lint.longLine', { max: settings.longLineLength }),
        });
      }

      if (whitespaceSeverity) {
        if (!mysqlFamily || !line.trimStart().startsWith('#')) {
          const trailing = /[ \t]+$/.exec(line);
          if (trailing && trailing.index > 0 || (trailing && line.trim().length === 0)) {
            const start = lineStart + (trailing as RegExpExecArray).index;
            diagnostics.push({
              start,
              end: lineEnd,
              severity: whitespaceSeverity,
              code: 'lint.whitespace',
              message: t(locale, 'lint.trailingWhitespace'),
            });
          }
        }
        const indent = /^[ \t]+/.exec(line)?.[0];
        if (indent && indent.includes(' ') && indent.includes('\t')) {
          diagnostics.push({
            start: lineStart,
            end: lineStart + indent.length,
            severity: whitespaceSeverity,
            code: 'lint.whitespace',
            message: t(locale, 'lint.mixedIndent'),
          });
        }
      }
    }
  }

  return diagnostics;
}

interface Suppression {
  all: boolean;
  rules: Set<string>;
}

/** Parse `-- sqlkit-disable-line` / `-- sqlkit-disable-next-line` comments. */
function parseSuppressions(text: string): { line: Map<number, Suppression>; nextLine: Map<number, Suppression> } {
  const line = new Map<number, Suppression>();
  const nextLine = new Map<number, Suppression>();
  const lineStarts = computeLineStarts(text);
  const re = /^--\s*sqlkit-disable-(next-line|line)\b(.*)$/i;
  for (const tok of scan(text, 'sql').tokens) {
    if (tok.type !== 'comment' || !tok.value.startsWith('--')) continue;
    const m = re.exec(tok.value.trim());
    if (!m) continue;
    const idx = offsetToLine(lineStarts, tok.start);
    const target = m[1].toLowerCase() === 'next-line' ? nextLine : line;
    const names = m[2]
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const all = names.length === 0 || names.some((n) => n.toLowerCase() === 'all');
    const entry = target.get(idx) ?? { all: false, rules: new Set<string>() };
    entry.all = entry.all || all;
    for (const n of names) entry.rules.add(n.toLowerCase());
    target.set(idx, entry);
  }
  return { line, nextLine };
}

function isSuppressed(code: string, sup: Suppression | undefined): boolean {
  if (!sup) return false;
  if (sup.all) return true;
  const lower = code.toLowerCase();
  if (sup.rules.has(lower)) return true;
  // allow suffix form such as "dml-without-where" for lint rules
  return lower.startsWith('lint.') && sup.rules.has(lower.slice(5));
}

/** Apply suppression comments and deduplicate / sort diagnostics. */
export function finalizeDiagnostics(
  text: string,
  diagnostics: RawDiagnostic[],
  ignoreComments: boolean,
  maxDiagnostics: number,
): { diagnostics: RawDiagnostic[]; truncated: boolean } {
  const lineStarts = computeLineStarts(text);
  let list = diagnostics;
  if (ignoreComments) {
    const { line, nextLine } = parseSuppressions(text);
    list = list.filter((d) => {
      const ln = offsetToLine(lineStarts, d.start);
      return !isSuppressed(d.code, line.get(ln)) && !isSuppressed(d.code, nextLine.get(ln - 1));
    });
  }
  list = list
    .slice()
    .sort((a, b) => a.start - b.start || a.end - b.end || a.code.localeCompare(b.code));
  // dedupe identical (code, start, end)
  const seen = new Set<string>();
  const unique: RawDiagnostic[] = [];
  for (const d of list) {
    const key = `${d.code}:${d.start}:${d.end}:${d.severity}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(d);
  }
  const truncated = unique.length > maxDiagnostics;
  return { diagnostics: truncated ? unique.slice(0, maxDiagnostics) : unique, truncated };
}
