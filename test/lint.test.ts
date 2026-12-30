import { describe, expect, it } from 'vitest';
import { validateSql } from '../src/core/lint';
import { computeLineStarts, offsetToLineCol } from '../src/core/linter';

const mysql = { dialect: 'mysql' as const };
const pg = { dialect: 'postgresql' as const };

function lineCol(text: string, offset: number) {
  const pos = offsetToLineCol(computeLineStarts(text), offset);
  return { line: pos.line - 1, char: pos.col - 1 };
}

describe('validateSql - parser routing and location', () => {
  it('validates MySQL syntax and reports syntax.parse errors', () => {
    expect(validateSql('SELECT id FROM t LIMIT 1, 2;', mysql).diagnostics).toEqual([]);
    const sql = 'SELECT id FROM t LIMIT 1, 2;';
    const bad = validateSql(sql, pg).diagnostics;
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatchObject({ code: 'syntax.parse', severity: 'error' });
  });

  it('routes T-SQL, PostgreSQL, MySQL and SQLite syntax correctly', () => {
    expect(validateSql('SELECT TOP 10 [id] FROM [dbo].[t];', { dialect: 'transactsql' }).diagnostics).toEqual([]);
    expect(validateSql('SELECT TOP 10 [id] FROM [dbo].[t];', mysql).diagnostics[0].code).toBe('syntax.parse');
    expect(validateSql('SELECT id::text FROM t WHERE id=$1;', pg).diagnostics).toEqual([]);
    expect(validateSql("INSERT OR REPLACE INTO kv (k, v) VALUES ('a', 'b');", { dialect: 'sqlite' }).diagnostics).toEqual(
      [],
    );
    expect(validateSql('PRAGMA table_info(t);', { dialect: 'sqlite' }).diagnostics).toEqual([]);
    expect(validateSql('SELECT a, ROW_NUMBER() OVER (ORDER BY b) rn FROM t;', { dialect: 'mariadb' }).diagnostics).toEqual(
      [],
    );
    expect(validateSql('SELECT id FROM t FETCH FIRST 10 ROWS ONLY;', { dialect: 'db2' }).diagnostics).toEqual([]);
    expect(validateSql('SELECT approx_distinct(x) FROM t;', { dialect: 'trino' }).diagnostics).toEqual([]);
    expect(validateSql('SELECT a, COUNT(*) FROM t GROUP BY 1;', { dialect: 'bigquery' }).diagnostics).toEqual([]);
  });

  it('treats GENERIC sql as lexical-only (no parser false positives)', () => {
    const r = validateSql('SELECT FROM users;', { dialect: 'sql' });
    expect(r.tier).toBe('lexical');
    expect(r.diagnostics).toEqual([]);
    // but lexical issues are still caught
    expect(validateSql("SELECT 'abc FROM t;", { dialect: 'sql' }).diagnostics[0].code).toBe('syntax.lexical');
  });

  it('caps parser errors at warning for partial-coverage dialects', () => {
    const r = validateSql('SELECT * FROM t WHERE = 1;', { dialect: 'bigquery' });
    expect(r.tier).toBe('partial');
    expect(r.diagnostics).toHaveLength(1);
    expect(r.diagnostics[0]).toMatchObject({ code: 'syntax.parse', severity: 'warning' });
  });

  it('reports accurate positions across multiple statements with leading whitespace', () => {
    const sql = 'SELECT 1;\n  SELECT * FROM t WHERE (a = 1;';
    const diags = validateSql(sql, mysql).diagnostics;
    expect(diags).toHaveLength(1);
    expect(diags[0].code).toBe('syntax.parse');
    const pos = lineCol(sql, diags[0].start);
    expect(pos.line).toBe(1);
    expect(diags[0].start).toBeGreaterThanOrEqual(12);
    expect(diags[0].start).toBeLessThan(sql.length);

    const crlf = sql.replace(/\n/g, '\r\n');
    const crlfDiags = validateSql(crlf, mysql).diagnostics;
    expect(crlfDiags).toHaveLength(1);
    const crlfPos = lineCol(crlf, crlfDiags[0].start);
    expect(crlfPos.line).toBe(1);
    expect(crlfDiags[0].start - crlf.lastIndexOf('\n', crlfDiags[0].start) - 1).toBe(pos.char);
  });

  it('isolates failing statements from valid ones', () => {
    const r = validateSql('SELECT FROM users;\nSELECT 1;', mysql);
    expect(r.diagnostics).toHaveLength(1);
    expect(lineCol('SELECT FROM users;\nSELECT 1;', r.diagnostics[0].start).line).toBe(0);
    expect(r.statements).toBe(2);
  });

  it('does not split on semicolons inside strings / dollar quotes', () => {
    expect(validateSql("SELECT ';' AS x; SELECT 2;", mysql).diagnostics).toEqual([]);
    const r = validateSql(
      'CREATE FUNCTION f() RETURNS int AS $fn$ BEGIN RETURN 1; END; $fn$ LANGUAGE plpgsql;\nSELECT 1;',
      pg,
    );
    expect(r.statements).toBe(2);
  });

  it('skips allowlisted utility statements and T-SQL batches', () => {
    expect(validateSql('DO $$ BEGIN NULL; END $$;', pg).diagnostics).toEqual([]);
    const r = validateSql('SELECT 1\nGO\nBEGIN SELECT 1; SELECT 2; END;\nGO\nCOMMIT;', { dialect: 'transactsql' });
    expect(r.diagnostics).toEqual([]);
    expect(r.statements).toBe(3);
  });

  it('handles unicode offsets and escaped quotes', () => {
    expect(validateSql("SELECT 'it\\'s' AS s;", pg).diagnostics).toEqual([]);
    const sql = "SELECT '😀', a,, b FROM t;";
    const diags = validateSql(sql, mysql).diagnostics;
    expect(diags).toHaveLength(1);
    expect(diags[0].start).toBe(15);
  });
});

describe('validateSql - lexical and bracket checks', () => {
  it('reports unclosed block comment once as syntax.lexical with priority over parser', () => {
    const sql = 'SELECT a FROM t /* unclosed';
    const r = validateSql(sql, mysql);
    expect(r.diagnostics).toHaveLength(1);
    expect(r.diagnostics[0]).toMatchObject({ code: 'syntax.lexical', severity: 'error', start: 16 });
  });

  it('reports unclosed strings with a localizable message', () => {
    const r = validateSql("SELECT 'abc\nFROM t;", { dialect: 'mysql', locale: 'zh' });
    expect(r.diagnostics[0].code).toBe('syntax.lexical');
    expect(r.diagnostics[0].message).toContain('字符串未闭合');
    const en = validateSql("SELECT 'abc\nFROM t;", { dialect: 'mysql', locale: 'en' });
    expect(en.diagnostics[0].message).toContain('Unterminated string literal');
  });

  it('reports unmatched brackets when no parser error exists', () => {
    const r = validateSql('SELECT (1 + 2;', { dialect: 'sql' });
    expect(r.diagnostics.map((d) => d.code)).toEqual(['syntax.bracket']);
    const r2 = validateSql('SELECT 1 + 2);', { dialect: 'sql' });
    expect(r2.diagnostics[0].code).toBe('syntax.bracket');

    // Parser failure suppresses the duplicate bracket diagnostic
    const r3 = validateSql('SELECT (1 + 2;', mysql);
    expect(r3.diagnostics.map((d) => d.code)).toEqual(['syntax.parse']);
  });
});

describe('validateSql - lint rules', () => {
  it('flags UPDATE/DELETE without WHERE as warning, and respects WHERE', () => {
    const bad = validateSql('DELETE FROM users;', mysql).diagnostics;
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatchObject({ code: 'lint.dml-without-where', severity: 'warning' });
    expect(validateSql('DELETE FROM users WHERE id = 1;', mysql).diagnostics).toEqual([]);
    expect(validateSql('UPDATE users SET name = 1;', mysql).diagnostics[0].code).toBe('lint.dml-without-where');
    expect(validateSql('UPDATE users SET name = 1 WHERE id = 1;', mysql).diagnostics).toEqual([]);
    // WHERE only inside a subquery must not count as a top-level WHERE
    expect(validateSql('DELETE FROM users WHERE id IN (SELECT id FROM t WHERE x = 1);', mysql).diagnostics).toEqual([]);
    expect(
      validateSql('UPDATE users SET x = (SELECT max(x) FROM t WHERE y = 1);', mysql).diagnostics[0].code,
    ).toBe('lint.dml-without-where');
  });

  it('flags SELECT * as information but exempts COUNT(*) and honours overrides', () => {
    const star = validateSql('SELECT * FROM t;', mysql).diagnostics;
    expect(star).toEqual([
      expect.objectContaining({ code: 'lint.select-star', severity: 'information' }),
    ]);
    expect(validateSql('SELECT COUNT(*) FROM t;', mysql).diagnostics).toEqual([]);
    expect(validateSql('SELECT a.* FROM t a;', mysql).diagnostics[0].code).toBe('lint.select-star');
    const off = validateSql('SELECT * FROM t;', { ...mysql, settings: { rules: { 'lint.select-star': 'off' } } });
    expect(off.diagnostics).toEqual([]);
  });

  it('ignores SQL text inside comments and string literals', () => {
    expect(validateSql("SELECT '-- not comment' AS s;", mysql).diagnostics).toEqual([]);
    expect(validateSql('-- SELECT * FROM x\nSELECT 1;', mysql).diagnostics).toEqual([]);
    expect(validateSql('/* DELETE FROM users; */ SELECT 1;', mysql).diagnostics).toEqual([]);
  });

  it('supports rules overrides for dml-without-where', () => {
    const off = validateSql('DELETE FROM users;', { ...mysql, settings: { rules: { 'lint.dml-without-where': 'off' } } });
    expect(off.diagnostics).toEqual([]);
    const err = validateSql('DELETE FROM users;', { ...mysql, settings: { rules: { 'lint.dml-without-where': 'error' } } });
    expect(err.diagnostics[0]).toMatchObject({ code: 'lint.dml-without-where', severity: 'error' });
  });

  it('keeps optional rules disabled by default and runs them when enabled', () => {
    expect(validateSql('select * FROM t;', mysql).diagnostics.map((d) => d.code)).not.toContain('lint.keyword-case');
    const kc = validateSql('select * FROM t;', { ...mysql, settings: { rules: { 'lint.keyword-case': 'information' } } });
    expect(kc.diagnostics.map((d) => d.code)).toContain('lint.keyword-case');

    const longLine = 'SELECT a, b FROM t WHERE x = 1 AND y = 2 AND z = 3 AND w = 4 AND v = 5;';
    expect(validateSql(longLine, mysql).diagnostics.map((d) => d.code)).not.toContain('lint.long-line');
    const ll = validateSql(longLine, {
      ...mysql,
      settings: { rules: { 'lint.long-line': 'information' }, longLineLength: 40 },
    });
    expect(ll.diagnostics.map((d) => d.code)).toContain('lint.long-line');

    const ws = validateSql('SELECT 1;   \nSELECT 2;\n', {
      ...mysql,
      settings: { rules: { 'lint.whitespace': 'information' } },
    });
    expect(ws.diagnostics.some((d) => d.code === 'lint.whitespace')).toBe(true);
  });

  it('honours sqlkit-disable-next-line / sqlkit-disable-line suppressions', () => {
    const next = validateSql('-- sqlkit-disable-next-line lint.dml-without-where\nDELETE FROM users;', mysql);
    expect(next.diagnostics).toEqual([]);
    const sameLine = validateSql('DELETE FROM users; -- sqlkit-disable-line', mysql);
    expect(sameLine.diagnostics).toEqual([]);
    const all = validateSql('-- sqlkit-disable-next-line all\nDELETE FROM users;', mysql);
    expect(all.diagnostics).toEqual([]);
  });
});

describe('validateSql - skip conditions and limits', () => {
  it('skips template files, DELIMITER scripts, disabled lint and oversized files', () => {
    const tpl = validateSql('SELECT {{ col }} FROM t;', mysql);
    expect(tpl).toMatchObject({ skipped: 'template', diagnostics: [] });
    const delim = validateSql('DELIMITER //\nCREATE PROCEDURE p() BEGIN SELECT 1; END//', mysql);
    expect(delim).toMatchObject({ skipped: 'delimiter', diagnostics: [] });
    const disabled = validateSql('SELECT FROM users;', { ...mysql, settings: { enable: false } });
    expect(disabled).toMatchObject({ skipped: 'disabled', tier: 'off', diagnostics: [] });
    const big = validateSql('SELECT 1;\n'.repeat(60000), mysql);
    expect(big).toMatchObject({ skipped: 'too-large', diagnostics: [] });
  });

  it('truncates diagnostics at maxDiagnostics and marks truncated', () => {
    const sql = 'SELECT FROM t;\n'.repeat(60);
    const r = validateSql(sql, { ...mysql, settings: { maxDiagnostics: 50 } });
    expect(r.diagnostics).toHaveLength(50);
    expect(r.truncated).toBe(true);
  });

  it('limits message length', () => {
    const r = validateSql("SELECT 'abc", { ...mysql, settings: { maxMessageLength: 40 } });
    expect(r.diagnostics[0].message.length).toBeLessThanOrEqual(40);
  });

  it('does not report diagnostics for dialects with only lexical validation, but still flags unclosed literals', () => {
    const snowflake = validateSql('SELECT a:b::string FROM t QUALIFY row_number() OVER (ORDER BY a) = 1;', {
      dialect: 'snowflake',
    });
    expect(snowflake.tier).toBe('lexical');
    expect(snowflake.diagnostics).toEqual([]);
    expect(validateSql("SELECT 'oops FROM t;", { dialect: 'snowflake' }).diagnostics[0].code).toBe('syntax.lexical');
  });
});
