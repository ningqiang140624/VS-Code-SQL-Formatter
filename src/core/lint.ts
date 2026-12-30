import { DIALECTS, type SqlLanguage, type ValidatorTier } from './dialects';
import {
  computeLineStarts,
  finalizeDiagnostics,
  offsetToLineCol,
  ruleSeverity,
  runLinter,
  type RawDiagnostic,
  type Severity,
} from './linter';
import { t, type Locale } from './messages';
import { getParser } from './parsers';
import { scan, splitStatements, type LexicalError, type Token } from './scanner';
import { DEFAULT_LINT_SETTINGS, type LintSettings, type SeverityName } from './settings';

export type SkipReason = 'disabled' | 'too-large' | 'template' | 'delimiter';

export interface ValidationResult {
  diagnostics: RawDiagnostic[];
  tier: ValidatorTier | 'off';
  statements: number;
  skipped?: SkipReason;
  parserErrors: number;
  truncated: boolean;
  durationMs: number;
  parserAvailable: boolean;
}

export interface ValidationOptions {
  dialect: SqlLanguage;
  settings?: Partial<LintSettings>;
  locale?: Locale;
}

const MYSQL_FAMILY = new Set<string>(['mysql', 'mariadb', 'tidb', 'singlestoredb']);

interface ParserErrorLike {
  location?: {
    start?: { offset?: number };
    end?: { offset?: number };
  };
  found?: string | { text?: string };
  message?: string;
}

function normalizeLintSettings(input: Partial<LintSettings> | undefined): LintSettings {
  const s = { ...DEFAULT_LINT_SETTINGS, ...(input ?? {}) };
  return {
    ...s,
    delay: Math.min(2000, Math.max(0, Number.isFinite(s.delay) ? Math.floor(s.delay) : DEFAULT_LINT_SETTINGS.delay)),
    maxDiagnostics: Math.min(
      200,
      Math.max(1, Number.isFinite(s.maxDiagnostics) ? Math.floor(s.maxDiagnostics) : DEFAULT_LINT_SETTINGS.maxDiagnostics),
    ),
    maxFileSizeKB: Math.min(
      8192,
      Math.max(16, Number.isFinite(s.maxFileSizeKB) ? Math.floor(s.maxFileSizeKB) : DEFAULT_LINT_SETTINGS.maxFileSizeKB),
    ),
    maxMessageLength: Math.min(
      1000,
      Math.max(
        40,
        Number.isFinite(s.maxMessageLength) ? Math.floor(s.maxMessageLength) : DEFAULT_LINT_SETTINGS.maxMessageLength,
      ),
    ),
    longLineLength: Math.min(
      500,
      Math.max(40, Number.isFinite(s.longLineLength) ? Math.floor(s.longLineLength) : DEFAULT_LINT_SETTINGS.longLineLength),
    ),
    rules: s.rules && typeof s.rules === 'object' ? s.rules : {},
  };
}

const LEXICAL_MESSAGE_KEY: Record<LexicalError['kind'], string> = {
  'unterminated-string': 'lexical.unterminatedString',
  'unterminated-identifier': 'lexical.unterminatedIdentifier',
  'unterminated-comment': 'lexical.unterminatedComment',
  'unterminated-dollar-quote': 'lexical.unterminatedDollarQuote',
};

const COMMON_ALLOWLIST = new Set([
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'SAVE',
  'PRAGMA',
  'VACUUM',
  'ATTACH',
  'DETACH',
  'REINDEX',
  'ANALYZE',
  'DO',
  'GO',
  'END',
]);

const DIALECT_ALLOWLIST: Partial<Record<SqlLanguage, Set<string>>> = {
  transactsql: new Set(['MERGE', 'SET', 'USE', 'PRINT', 'EXEC', 'EXECUTE', 'IF', 'WHILE', 'SHOW']),
  mysql: new Set(['USE', 'SHOW', 'DESCRIBE', 'DESC', 'EXPLAIN', 'SET', 'LOCK', 'UNLOCK', 'CALL', 'DELIMITER', 'FLUSH']),
  mariadb: new Set(['USE', 'SHOW', 'DESCRIBE', 'DESC', 'EXPLAIN', 'SET', 'LOCK', 'UNLOCK', 'CALL', 'DELIMITER', 'FLUSH']),
  sqlite: new Set(['EXPLAIN', 'VACUUM', 'PRAGMA', 'REINDEX', 'ATTACH', 'DETACH', 'ANALYZE']),
};

/** Skip the parser for procedural / utility statements whose grammar the parser does not cover. */
function isAllowlisted(statementText: string, dialect: SqlLanguage): boolean {
  const stripped = statementText
    .replace(/^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?(?:\*\/|$))+/, '')
    .slice(0, 200);
  const m = /^([A-Za-z_]+)(?:\s+([A-Za-z_]+))?/.exec(stripped);
  if (!m) return true;
  const first = m[1].toUpperCase();
  const second = (m[2] ?? '').toUpperCase();
  if (COMMON_ALLOWLIST.has(first)) return true;
  if (DIALECT_ALLOWLIST[dialect]?.has(first)) return true;
  if (first === 'CREATE' && (second === 'PROCEDURE' || second === 'TRIGGER')) return true;
  return false;
}

function capSeverity(severity: Severity, cap: Severity): Severity {
  const rank: Record<Severity, number> = { information: 0, warning: 1, error: 2 };
  return rank[severity] > rank[cap] ? cap : severity;
}

interface BracketIssue {
  start: number;
  end: number;
  open?: string;
  close?: string;
}

function checkBrackets(tokens: Token[], textLength: number): BracketIssue[] {
  const stack: { char: string; start: number }[] = [];
  const issues: BracketIssue[] = [];
  for (const tok of tokens) {
    if (tok.type !== 'punct') continue;
    if (tok.value === '(' || tok.value === '[') {
      stack.push({ char: tok.value, start: tok.start });
    } else if (tok.value === ')' || tok.value === ']') {
      const expectedOpen = tok.value === ')' ? '(' : '[';
      const top = stack.pop();
      if (!top || top.char !== expectedOpen) {
        issues.push({ start: tok.start, end: tok.end, close: tok.value });
        if (top) {
          // The opener stays unmatched as well.
          issues.push({ start: top.start, end: top.start + 1, open: top.char });
        }
      }
    }
  }
  for (const remaining of stack) {
    issues.push({ start: remaining.start, end: Math.min(remaining.start + 1, textLength), open: remaining.char });
  }
  return issues;
}

function truncateMessage(message: string, max: number): string {
  return message.length > max ? message.slice(0, Math.max(1, max - 1)) + '…' : message;
}

function foundText(err: ParserErrorLike): string {
  const found = err.found;
  const raw = typeof found === 'string' ? found : found && typeof found.text === 'string' ? found.text : '';
  return raw.replace(/\s+/g, ' ').trim();
}

/**
 * Validate SQL text: lexical scan (always), bracket matching, per-statement parser
 * (when the dialect has a parser) and deterministic lint rules.
 */
export function validateSql(text: string, options: ValidationOptions): ValidationResult {
  const started = Date.now();
  const settings = normalizeLintSettings(options.settings);
  const locale = options.locale ?? 'en';
  const dialect = options.dialect;
  const info = DIALECTS[dialect];
  const tier: ValidatorTier = info?.parser?.tier ?? 'lexical';
  const parserAvailable = Boolean(info?.parser && getParser(info.parser.build));

  const empty = (tierValue: ValidatorTier | 'off', skipped?: SkipReason, statements = 0): ValidationResult => ({
    diagnostics: [],
    tier: tierValue,
    statements,
    skipped,
    parserErrors: 0,
    truncated: false,
    durationMs: Date.now() - started,
    parserAvailable,
  });

  if (!settings.enable) return empty('off', 'disabled');
  if (text.trim().length === 0) return empty(tier, undefined, 0);
  if (text.length > settings.maxFileSizeKB * 1024) return empty(tier, 'too-large');
  if (settings.skipTemplates && /\{\{|\{%|\$\{/.test(text)) return empty(tier, 'template');
  if (MYSQL_FAMILY.has(dialect) && /^[ \t]*DELIMITER[ \t]+\S+/im.test(text)) return empty(tier, 'delimiter');

  const lineStarts = computeLineStarts(text);
  const scanResult = scan(text, dialect);
  const { tokens, errors: lexicalErrors } = scanResult;
  const statements = splitStatements(text, dialect);

  const raw: RawDiagnostic[] = [];

  // 1. Lexical errors (unterminated literals / comments)
  const lexicalRanges: { start: number; end: number }[] = [];
  for (const err of lexicalErrors) {
    const pos = offsetToLineCol(lineStarts, err.start);
    lexicalRanges.push({ start: err.start, end: Math.max(err.start, err.end) });
    raw.push({
      start: err.start,
      end: Math.max(err.start, err.end > err.start ? err.end : err.start + 1),
      severity: 'error',
      code: 'syntax.lexical',
      message: truncateMessage(
        t(locale, LEXICAL_MESSAGE_KEY[err.kind], { line: pos.line, col: pos.col }),
        settings.maxMessageLength,
      ),
    });
  }
  const hasLexicalAt = (start: number, end: number) =>
    lexicalErrors.some((e) => e.start >= start && e.start <= end);

  // 2. Bracket balance (later filtered when the parser already reports an error in the statement)
  const bracketIssues = checkBrackets(tokens, text.length);

  // 3. Parser per statement
  const parseRule = ruleSeverity(settings.rules, 'syntax.parse', settings.severity as SeverityName);
  const failedStatements: { start: number; end: number }[] = [];
  let parserErrors = 0;

  if (info?.parser && parseRule) {
    const parser = getParser(info.parser.build);
    if (parser) {
      for (const stmt of statements) {
        if (stmt.text.trim().length === 0) continue;
        if (hasLexicalAt(stmt.start, stmt.end)) continue;
        if (isAllowlisted(stmt.text, dialect)) continue;
        try {
          parser.astify(stmt.text);
        } catch (err) {
          const e = err as ParserErrorLike;
          const startLocal = e?.location?.start?.offset;
          const endLocal = e?.location?.end?.offset;
          let globalStart: number;
          let globalEnd: number;
          if (typeof startLocal === 'number' && Number.isFinite(startLocal)) {
            globalStart = stmt.baseOffset + Math.max(0, startLocal);
            globalEnd =
              typeof endLocal === 'number' && Number.isFinite(endLocal)
                ? stmt.baseOffset + Math.max(startLocal + 1, endLocal)
                : globalStart + 1;
          } else {
            globalStart = stmt.baseOffset;
            globalEnd = Math.max(stmt.baseOffset + 1, stmt.end);
          }
          globalStart = Math.min(Math.max(globalStart, 0), Math.max(0, text.length - 1));
          globalEnd = Math.min(Math.max(globalEnd, globalStart + 1), text.length);

          const found = foundText(e);
          const baseMessage = found
            ? t(locale, 'parse.errorNear', { found: found.length > 40 ? found.slice(0, 40) + '…' : found })
            : t(locale, 'parse.errorEof');
          const severity: Severity = tier === 'full' ? parseRule : capSeverity(parseRule, 'warning');
          raw.push({
            start: globalStart,
            end: globalEnd,
            severity,
            code: 'syntax.parse',
            message: truncateMessage(baseMessage, settings.maxMessageLength),
          });
          failedStatements.push({ start: stmt.baseOffset, end: Math.max(stmt.end, stmt.baseOffset) });
          parserErrors++;
        }
      }
    }
  }

  // 4. Brackets (skip issues that overlap a parse-failed statement or lexical error)
  for (const issue of bracketIssues) {
    const inFailed = failedStatements.some((s) => issue.start >= s.start && issue.start <= s.end);
    const inLexical = lexicalRanges.some((r) => issue.start >= r.start && issue.start <= r.end);
    if (inFailed || inLexical) continue;
    const message = issue.open
      ? t(locale, 'bracket.unclosed', { open: issue.open })
      : t(locale, 'bracket.unexpected', { close: issue.close ?? ')' });
    raw.push({
      start: Math.min(issue.start, Math.max(0, text.length - 1)),
      end: Math.min(Math.max(issue.end, issue.start + 1), text.length),
      severity: 'error',
      code: 'syntax.bracket',
      message: truncateMessage(message, settings.maxMessageLength),
    });
  }

  // 5. Lint rules (skip diagnostics inside statements that already failed to parse)
  const lintDiagnostics = runLinter(text, dialect, tokens, statements, settings, locale);
  for (const d of lintDiagnostics) {
    const inFailed = failedStatements.some((s) => d.start >= s.start && d.start <= s.end);
    if (inFailed) continue;
    raw.push({ ...d, message: truncateMessage(d.message, settings.maxMessageLength) });
  }

  const { diagnostics, truncated } = finalizeDiagnostics(
    text,
    raw,
    settings.ignoreComments,
    settings.maxDiagnostics,
  );

  return {
    diagnostics,
    tier,
    statements: statements.length,
    parserErrors,
    truncated,
    durationMs: Date.now() - started,
    parserAvailable,
  };
}
