import { describe, expect, it } from 'vitest';
import { provideCompletions, type CompletionCandidate } from '../src/core/completion';
import type { SqlLanguage } from '../src/core/dialects';
import type { CompletionSettings } from '../src/core/settings';
import { DEFAULT_COMPLETION_SETTINGS, DEFAULT_FORMAT_SETTINGS } from '../src/core/settings';

const FORMAT = {
  keywordCase: DEFAULT_FORMAT_SETTINGS.keywordCase,
  dataTypeCase: DEFAULT_FORMAT_SETTINGS.dataTypeCase,
  functionCase: DEFAULT_FORMAT_SETTINGS.functionCase,
};

function complete(
  textWithCursor: string,
  dialect: SqlLanguage = 'mysql',
  overrides: Partial<CompletionSettings> = {},
  formatOverrides: Partial<typeof FORMAT> = {},
): CompletionCandidate[] | undefined {
  const offset = textWithCursor.indexOf('|');
  if (offset < 0) throw new Error('cursor marker "|" missing');
  const text = textWithCursor.slice(0, offset) + textWithCursor.slice(offset + 1);
  return provideCompletions({
    text,
    offset,
    dialect,
    settings: { ...DEFAULT_COMPLETION_SETTINGS, ...overrides },
    format: { ...FORMAT, ...formatOverrides },
  });
}

function labels(items: CompletionCandidate[] | undefined): string[] {
  return (items ?? []).map((item) => item.label);
}

describe('completion: keywords, snippets and case', () => {
  it('filters keywords by the typed prefix using the format casing', () => {
    const items = complete('SEL|');
    const labelsList = labels(items);
    expect(labelsList).toContain('SELECT');
    expect(labelsList).not.toContain('select');
    expect(items?.find((item) => item.label === 'SELECT')).toMatchObject({ kind: 'keyword', group: 2 });
    // unrelated keywords are filtered out
    expect(labelsList).not.toContain('FROM');
  });

  it('offers dialect-specific keywords', () => {
    expect(labels(complete('SELECT * FROM t QUALI|', 'snowflake'))).toContain('QUALIFY');
    expect(labels(complete('SELECT * FROM t QUALI|', 'mysql'))).not.toContain('QUALIFY');
    expect(labels(complete('SELECT * FROM t PRAG|', 'sqlite'))).toContain('PRAGMA');
  });

  it('follows format case settings and the case override', () => {
    expect(labels(complete('sel|', 'mysql', { caseMode: 'lower' }))).toContain('select');
    expect(
      labels(complete('sel|', 'mysql', {}, { keywordCase: 'lower' })),
    ).toContain('select');
    expect(labels(complete('SEL|', 'mysql', { caseMode: 'upper' }, { keywordCase: 'lower' }))).toContain('SELECT');
    // function names keep their canonical casing when functionCase is preserve
    expect(labels(complete('SELECT toI|', 'clickhouse'))).toContain('toInt64');
    expect(labels(complete('SELECT * FROM t WHERE id IN (1) UNIO|'))).toContain('UNION');
  });

  it('offers snippets with snippet bodies', () => {
    const items = complete('sel|');
    const snippet = items?.find((item) => item.kind === 'snippet');
    expect(snippet).toBeDefined();
    expect(snippet?.snippet).toBe(true);
    expect(snippet?.insertText).toContain('SELECT');
    expect(snippet?.insertText).toContain('${1');
    expect(labels(complete('crea|'))).toEqual(expect.arrayContaining(['CREATE TABLE', 'CREATE VIEW', 'CREATE INDEX']));
  });

  it('orders groups: snippets before keywords, functions and data types', () => {
    const items = complete('S|') ?? [];
    const groups = items.map((item) => item.group);
    expect(groups).toEqual([...groups].sort((a, b) => a - b));
  });

  it('respects feature switches and the enable flag', () => {
    expect(complete('SEL|', 'mysql', { enable: false })).toBeUndefined();
    expect(labels(complete('SEL|', 'mysql', { keywords: false }))).not.toContain('SELECT');
    expect(labels(complete('sel|', 'mysql', { snippets: false })).every((label) => !label.includes('...'))).toBe(true);
    expect(labels(complete('COU|', 'mysql', { functions: false }))).not.toContain('COUNT');
    expect(labels(complete('VARCH|', 'mysql', { dataTypes: false }))).not.toContain('VARCHAR');
    expect(complete('SELECT 1|', 'mysql', { maxFileSizeKB: 0.001 })).toBeUndefined();
  });

  it('filters functions and data types per dialect', () => {
    expect(labels(complete('SELECT IFNU|', 'mysql'))).toContain('IFNULL');
    expect(labels(complete('SELECT JSONB_BUILD_OBJ|', 'postgresql'))).toContain('JSONB_BUILD_OBJECT');
    expect(labels(complete('CREATE TABLE t (id INT, x SERI|', 'postgresql'))).toContain('SERIAL');
  });
});

describe('completion: suppression', () => {
  it('does not complete inside strings, comments or quoted identifiers', () => {
    expect(complete("SELECT 'SEL|")).toBeUndefined();
    expect(complete("SELECT 'abc' || |", 'postgresql')).toBeDefined();
    expect(complete('SELECT /* SEL|')).toBeUndefined();
    expect(complete('SELECT 1 -- SEL|')).toBeUndefined();
    expect(complete('SELECT `na|', 'mysql')).toBeUndefined();
  });

  it('completes after a closed string or comment', () => {
    expect(complete("SELECT 'abc' |")).toBeDefined();
    expect(complete('SELECT /* c */ SEL|')).toBeDefined();
  });
});

describe('completion: document symbols', () => {
  it('suggests tables after FROM / JOIN / INTO / UPDATE', () => {
    const sql = 'CREATE TABLE users (id INT, name VARCHAR(50));\nCREATE TABLE orders (id INT, user_id INT);\nSELECT * FROM us|';
    const items = complete(sql);
    expect(items?.find((item) => item.label === 'users')).toMatchObject({ kind: 'table', group: 0 });
    expect(labels(items)).not.toContain('orders');

    const afterJoin = 'CREATE TABLE users (id INT);\nCREATE TABLE orders (id INT);\nSELECT * FROM users u JOIN ord|';
    expect(labels(complete(afterJoin))).toContain('orders');

    const afterInto = 'CREATE TABLE t (a INT);\nINSERT INTO |';
    expect(labels(complete(afterInto))).toContain('t');

    const afterUpdate = 'CREATE TABLE t (a INT);\nUPDATE |';
    expect(labels(complete(afterUpdate))).toContain('t');
  });

  it('disables symbol suggestions when documentSymbols is off', () => {
    const sql = 'CREATE TABLE users (id INT);\nSELECT * FROM us|';
    const items = complete(sql, 'mysql', { documentSymbols: false });
    expect(labels(items)).not.toContain('users');
  });

  it('collects columns from CREATE TABLE and INSERT column lists', () => {
    const sql =
      'CREATE TABLE users (id INT PRIMARY KEY, name VARCHAR(50), CONSTRAINT uq UNIQUE (name));\n' +
      'INSERT INTO users (email, phone) VALUES (\'a\', \'b\');\nSELECT id, | FROM users';
    const candidates = complete(sql) ?? [];
    const columns = candidates.filter((item) => item.kind === 'column').map((item) => item.label);
    expect(columns).toEqual(expect.arrayContaining(['id', 'name', 'email', 'phone']));
    expect(columns).not.toContain('CONSTRAINT');
    expect(columns).not.toContain('PRIMARY');
    expect(candidates.find((item) => item.label === 'CONSTRAINT')?.kind).toBe('keyword');
  });

  it('completes alias-qualified columns and plain table-qualified columns after a dot', () => {
    const sql =
      'CREATE TABLE users (id INT, name VARCHAR(50));\nSELECT u.| FROM users u';
    expect(labels(complete(sql))).toEqual(['id', 'name']);

    const withAlias = 'CREATE TABLE users (id INT, email TEXT);\nSELECT us.| FROM users AS us';
    expect(labels(complete(withAlias, 'mysql'))).toEqual(['email', 'id']);

    const unknown = 'SELECT x.| FROM somewhere x';
    expect(complete(unknown)).toEqual([]);

    const prefix = 'CREATE TABLE users (id INT, name VARCHAR(50));\nSELECT u.na| FROM users u';
    expect(labels(complete(prefix))).toEqual(['name']);
  });

  it('registers CTEs with their columns and scans tables inside CTE bodies', () => {
    const sql =
      'WITH recent (user_id, total) AS (SELECT user_id, SUM(amount) FROM payments GROUP BY user_id)\n' +
      'SELECT * FROM rec|';
    const items = complete(sql);
    expect(items?.find((item) => item.label === 'recent')).toMatchObject({ kind: 'cte' });
    expect(labels(items)).not.toContain('payments');

    const all = 'WITH recent AS (SELECT user_id FROM payments) SELECT * FROM |';
    expect(labels(complete(all))).toEqual(expect.arrayContaining(['recent', 'payments']));

    const dot = 'WITH recent (user_id) AS (SELECT user_id FROM payments) SELECT r.| FROM recent r';
    expect(labels(complete(dot))).toEqual(['user_id']);
  });

  it('suggests types and constraints inside CREATE TABLE column lists', () => {
    const items = complete('CREATE TABLE t (\n  id VARCH|');
    expect(items?.find((item) => item.label === 'VARCHAR')).toMatchObject({ kind: 'dataType', group: 0 });

    const constraint = complete('CREATE TABLE t (\n  id INT PRI|');
    expect(labels(constraint)).toContain('PRIMARY KEY');
    expect(constraint?.find((item) => item.label === 'PRIMARY KEY')).toMatchObject({ kind: 'keyword', group: 1 });

    // parentheses in a type do not break the context
    const nested = complete('CREATE TABLE t (\n  name VARCHAR(50) NOT |');
    expect(labels(nested)).toContain('NOT NULL');
  });

  it('suggests general columns, tables and aliases while typing in expressions', () => {
    const sql =
      'CREATE TABLE users (id INT, email TEXT);\n' +
      'SELECT * FROM users u WHERE e|';
    const items = complete(sql) ?? [];
    expect(items.find((item) => item.label === 'email')).toMatchObject({ kind: 'column', group: 0 });
    expect(items.find((item) => item.label === 'EXISTS')).toMatchObject({ kind: 'keyword' });
    expect(items.find((item) => item.label === 'EXTRACT')).toMatchObject({ kind: 'function' });

    const aliasSql = 'CREATE TABLE users (id INT, email TEXT);\nSELECT * FROM users usr WHERE us|';
    const aliasItems = complete(aliasSql) ?? [];
    expect(aliasItems.find((item) => item.label === 'usr')).toMatchObject({ kind: 'alias', group: 0 });
    expect(aliasItems.find((item) => item.label === 'users')).toMatchObject({ kind: 'table', group: 0 });

    const dot = 'CREATE TABLE users (id INT, email TEXT);\nSELECT u.e| FROM users u WHERE u.id = 1';
    expect(labels(complete(dot))).toEqual(['email']);
  });

  it('handles mid-word cursors and multiple statements', () => {
    const sql = 'CREATE TABLE t_one (a INT);\nSEL|ECT * FROM t_one';
    expect(labels(complete(sql))).toContain('SELECT');

    const next = 'CREATE TABLE t_one (a INT);\nSELECT * FROM t_o|';
    expect(labels(complete(next))).toContain('t_one');
  });

  it('handles qualified table names and quoted identifiers', () => {
    const sql = 'CREATE TABLE "public"."users" ("id" INT, "name" TEXT);\nSELECT * FROM us|';
    expect(labels(complete(sql, 'postgresql'))).toContain('users');

    const quotedAlias = 'CREATE TABLE "users" ("id" INT, "name" TEXT);\nSELECT "u".| FROM "users" "u"';
    expect(labels(complete(quotedAlias, 'postgresql'))).toEqual(['id', 'name']);
  });
});
