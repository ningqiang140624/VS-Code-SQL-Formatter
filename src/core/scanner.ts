import type { SqlLanguage } from './dialects';

export type TokenType = 'word' | 'number' | 'string' | 'quotedIdent' | 'comment' | 'param' | 'punct' | 'operator';

export interface Token {
  type: TokenType;
  value: string;
  start: number;
  end: number;
}

export type LexicalErrorKind =
  | 'unterminated-string'
  | 'unterminated-identifier'
  | 'unterminated-comment'
  | 'unterminated-dollar-quote';

export interface LexicalError {
  kind: LexicalErrorKind;
  start: number;
  /** End of the start line (the error span never paints the rest of the file). */
  end: number;
}

export interface ScanResult {
  tokens: Token[];
  errors: LexicalError[];
}

const MYSQL_FAMILY = new Set<SqlLanguage>(['mysql', 'mariadb', 'tidb', 'singlestoredb', 'clickhouse']);
const NESTED_COMMENTS = new Set<SqlLanguage>(['postgresql', 'transactsql']);
const BRACKET_IDENTS = new Set<SqlLanguage>(['transactsql', 'sqlite']);
const DOLLAR_QUOTES = new Set<SqlLanguage>(['postgresql', 'redshift']);

function isWordStart(ch: string): boolean {
  return /[A-Za-z_\u0080-\uffff]/.test(ch);
}

function isWordPart(ch: string): boolean {
  return /[\w$\u0080-\uffff]/.test(ch);
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function lineEndFrom(sql: string, offset: number): number {
  const nl = sql.indexOf('\n', offset);
  return nl === -1 ? sql.length : nl;
}

/**
 * Single pass SQL tokenizer that is tolerant of incomplete / invalid input.
 * It never throws: unterminated constructs are recorded as lexical errors.
 */
export function scan(sql: string, dialect: SqlLanguage): ScanResult {
  const tokens: Token[] = [];
  const errors: LexicalError[] = [];
  const n = sql.length;
  const allowHashComment = MYSQL_FAMILY.has(dialect);
  const allowNestedComment = NESTED_COMMENTS.has(dialect);
  const allowBracketIdent = BRACKET_IDENTS.has(dialect);
  const allowDollarQuote = DOLLAR_QUOTES.has(dialect);

  let i = 0;
  while (i < n) {
    const ch = sql[i];
    const next = sql[i + 1];

    // whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v') {
      i++;
      continue;
    }

    // line comments
    if ((ch === '-' && next === '-') || (allowHashComment && ch === '#')) {
      const start = i;
      const end = lineEndFrom(sql, i);
      tokens.push({ type: 'comment', value: sql.slice(start, end), start, end });
      i = end;
      continue;
    }

    // block comment
    if (ch === '/' && next === '*') {
      const start = i;
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (allowNestedComment && sql[i] === '/' && sql[i + 1] === '*') {
          depth++;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
      const closed = depth === 0;
      const end = closed ? i : lineEndFrom(sql, start);
      tokens.push({ type: 'comment', value: sql.slice(start, i), start, end: i });
      if (!closed) {
        errors.push({ kind: 'unterminated-comment', start, end });
      }
      continue;
    }

    // dollar quoted string: $tag$ ... $tag$
    if (allowDollarQuote && ch === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 64));
      if (m) {
        const start = i;
        const tag = m[0];
        const close = sql.indexOf(tag, i + tag.length);
        if (close === -1) {
          const end = lineEndFrom(sql, start);
          tokens.push({ type: 'string', value: sql.slice(start), start, end: n });
          errors.push({ kind: 'unterminated-dollar-quote', start, end });
          i = n;
        } else {
          const tokenEnd = close + tag.length;
          tokens.push({ type: 'string', value: sql.slice(start, tokenEnd), start, end: tokenEnd });
          i = tokenEnd;
        }
        continue;
      }
    }

    // quoted strings and identifiers
    if (ch === "'" || ch === '"' || ch === '`') {
      const start = i;
      const quote = ch;
      i++;
      let closed = false;
      while (i < n) {
        const c = sql[i];
        if (c === '\\' && i + 1 < n) {
          i += 2;
          continue;
        }
        if (c === quote) {
          if (sql[i + 1] === quote) {
            i += 2;
            continue;
          }
          closed = true;
          i++;
          break;
        }
        i++;
      }
      if (quote === "'") {
        tokens.push({ type: 'string', value: sql.slice(start, i), start, end: i });
      } else {
        tokens.push({ type: 'quotedIdent', value: sql.slice(start, i), start, end: i });
      }
      if (!closed) {
        const end = lineEndFrom(sql, start);
        // Do not treat a quote on the same line after a backslash-escaped newline as closed; report it.
        errors.push({ kind: 'unterminated-string', start, end });
      }
      continue;
    }

    // bracket quoted identifier: [name] (T-SQL / SQLite)
    if (ch === '[' && next === '[') {
      // Not a bracket identifier; fall through to punctuation handling.
    }
    if (allowBracketIdent && ch === '[') {
      const start = i;
      i++;
      let closed = false;
      while (i < n) {
        if (sql[i] === ']') {
          if (sql[i + 1] === ']') {
            i += 2;
            continue;
          }
          closed = true;
          i++;
          break;
        }
        i++;
      }
      tokens.push({ type: 'quotedIdent', value: sql.slice(start, i), start, end: i });
      if (!closed) {
        errors.push({ kind: 'unterminated-identifier', start, end: lineEndFrom(sql, start) });
      }
      continue;
    }

    // numbers
    if (isDigit(ch) || (ch === '.' && isDigit(next ?? ''))) {
      const start = i;
      i++;
      while (i < n && /[0-9A-Za-z_.]/.test(sql[i])) {
        if ((sql[i] === 'e' || sql[i] === 'E') && (sql[i + 1] === '+' || sql[i + 1] === '-')) {
          i += 2;
          continue;
        }
        i++;
      }
      tokens.push({ type: 'number', value: sql.slice(start, i), start, end: i });
      continue;
    }

    // @variable, #temp table
    if ((ch === '@' || ch === '#') && isWordStart(next ?? '')) {
      // @@ is a system variable prefix
      const start = i;
      i++;
      if (ch === '@' && sql[i] === '@') i++;
      while (i < n && isWordPart(sql[i])) i++;
      tokens.push({ type: 'word', value: sql.slice(start, i), start, end: i });
      continue;
    }

    // :name placeholder (not ::)
    if (ch === ':' && next !== ':' && isWordStart(next ?? '')) {
      const start = i;
      i++;
      while (i < n && isWordPart(sql[i])) i++;
      tokens.push({ type: 'param', value: sql.slice(start, i), start, end: i });
      continue;
    }

    // ? placeholder
    if (ch === '?') {
      tokens.push({ type: 'param', value: '?', start: i, end: i + 1 });
      i++;
      continue;
    }

    // $1 placement / $name (when not a dollar quote)
    if (ch === '$' && (isDigit(next ?? '') || isWordStart(next ?? ''))) {
      const start = i;
      i++;
      while (i < n && isWordPart(sql[i])) i++;
      tokens.push({ type: 'param', value: sql.slice(start, i), start, end: i });
      continue;
    }

    // words
    if (isWordStart(ch)) {
      const start = i;
      i++;
      while (i < n && isWordPart(sql[i])) i++;
      tokens.push({ type: 'word', value: sql.slice(start, i), start, end: i });
      continue;
    }

    // punctuation
    if ('(),;.[]'.includes(ch)) {
      tokens.push({ type: 'punct', value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }

    // operators
    if ('+-*/%<>=!~^&|:@#'.includes(ch)) {
      const start = i;
      i++;
      while (i < n && '+-*/%<>=!~^&|:@#'.includes(sql[i])) {
        // Do not swallow comment starts inside an operator run.
        if ((sql[i] === '-' && sql[i + 1] === '-') || (sql[i] === '/' && sql[i + 1] === '*')) break;
        i++;
      }
      tokens.push({ type: 'operator', value: sql.slice(start, i), start, end: i });
      continue;
    }

    // unknown character: single char operator token (keeps the scanner total)
    tokens.push({ type: 'operator', value: ch, start: i, end: i + 1 });
    i++;
  }

  return { tokens, errors };
}

export interface Statement {
  /** Raw offset where the statement (including leading whitespace) starts. */
  start: number;
  /** Offset where the statement text ends, excluding the terminating semicolon / GO. */
  end: number;
  /** start + leading whitespace length; matches sql-formatter/node-sql-parser trimmed text offsets. */
  baseOffset: number;
  /** sql.slice(start, end).trimStart(): leading comments are preserved. */
  text: string;
}

function isTsqlGoLine(sql: string, token: Token): { lineStart: number; nextLineStart: number } | undefined {
  if (token.type !== 'word' || token.value.toUpperCase() !== 'GO') return undefined;
  const lineStart = sql.lastIndexOf('\n', token.start - 1) + 1;
  const before = sql.slice(lineStart, token.start);
  if (!/^[ \t]*$/.test(before)) return undefined;
  const lineEnd = lineEndFrom(sql, token.end);
  const after = sql.slice(token.end, lineEnd);
  if (!/^[ \t]*;?[ \t\r]*$/.test(after)) return undefined;
  const nextLineStart = lineEnd < sql.length ? lineEnd + 1 : sql.length;
  return { lineStart, nextLineStart };
}

/**
 * Split SQL text into statements using a tokenizer (string / comment / dollar-quote aware).
 * T-SQL specific: GO batch separators and BEGIN ... END blocks.
 */
export function splitStatements(sql: string, dialect: SqlLanguage): Statement[] {
  const { tokens } = scan(sql, dialect);
  const tsql = dialect === 'transactsql';
  const statements: Statement[] = [];
  const n = sql.length;

  const pushStatement = (rawStart: number, rawEnd: number) => {
    if (rawEnd <= rawStart) return;
    const raw = sql.slice(rawStart, rawEnd);
    const trimmed = raw.trimStart();
    if (!trimmed) return;
    let hasCode = false;
    for (const t of tokens) {
      if (t.start >= rawStart && t.start < rawEnd) {
        if (t.type === 'comment') continue;
        if (t.type === 'punct' && (t.value === ';' || t.value === '.')) continue;
        hasCode = true;
        break;
      }
    }
    if (!hasCode) return;
    // Trailing whitespace-only content is kept in `text`; the formatter trims it anyway.
    const textEnd = rawEnd;
    const baseOffset = rawStart + (raw.length - trimmed.length);
    statements.push({
      start: rawStart,
      end: textEnd,
      baseOffset,
      text: sql.slice(baseOffset, textEnd),
    });
  };

  let segStart = 0;
  let parenDepth = 0;
  let blockDepth = 0;

  for (let idx = 0; idx < tokens.length; idx++) {
    const t = tokens[idx];
    if (t.start < segStart) continue;
    if (t.type === 'comment') continue;

    if (tsql && t.type === 'word') {
      const up = t.value.toUpperCase();
      const go = isTsqlGoLine(sql, t);
      if (go) {
        pushStatement(segStart, go.lineStart);
        segStart = go.nextLineStart;
        parenDepth = 0;
        blockDepth = 0;
        continue;
      }
      if (up === 'BEGIN' || up === 'CASE') {
        let skipBlock = false;
        if (up === 'BEGIN') {
          let j = idx + 1;
          while (j < tokens.length && tokens[j].type === 'comment') j++;
          const nw = tokens[j];
          if (
            nw &&
            nw.type === 'word' &&
            ['TRAN', 'TRANSACTION', 'DISTRIBUTED', 'DIALOG', 'CONVERSATION'].includes(nw.value.toUpperCase())
          ) {
            skipBlock = true;
          }
        }
        if (!skipBlock) blockDepth++;
      } else if (up === 'END' && blockDepth > 0) {
        blockDepth--;
      }
    }

    if (t.type === 'punct') {
      if (t.value === '(' || t.value === '[') parenDepth++;
      else if ((t.value === ')' || t.value === ']') && parenDepth > 0) parenDepth--;
      else if (t.value === ';' && parenDepth === 0 && blockDepth === 0) {
        pushStatement(segStart, t.start);
        segStart = t.end;
      }
    }
  }
  pushStatement(segStart, n);
  return statements;
}

/** Find the statement containing (or ending at) the given offset. */
export function findStatementAt(statements: Statement[], offset: number): Statement | undefined {
  let candidate: Statement | undefined;
  for (const stmt of statements) {
    if (offset >= stmt.start && offset <= stmt.end + 1) {
      return stmt;
    }
    if (stmt.end < offset) candidate = stmt;
  }
  return candidate;
}
