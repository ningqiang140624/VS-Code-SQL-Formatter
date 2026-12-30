import { describe, expect, it } from 'vitest';
import {
  detectDialect,
  detectDialectFromContent,
  DIALECTS,
  isSqlLanguage,
  normalizeDialectSetting,
  SQL_LANGUAGES,
  sqlLanguageFromFileName,
  sqlLanguageFromLanguageId,
} from '../src/core/dialects';

describe('dialect metadata', () => {
  it('contains 20 dialects and full/partial/lexical validation tiers', () => {
    expect(SQL_LANGUAGES).toHaveLength(20);
    expect(SQL_LANGUAGES).toContain('sql');
    expect(SQL_LANGUAGES).toContain('clickhouse');
    expect(DIALECTS.mysql.parser).toEqual({ build: 'mysql', tier: 'full' });
    expect(DIALECTS.postgresql.parser).toEqual({ build: 'postgresql', tier: 'full' });
    expect(DIALECTS.sql.parser).toBeUndefined();
    expect(DIALECTS.bigquery.parser?.tier).toBe('partial');
    expect(DIALECTS.snowflake.parser).toBeUndefined();
  });

  it('normalizes invalid dialect settings to auto', () => {
    expect(normalizeDialectSetting('mysql')).toBe('mysql');
    expect(normalizeDialectSetting('tsql')).toBe('transactsql');
    expect(normalizeDialectSetting('bogus')).toBe('auto');
    expect(normalizeDialectSetting(undefined)).toBe('auto');
    expect(isSqlLanguage('postgresql')).toBe(true);
    expect(isSqlLanguage('pgsql')).toBe(false);
  });
});

describe('language id / file name mapping', () => {
  it('maps common editor language ids', () => {
    expect(sqlLanguageFromLanguageId('pgsql')).toBe('postgresql');
    expect(sqlLanguageFromLanguageId('postgres')).toBe('postgresql');
    expect(sqlLanguageFromLanguageId('mssql')).toBe('transactsql');
    expect(sqlLanguageFromLanguageId('plsql')).toBe('plsql');
    expect(sqlLanguageFromLanguageId('sql')).toBeUndefined();
  });

  it('maps file extensions', () => {
    expect(sqlLanguageFromFileName('C:\\queries\\report.pgsql')).toBe('postgresql');
    expect(sqlLanguageFromFileName('schema.pkb')).toBe('plsql');
    expect(sqlLanguageFromFileName('plain.sql')).toBe('sql');
    expect(sqlLanguageFromFileName('noext')).toBeUndefined();
  });
});

describe('content hints', () => {
  it('detects T-SQL from bracketed identifiers and GO', () => {
    expect(detectDialectFromContent('SELECT TOP 10 [id] FROM [dbo].[users]')?.language).toBe('transactsql');
    expect(detectDialectFromContent('SELECT 1\nGO\nSELECT 2')?.language).toBe('transactsql');
  });

  it('detects PostgreSQL, MySQL, SQLite and BigQuery signals', () => {
    expect(detectDialectFromContent('SELECT id::text FROM t WHERE id = $1')?.language).toBe('postgresql');
    expect(detectDialectFromContent('SELECT `id` FROM `t` LIMIT 10')?.language).toBe('mysql');
    expect(detectDialectFromContent('PRAGMA table_info(t)')?.language).toBe('sqlite');
    expect(detectDialectFromContent('SELECT * FROM UNNEST([1,2]) AS x')?.language).toBe('bigquery');
  });

  it('does not guess for plain SQL and ignores hints inside strings/comments', () => {
    expect(detectDialectFromContent('SELECT id, name FROM users WHERE id = 1')).toBeUndefined();
    expect(detectDialectFromContent("SELECT '`not_an_ident`' AS s FROM t")).toBeUndefined();
    expect(detectDialectFromContent('-- [id] looks like tsql\nSELECT 1')).toBeUndefined();
  });
});

describe('detectDialect precedence', () => {
  const base = { configured: 'auto', languageId: 'sql', fileName: 'query.sql', text: '', autoDetect: true };

  it('explicit setting wins over everything', () => {
    const d = detectDialect({ ...base, configured: 'snowflake', languageId: 'pgsql', text: 'PRAGMA x;' });
    expect(d).toMatchObject({ language: 'snowflake', source: 'setting' });
  });

  it('language id beats content', () => {
    const d = detectDialect({ ...base, languageId: 'pgsql', text: 'SELECT `x` FROM `t`' });
    expect(d).toMatchObject({ language: 'postgresql', source: 'languageId' });
  });

  it('file extension then content, finally generic sql', () => {
    expect(detectDialect({ ...base, fileName: 'q.tsql' }).language).toBe('transactsql');
    const content = detectDialect({ ...base, text: 'SELECT a::int FROM t' });
    expect(content).toMatchObject({ language: 'postgresql', source: 'content' });
    expect(detectDialect(base)).toMatchObject({ language: 'sql', source: 'fallback' });
    expect(detectDialect({ ...base, fileName: 'query.txt' })).toMatchObject({ language: 'sql', source: 'fallback' });
    expect(detectDialect({ ...base, fileName: 'query.txt', autoDetect: false, text: 'SELECT a::int FROM t' })).toMatchObject({
      language: 'sql',
      source: 'fallback',
    });
  });
});
