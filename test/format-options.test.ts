import { describe, expect, it } from 'vitest';
import {
  formatDocumentText,
  formatRangeEdit,
  formatStatementEdit,
  normalizeFormatSettings,
} from '../src/core/format';
import {
  DEFAULT_FORMAT_SETTINGS,
  FORMAT_PRESETS,
  type FormatSettings,
} from '../src/core/settings';

const editor = { tabSize: 2, insertSpaces: true };

function fmt(sql: string, patch: Partial<FormatSettings> = {}): string {
  const settings: FormatSettings = { ...DEFAULT_FORMAT_SETTINGS, ...patch };
  return formatDocumentText(sql, settings, editor, 'mysql').text;
}

function expectStable(sql: string, patch: Partial<FormatSettings>): string {
  const once = fmt(sql, patch);
  expect(fmt(once, patch)).toBe(once);
  return once;
}

describe('SQLinForm-style options end to end', () => {
  it('keeps the default output unchanged for representative statements', () => {
    expect(fmt('select a,b from t where x=1 and y=2;')).toBe(
      'SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1\n  AND y = 2;',
    );
    expect(fmt('select case when a = 1 then 2 else 3 end as v from t;')).toBe(
      'SELECT\n  CASE\n    WHEN a = 1 THEN 2\n    ELSE 3\n  END AS v\nFROM\n  t;',
    );
    expect(fmt('select count(a,b) from t where id in (1,2);')).toBe(
      'SELECT\n  count(a, b)\nFROM\n  t\nWHERE\n  id IN (1, 2);',
    );
  });

  it('normalizes and clamps the new settings', () => {
    const n = normalizeFormatSettings({
      conditionBracketStyle: 'bogus' as never,
      bracketSpacing: 'bogus' as never,
      emptyLines: 'bogus' as never,
      caseCompactWidth: 999,
      insertItemsPerLine: 99,
      smallStatementWidth: -5,
      initialIndent: 99,
      stackGroupByList: false,
      newlineAfterFrom: false,
    });
    expect(n.conditionBracketStyle).toBe('auto');
    expect(n.bracketSpacing).toBe('none');
    expect(n.emptyLines).toBe('all');
    expect(n.caseCompactWidth).toBe(200);
    expect(n.insertItemsPerLine).toBe(10);
    expect(n.smallStatementWidth).toBe(0);
    expect(n.initialIndent).toBe(40);
    expect(n.stackGroupByList).toBe(false);
    expect(n.newlineAfterFrom).toBe(false);
    // finalNewline and other enum/boolean fields keep their normalized values.
    expect(n.finalNewline).toBe('preserve');
  });

  it('pulls conditions onto the keyword line with newlineAfter* switches', () => {
    expect(fmt('select a from t where x = 1 and y = 2;', { newlineAfterWhere: false })).toBe(
      'SELECT\n  a\nFROM\n  t\nWHERE x = 1\n  AND y = 2;',
    );
    expect(fmt('select a from t group by a having count(*) > 1;', { newlineAfterHaving: false })).toBe(
      'SELECT\n  a\nFROM\n  t\nGROUP BY\n  a\nHAVING count(*) > 1;',
    );
    expect(fmt('select a from t join u on t.id = u.id;', { newlineAfterFrom: false })).toBe(
      'SELECT\n  a\nFROM t\n  JOIN u ON t.id = u.id;',
    );
  });

  it('collapses stacked GROUP BY / ORDER BY lists when requested', () => {
    const out = fmt('select a, b from t group by a, b order by a desc, b;', {
      stackGroupByList: false,
      stackOrderByList: false,
    });
    expect(out).toContain('GROUP BY a, b');
    expect(out).toContain('ORDER BY a DESC, b;');
  });

  it('inserts blank lines around UNION and indents clause-level logical operators', () => {
    expect(fmt('select a from t where x = 1 union all select b from u;')).not.toContain('\n\nUNION');
    expect(
      fmt('select a from t where x = 1 union all select b from u;', {
        blankLineAroundSetOperators: true,
      }),
    ).toContain('WHERE\n  x = 1\n\nUNION ALL\n\nSELECT');
    expect(
      fmt('select a from t where x = 1 and y = 2;', { indentWhereLogicalOperators: true }),
    ).toBe('SELECT\n  a\nFROM\n  t\nWHERE\n  x = 1\n    AND y = 2;');
  });

  it('aligns or splits JOIN ON conditions', () => {
    const sql = 'select a.id from users a join orders b on a.id = b.user_id and b.status = 1;';
    expect(expectStable(sql, { newlineBeforeJoinOn: true })).toContain(
      '  JOIN orders b\n    ON a.id = b.user_id\n    AND b.status = 1;',
    );
    expect(expectStable(sql, { newlineAfterJoinOn: true })).toContain(
      '  JOIN orders b ON\n    a.id = b.user_id\n    AND b.status = 1;',
    );
    const aligned = expectStable(sql, { alignJoinOnLogicalOperators: true });
    const lines = aligned.split('\n');
    const joinLine = lines.find((l) => l.includes('JOIN orders b ON'))!;
    const andLine = lines.find((l) => l.trimStart().startsWith('AND b.status'))!;
    expect(andLine.indexOf('AND')).toBe(joinLine.indexOf('ON '));
  });

  it('expands boolean grouping brackets with conditionBracketStyle', () => {
    const sql = 'select * from t where a = 1 and (b = 2);';
    expect(expectStable(sql, { conditionBracketStyle: 'expand' })).toBe(
      'SELECT\n  *\nFROM\n  t\nWHERE\n  a = 1\n  AND (\n    b = 2\n  );',
    );
    const stacked = expectStable(sql, { conditionBracketStyle: 'stacked' });
    expect(stacked).toContain('  AND\n');
    expect(stacked).toContain('    (\n');
    // Brackets that are not boolean grouping are untouched.
    expect(fmt('select count(a, b) from t;', { conditionBracketStyle: 'expand' })).toBe(
      'SELECT\n  count(a, b)\nFROM\n  t;',
    );
  });

  it('compacts short CASE expressions and expands CASE branches', () => {
    const sql = 'select case when a = 1 then 2 else 3 end as v from t;';
    expect(fmt(sql, { caseCompactWidth: 40 })).toContain('  CASE WHEN a = 1 THEN 2 ELSE 3 END AS v\n');
    expect(fmt(sql, { caseCompactWidth: 10 })).toContain('  CASE\n    WHEN a = 1 THEN 2');
    expect(
      expectStable(sql, {
        caseWhenNewlineAfter: true,
        caseThenNewlineBefore: true,
        caseThenNewlineAfter: true,
        caseElseNewlineAfter: true,
      }),
    ).toContain('  CASE\n    WHEN\n      a = 1\n    THEN\n      2\n    ELSE\n      3\n  END AS v');
  });

  it('expands INSERT lists and CREATE TABLE columns', () => {
    expect(fmt('insert into t (a, b, c) values (1, 2, 3);', { insertItemsPerLine: 1 })).toBe(
      'INSERT INTO t (\n  a,\n  b,\n  c\n)\nVALUES (\n  1,\n  2,\n  3\n);',
    );
    expect(fmt('insert into t (a, b, c) values (1, 2, 3);', { insertItemsPerLine: 2 })).toBe(
      'INSERT INTO t (\n  a, b,\n  c\n)\nVALUES (\n  1, 2,\n  3\n);',
    );
    expect(
      fmt('create table t (id int primary key, name varchar(20) not null);', {
        expandCreateTable: true,
      }),
    ).toBe('CREATE TABLE t (\n  id INT PRIMARY KEY,\n  name VARCHAR(20) NOT NULL\n);');
  });

  it('breaks the OVER bracket and indents the window definition', () => {
    expect(
      expectStable('select row_number() over (partition by a order by b desc) as rn from t;', {
        overBracketNewlineBefore: true,
      }),
    ).toBe(
      'SELECT\n  row_number() OVER\n    (\n      PARTITION BY\n        a\n      ORDER BY\n        b DESC\n    ) AS rn\nFROM\n  t;',
    );
  });

  it('applies bracket spacing, operator alignment and concat newlines', () => {
    expect(
      fmt('select count(a,b), coalesce(x,y,z) from t where id in (1,2,3);', {
        bracketSpacing: 'oneInside',
      }),
    ).toBe('SELECT\n  count( a, b ),\n  coalesce( x, y, z )\nFROM\n  t\nWHERE\n  id IN ( 1, 2, 3 );');
    const sql = 'select a + b as x, ccc - d as y, eeeee * f as z from t;';
    expect(fmt(sql, { alignOperators: true })).toContain('  a     + b AS x,\n  ccc   - d AS y,\n  eeeee * f AS z');
    expect(fmt('select a || b as x, ccc || ddd as y from t;', { alignConcat: true })).toContain(
      '  a   || b AS x,\n  ccc || ddd AS y',
    );
    expect(fmt('select a || b as x from t;', { newlineBeforeConcat: true })).toContain(
      '  a\n    || b AS x',
    );
    expect(fmt('select a || b as x from t;', { newlineAfterConcat: true })).toContain(
      '  a ||\n    b AS x',
    );
  });

  it('collapses simple statements and adjusts blank lines', () => {
    expect(fmt('select 1;', { smallStatementWidth: 20 })).toBe('SELECT 1;');
    expect(fmt('select 1;', { smallStatementWidth: 5 })).toBe('SELECT\n  1;');
    expect(fmt('select 1; select 2;', { linesBetweenQueries: 0, doubleNewlineAfterSemicolon: true })).toBe(
      'SELECT\n  1;\n\nSELECT\n  2;',
    );
    expect(fmt('select 1; select 2;', { linesBetweenQueries: 1, emptyLines: 'none' })).toBe(
      'SELECT\n  1;\nSELECT\n  2;',
    );
  });

  it('moves block comments onto their own line', () => {
    expect(fmt('select a from t /* trailing */ where x = 1;', { blockCommentNewline: true })).toContain(
      '  t\n  /* trailing */\nWHERE',
    );
    expect(fmt('select /*+ INDEX(t idx) */ a from t;', { blockCommentNewline: true })).toContain(
      '/*+ INDEX(t idx) */',
    );
  });

  it('converts line comments to block comments in one stable pass', () => {
    const out = expectStable('-- header\nselect a, -- note\n b from t;', { convertLineComments: true });
    expect(out).toBe('/* header */\nSELECT\n  a,\n  /* note */\n  b\nFROM\n  t;');
    // Directives are protected and stay line comments.
    const protectedOut = fmt('-- sql-formatter: off\nselect a,b from t;\n-- sql-formatter: on', {
      convertLineComments: true,
    });
    expect(protectedOut).toContain('-- sql-formatter: off');
    expect(protectedOut).toContain('-- sql-formatter: on');
  });

  it('shifts the whole document with initialIndent / keepFirstLineIndent', () => {
    expect(expectStable('select a,b from t;', { initialIndent: 4 })).toBe(
      '    SELECT\n      a,\n      b\n    FROM\n      t;',
    );
    expect(expectStable('    select a,b from t;', { keepFirstLineIndent: true })).toBe(
      '    SELECT\n      a,\n      b\n    FROM\n      t;',
    );
    // Selection/statement formatting already carries base indentation and must not add the shift.
    const stmtEdit = formatStatementEdit('select a,b from t;', 3, {
      ...DEFAULT_FORMAT_SETTINGS,
      initialIndent: 4,
    }, editor, 'mysql');
    expect(stmtEdit?.newText.startsWith('SELECT')).toBe(true);
    const rangeEdit = formatRangeEdit('select a,b from t;', 0, 17, {
      ...DEFAULT_FORMAT_SETTINGS,
      initialIndent: 4,
    }, editor, 'mysql');
    expect(rangeEdit?.newText.startsWith('SELECT')).toBe(true);
  });

  it('keeps spaces inside expanded CREATE TABLE constraints at wide expressionWidth', () => {
    const ddl =
      'create table `r_a_p` (`id` bigint not null, key `idx_perm_role` (`perm_sign`, `role_id`), constraint `fk_rap_role` foreign key (`role_id`) references `role` (`id`) on update cascade on delete restrict);';
    const patch = { expandCreateTable: true, expressionWidth: 400 };
    expect(expectStable(ddl, patch)).toBe(
      [
        'CREATE TABLE `r_a_p` (',
        '  `id` BIGINT NOT NULL,',
        '  KEY `idx_perm_role` (`perm_sign`, `role_id`),',
        '  CONSTRAINT `fk_rap_role` FOREIGN KEY (`role_id`) REFERENCES `role` (`id`) ON UPDATE CASCADE ON DELETE RESTRICT',
        ');',
      ].join('\n'),
    );
  });

  it('expands CREATE TABLE with inline block comments and preserves literal spacing', () => {
    const ddl = "create table t (id int /* pk */, name varchar(20) default 'a  b');";
    expect(expectStable(ddl, { expandCreateTable: true, expressionWidth: 400 })).toBe(
      [
        'CREATE TABLE t (',
        '  id INT /* pk */,',
        "  name VARCHAR(20) default 'a  b'",
        ');',
      ].join('\n'),
    );
  });

  it('collapses single-row INSERT statements when singleLineInsert is enabled', () => {
    const sql = "insert ignore into `plate` (`id`, `name`, `desc`) values (1, '通用', '通用板块,可删除');";
    expect(
      expectStable(sql, { singleLineInsert: true, expressionWidth: 400 }),
    ).toBe("INSERT IGNORE INTO `plate` (`id`, `name`, `desc`) VALUES (1, '通用', '通用板块,可删除');");
    expect(fmt(sql, { expressionWidth: 400 })).toBe(
      "INSERT IGNORE INTO\n  `plate` (`id`, `name`, `desc`)\nVALUES\n  (1, '通用', '通用板块,可删除');",
    );
    // Conservative skips: multiple tuples, INSERT ... SELECT, and comments.
    const multi = "insert into t (a, b) values (1, 'x'), (2, 'y');";
    expect(fmt(multi, { singleLineInsert: true })).toBe(
      fmt(multi, { singleLineInsert: false }),
    );
    const select = 'insert into t (a) select x from u;';
    expect(fmt(select, { singleLineInsert: true })).toBe(fmt(select, { singleLineInsert: false }));
    const comment = 'insert into t (a) values /* c */ (1);';
    expect(fmt(comment, { singleLineInsert: true })).toBe(fmt(comment, { singleLineInsert: false }));
    // Takes precedence over insertItemsPerLine and keeps strings untouched.
    expect(
      fmt("insert into t (a, b) values (1, 'x  y');", { singleLineInsert: true, insertItemsPerLine: 2 }),
    ).toBe("INSERT INTO t (a, b) VALUES (1, 'x  y');");
  });

  it('ignores structural options under tabular styles', () => {
    const sql = 'select count(a,b) from t where a = 1 and (b = 2);';
    const base = fmt(sql, { indentStyle: 'tabularLeft' });
    expect(fmt(sql, { indentStyle: 'tabularLeft', insertItemsPerLine: 1 })).toBe(base);
    expect(fmt(sql, { indentStyle: 'tabularLeft', caseCompactWidth: 40 })).toBe(base);
    expect(fmt(sql, { indentStyle: 'tabularLeft', conditionBracketStyle: 'expand' })).toBe(base);
    expect(fmt(sql, { indentStyle: 'tabularLeft', indentWhereLogicalOperators: true })).toBe(base);
  });

  it('resets the new style options in every formatting preset', () => {
    for (const preset of Object.values(FORMAT_PRESETS)) {
      expect(preset.values.blankLineAroundSetOperators).toBe(false);
      expect(preset.values.stackGroupByList).toBe(true);
      expect(preset.values.stackOrderByList).toBe(true);
      expect(preset.values.newlineAfterFrom).toBe(true);
      expect(preset.values.newlineAfterWhere).toBe(true);
      expect(preset.values.newlineAfterHaving).toBe(true);
      expect(preset.values.indentWhereLogicalOperators).toBe(false);
      expect(preset.values.indentHavingLogicalOperators).toBe(false);
      expect(preset.values.indentJoinOnLogicalOperators).toBe(false);
      expect(preset.values.newlineBeforeJoinOn).toBe(false);
      expect(preset.values.newlineAfterJoinOn).toBe(false);
      expect(preset.values.alignJoinOnLogicalOperators).toBe(false);
      expect(preset.values.conditionBracketStyle).toBe('auto');
      expect(preset.values.caseCompactWidth).toBe(0);
      expect(preset.values.caseWhenNewlineAfter).toBe(false);
      expect(preset.values.caseThenNewlineBefore).toBe(false);
      expect(preset.values.caseThenNewlineAfter).toBe(false);
      expect(preset.values.caseElseNewlineAfter).toBe(false);
      expect(preset.values.caseKeywordNewline).toBe(false);
      expect(preset.values.insertItemsPerLine).toBe(0);
      expect(preset.values.singleLineInsert).toBe(false);
      expect(preset.values.expandCreateTable).toBe(false);
      expect(preset.values.overBracketNewlineBefore).toBe(false);
      expect(preset.values.bracketSpacing).toBe('none');
      expect(preset.values.emptyLines).toBe('all');
      expect(preset.values.smallStatementWidth).toBe(0);
      expect(preset.values.doubleNewlineAfterSemicolon).toBe(false);
      expect(preset.values.alignOperators).toBe(false);
      expect(preset.values.alignConcat).toBe(false);
      expect(preset.values.newlineBeforeConcat).toBe(false);
      expect(preset.values.newlineAfterConcat).toBe(false);
      expect(preset.values.blockCommentNewline).toBe(false);
      expect(preset.values.convertLineComments).toBe(false);
      expect(preset.values.initialIndent).toBe(0);
      expect(preset.values.keepFirstLineIndent).toBe(false);
    }
  });

  it('is idempotent for a combined style profile', () => {
    const sql =
      'select a.id, b.name as n from users a join orders b on a.id = b.user_id and b.status = 1 where a.age >= 18 group by a.id, b.name order by a.id;';
    expectStable(sql, {
      indentWhereLogicalOperators: true,
      indentJoinOnLogicalOperators: true,
      alignAliases: true,
      alignEquals: true,
      bracketSpacing: 'oneInside',
      commaStyle: 'leading',
      commasPerLine: 2,
      emptyLines: 'one',
    });
  });
});
