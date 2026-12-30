import { describe, expect, it } from 'vitest';
import { findStatementAt, scan, splitStatements } from '../src/core/scanner';

describe('scan', () => {
  it('tokenizes words, strings, quoted identifiers, comments and params', () => {
    const { tokens, errors } = scan("SELECT `a`, 'it''s', :name, $1, @p FROM t -- c\n/* b */", 'mysql');
    expect(errors).toEqual([]);
    expect(tokens.some((t) => t.type === 'quotedIdent' && t.value === '`a`')).toBe(true);
    expect(tokens.some((t) => t.type === 'string' && t.value === "'it''s'")).toBe(true);
    expect(tokens.some((t) => t.type === 'param' && t.value === ':name')).toBe(true);
    expect(tokens.some((t) => t.type === 'param' && t.value === '$1')).toBe(true);
    expect(tokens.some((t) => t.type === 'word' && t.value === '@p')).toBe(true);
    expect(tokens.filter((t) => t.type === 'comment')).toHaveLength(2);
  });

  it('reports unterminated string and block comment with start line end', () => {
    const str = scan("SELECT 'abc\nFROM t", 'mysql');
    expect(str.errors).toEqual([{ kind: 'unterminated-string', start: 7, end: 11 }]);

    const comment = scan('SELECT 1 /* oops\nSELECT 2', 'mysql');
    expect(comment.errors[0]).toMatchObject({ kind: 'unterminated-comment', start: 9, end: 16 });
  });

  it('handles nested comments in PostgreSQL and dollar quotes', () => {
    const nested = scan('SELECT /* a /* b */ c */ 1', 'postgresql');
    expect(nested.errors).toEqual([]);
    const dollar = scan('SELECT $$a;b$$, $tag$x;y$tag$', 'postgresql');
    expect(dollar.errors).toEqual([]);
    const unclosed = scan('SELECT $$abc\nFROM t', 'postgresql');
    expect(unclosed.errors[0]).toMatchObject({ kind: 'unterminated-dollar-quote', start: 7 });
  });

  it('treats backslash-escaped quotes as escaped in every dialect', () => {
    expect(scan("SELECT 'it\\'s' AS s;", 'postgresql').errors).toEqual([]);
  });
});

describe('splitStatements', () => {
  it('splits on top-level semicolons and drops empty / comment-only segments', () => {
    const statements = splitStatements('SELECT 1; SELECT 2;; -- tail\n/* only comment */', 'mysql');
    expect(statements.map((s) => s.text)).toEqual(['SELECT 1', 'SELECT 2']);
    const second = statements[1];
    expect(second.text).toBe('SELECT 2');
    expect(second.baseOffset).toBe('SELECT 1; '.length);
  });

  it('ignores semicolons inside strings, comments and dollar quotes', () => {
    expect(splitStatements("SELECT ';' AS x; SELECT 2;", 'mysql')).toHaveLength(2);
    expect(splitStatements('-- a; b\nSELECT 1; /* c; d */ SELECT 2;', 'mysql')).toHaveLength(2);
    const pg = splitStatements(
      'CREATE FUNCTION f() RETURNS int AS $fn$ BEGIN RETURN 1; END; $fn$ LANGUAGE plpgsql;\nSELECT 1;',
      'postgresql',
    );
    expect(pg).toHaveLength(2);
    expect(pg[0].text.startsWith('CREATE FUNCTION')).toBe(true);
  });

  it('keeps T-SQL BEGIN...END blocks together and handles GO batches', () => {
    const statements = splitStatements('SELECT 1\nGO\nBEGIN SELECT 1; SELECT 2; END;\nGO\nCOMMIT;', 'transactsql');
    expect(statements.map((s) => s.text.trim())).toEqual(['SELECT 1', 'BEGIN SELECT 1; SELECT 2; END', 'COMMIT']);
  });

  it('computes baseOffset for statements with leading whitespace', () => {
    const text = 'SELECT 1;\n  SELECT a,, b FROM t;';
    const statements = splitStatements(text, 'mysql');
    expect(statements[1].start).toBe(9);
    expect(statements[1].baseOffset).toBe(12);
    expect(statements[1].text).toBe('SELECT a,, b FROM t');
    expect(text.slice(statements[1].baseOffset, statements[1].end)).toBe(statements[1].text);
  });

  it('finds the statement at a cursor offset', () => {
    const statements = splitStatements('SELECT 1;\nSELECT 2;', 'mysql');
    expect(findStatementAt(statements, 3)?.text).toBe('SELECT 1');
    expect(findStatementAt(statements, 20)?.text).toBe('SELECT 2');
  });
});
