import { describe, expect, it } from 'vitest';
import { formatDocumentText, normalizeFormatSettings } from '../src/core/format';
import { DEFAULT_FORMAT_SETTINGS, FORMAT_PRESETS, type FormatSettings } from '../src/core/settings';

const editor = { tabSize: 2, insertSpaces: true };

function settings(overrides: Partial<FormatSettings> = {}): FormatSettings {
  return { ...DEFAULT_FORMAT_SETTINGS, ...overrides };
}

function fmt(sql: string, overrides: Partial<FormatSettings> = {}, dialect: 'mysql' | 'sql' | 'transactsql' = 'mysql'): string {
  return formatDocumentText(sql, settings(overrides), editor, dialect).text;
}

describe('format settings normalization (SQLinForm-style options)', () => {
  it('falls back to defaults for invalid enum values', () => {
    const s = normalizeFormatSettings({
      indentStyle: 'bogus' as never,
      commaStyle: 'middle' as never,
      commaSpacing: 'weird' as never,
      finalNewline: 'sometimes' as never,
    });
    expect(s.indentStyle).toBe('standard');
    expect(s.commaStyle).toBe('trailing');
    expect(s.commaSpacing).toBe('after');
    expect(s.finalNewline).toBe('preserve');
  });

  it('clamps numeric options and sanitizes word lists and directive texts', () => {
    const s = normalizeFormatSettings({
      commasPerLine: 99,
      aliasPosition: -5,
      customKeywords: [' Qualify ', 'qualify', '', 42 as never, 'CONNECT'],
      customFunctions: 'not-an-array' as never,
      noFormatStart: '   ',
      noFormatEnd: '  FORMAT_ON  ',
    });
    expect(s.commasPerLine).toBe(10);
    expect(s.aliasPosition).toBe(0);
    expect(s.customKeywords).toEqual(['Qualify', 'CONNECT']);
    expect(s.customFunctions).toEqual([]);
    expect(s.noFormatStart).toBe(DEFAULT_FORMAT_SETTINGS.noFormatStart);
    expect(s.noFormatEnd).toBe('FORMAT_ON');
  });

  it('keeps every preset complete for the new style options', () => {
    for (const [id, preset] of Object.entries(FORMAT_PRESETS)) {
      expect(preset.values, id).toMatchObject({
        indentStyle: expect.any(String),
        commaStyle: expect.any(String),
        commasPerLine: expect.any(Number),
        commaSpacing: expect.any(String),
        alignAliases: expect.any(Boolean),
        alignEquals: expect.any(Boolean),
        alignComments: expect.any(Boolean),
        alignCommas: expect.any(Boolean),
        finalNewline: expect.any(String),
      });
    }
    expect(FORMAT_PRESETS.tabular.values.indentStyle).toBe('tabularLeft');
    expect(FORMAT_PRESETS.leadingComma.values.commaStyle).toBe('leading');
    expect(FORMAT_PRESETS.aligned.values).toMatchObject({ alignAliases: true, alignEquals: true, alignCommas: true });
  });
});

describe('indentStyle (SQLinForm keyword alignment)', () => {
  it('supports tabularLeft and tabularRight keyword columns', () => {
    const sql = 'select a, b from t where x = 1 and y = 2;';
    expect(fmt(sql, { indentStyle: 'tabularLeft' })).toBe(
      ['SELECT    a,', '          b', 'FROM      t', 'WHERE     x = 1', 'AND       y = 2;'].join('\n'),
    );
    expect(fmt(sql, { indentStyle: 'tabularRight' })).toBe(
      ['   SELECT a,', '          b', '     FROM t', '    WHERE x = 1', '      AND y = 2;'].join('\n'),
    );
  });

  it('defaults to standard and keeps default output unchanged', () => {
    const sql = 'select a,b from t where x=1 and y=2';
    expect(fmt(sql)).toBe('SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1\n  AND y = 2');
  });
});

describe('indentLogicalOperators', () => {
  it('indents AND / OR lines one extra level in standard style', () => {
    const sql = 'select a from t join u on t.id = u.id and u.x = 1 where t.y = 2 and t.z = 3;';
    expect(fmt(sql, { indentLogicalOperators: true })).toBe(
      [
        'SELECT',
        '  a',
        'FROM',
        '  t',
        '  JOIN u ON t.id = u.id',
        '    AND u.x = 1',
        'WHERE',
        '  t.y = 2',
        '    AND t.z = 3;',
      ].join('\n'),
    );
  });

  it('is ignored by tabular styles', () => {
    const sql = 'select a from t where x = 1 and y = 2;';
    expect(fmt(sql, { indentLogicalOperators: true, indentStyle: 'tabularLeft' })).toBe(
      fmt(sql, { indentStyle: 'tabularLeft' }),
    );
  });
});

describe('commaStyle and commasPerLine', () => {
  it('moves commas to the start of continuation lines in leading mode', () => {
    expect(fmt('select a, b, c from t;', { commaStyle: 'leading' })).toBe(
      ['SELECT', '  a', '  , b', '  , c', 'FROM', '  t;'].join('\n'),
    );
  });

  it('keeps trailing comments attached while moving commas', () => {
    const sql = 'select a, b, -- first comment\n c from t;';
    expect(fmt(sql, { commaStyle: 'leading' })).toBe(
      ['SELECT', '  a', '  , b -- first comment', '  , c', 'FROM', '  t;'].join('\n'),
    );
  });

  it('aligns AS aliases correctly after leading commas are inserted', () => {
    const sql = 'select a as x, bbbb as yy, c as z from t;';
    expect(fmt(sql, { commaStyle: 'leading', alignAliases: true })).toBe(
      ['SELECT', '  a      AS x', '  , bbbb AS yy', '  , c    AS z', 'FROM', '  t;'].join('\n'),
    );
  });

  it('merges comma-separated list lines with commasPerLine', () => {
    expect(fmt('select a, b, c, d, e from t;', { commasPerLine: 2 })).toBe(
      ['SELECT', '  a, b,', '  c, d,', '  e', 'FROM', '  t;'].join('\n'),
    );
    expect(fmt('select a, b, c, d, e from t;', { commasPerLine: 3 })).toBe(
      ['SELECT', '  a, b, c,', '  d, e', 'FROM', '  t;'].join('\n'),
    );
  });

  it('does not merge when commaStyle is leading or style is tabular', () => {
    const leading = fmt('select a, b, c from t;', { commaStyle: 'leading', commasPerLine: 3 });
    expect(leading).toBe(fmt('select a, b, c from t;', { commaStyle: 'leading' }));
    const tabular = fmt('select a, b, c from t;', { indentStyle: 'tabularLeft', commasPerLine: 3 });
    expect(tabular).toBe(fmt('select a, b, c from t;', { indentStyle: 'tabularLeft' }));
  });
});

describe('commaSpacing', () => {
  const sql = 'select count(a,b), coalesce(x,y,z) from t where id in (1,2,3);';

  it('supports after (default), none, before and around', () => {
    expect(fmt(sql, { commaSpacing: 'none' })).toBe(
      ['SELECT', '  count(a,b),', '  coalesce(x,y,z)', 'FROM', '  t', 'WHERE', '  id IN (1,2,3);'].join('\n'),
    );
    expect(fmt(sql, { commaSpacing: 'before' })).toBe(
      ['SELECT', '  count(a ,b) ,', '  coalesce(x ,y ,z)', 'FROM', '  t', 'WHERE', '  id IN (1 ,2 ,3);'].join('\n'),
    );
    expect(fmt(sql, { commaSpacing: 'around' })).toBe(
      [
        'SELECT',
        '  count(a , b) ,',
        '  coalesce(x , y , z)',
        'FROM',
        '  t',
        'WHERE',
        '  id IN (1 , 2 , 3);',
      ].join('\n'),
    );
    expect(fmt(sql)).toBe(
      ['SELECT', '  count(a, b),', '  coalesce(x, y, z)', 'FROM', '  t', 'WHERE', '  id IN (1, 2, 3);'].join('\n'),
    );
  });
});

describe('alignment options', () => {
  it('aligns AS aliases dynamically and at a fixed column', () => {
    const sql = 'select a as x, bbbbb as yy, count(*) as c from t;';
    expect(fmt(sql, { alignAliases: true })).toBe(
      ['SELECT', '  a        AS x,', '  bbbbb    AS yy,', '  count(*) AS c', 'FROM', '  t;'].join('\n'),
    );
    expect(fmt('select a as x, bbbbbb as y from t', { alignAliases: true, aliasPosition: 15 })).toBe(
      ['SELECT', '  a           AS x,', '  bbbbbb      AS y', 'FROM', '  t'].join('\n'),
    );
  });

  it('does not align CAST inner AS and falls back to one space when aliasPosition is too small', () => {
    const sql = 'select cast(x as int) as a, yyyyy as b from t;';
    expect(fmt(sql, { alignAliases: true })).toBe(
      ['SELECT', '  cast(x AS INT) AS a,', '  yyyyy          AS b', 'FROM', '  t;'].join('\n'),
    );
    expect(fmt('select a as x, b as y from t', { alignAliases: true, aliasPosition: 2 })).toContain('  a AS x,');
  });

  it('aligns comparison operators in consecutive lines at the same nesting level', () => {
    const sql = 'select * from t where a = 1 and bbb >= 2;';
    expect(fmt(sql, { alignEquals: true })).toBe(
      ['SELECT', '  *', 'FROM', '  t', 'WHERE', '  a       = 1', '  AND bbb >= 2;'].join('\n'),
    );
    const nested = 'select * from t where a = 1 and (bbb = 2 or c = 3);';
    const out = fmt(nested, { alignEquals: true });
    expect(out).toContain('  AND (\n    bbb  = 2\n    OR c = 3\n  );');
  });

  it('aligns trailing line comments', () => {
    const sql = 'select a as x, -- alpha\nbbb as yy, -- b\ncedar as z -- c\nfrom t;';
    expect(fmt(sql, { alignComments: true })).toBe(
      [
        'SELECT',
        '  a AS x,    -- alpha',
        '  bbb AS yy, -- b',
        '  cedar AS z -- c',
        'FROM',
        '  t;',
      ].join('\n'),
    );
  });

  it('aligns trailing commas and can be combined with alias alignment', () => {
    expect(fmt('select a, bbb, cc, d from t;', { alignCommas: true })).toBe(
      ['SELECT', '  a  ,', '  bbb,', '  cc ,', '  d', 'FROM', '  t;'].join('\n'),
    );
    expect(fmt('select a, b as bee, count(*) as cnt from t;', { alignAliases: true, alignCommas: true })).toBe(
      [
        'SELECT',
        '  a              ,',
        '  b        AS bee,',
        '  count(*) AS cnt',
        'FROM',
        '  t;',
      ].join('\n'),
    );
  });

  it('aligns aliases, commas and comments in tabular style', () => {
    const sql = 'select a as x, bbbb as yy from t where a = 1 and b = 2;';
    expect(fmt(sql, FORMAT_PRESETS.tabular.values)).toBe(
      [
        'SELECT    a    AS x,',
        '          bbbb AS yy',
        'FROM      t',
        'WHERE     a = 1',
        'AND       b = 2;',
      ].join('\n'),
    );
  });
});

describe('newlineBeforeLineComment', () => {
  it('moves trailing line comments to their own line at the same indentation', () => {
    const sql = 'select a, -- alpha\n b from t; -- table\n';
    expect(fmt(sql, { newlineBeforeLineComment: true })).toBe(
      ['SELECT', '  a,', '  -- alpha', '  b', 'FROM', '  t;', '', '-- table'].join('\n') + '\n',
    );
  });
});

describe('custom keyword and function case lists', () => {
  it('applies keywordCase / functionCase to listed words only', () => {
    const sql = "select mykw, myfn(x), count(*) from t where note = 'mykw' -- mykw\n;";
    const out = fmt(sql, {
      customKeywords: ['mykw'],
      customFunctions: ['myfn'],
      keywordCase: 'upper',
      functionCase: 'upper',
    });
    expect(out).toContain('  MYKW,');
    expect(out).toContain('  MYFN (x),');
    expect(out).toContain('  COUNT(*)');
    expect(out).toContain("'mykw'");
    expect(out).toContain('-- mykw');
  });

  it('is a no-op for preserve case or empty lists', () => {
    const sql = 'select mykw from t';
    expect(fmt(sql, { customKeywords: ['mykw'], keywordCase: 'preserve' })).toBe(
      fmt(sql, { keywordCase: 'preserve' }),
    );
    expect(fmt(sql, { customKeywords: [] })).toBe(fmt(sql));
  });
});

describe('custom no-format directives and final newline', () => {
  it('honors custom noFormatStart / noFormatEnd texts', () => {
    const sql = [
      'select a,b from t;',
      '-- FORMAT_OFF',
      'select   1,2   from u;',
      '-- FORMAT_ON',
      'select c,d from v;',
    ].join('\n');
    const out = fmt(sql, { noFormatStart: 'FORMAT_OFF', noFormatEnd: 'FORMAT_ON' });
    expect(out).toBe(
      [
        'SELECT',
        '  a,',
        '  b',
        'FROM',
        '  t;',
        '-- FORMAT_OFF',
        'select   1,2   from u;',
        '-- FORMAT_ON',
        'SELECT',
        '  c,',
        '  d',
        'FROM',
        '  v;',
      ].join('\n'),
    );
  });

  it('ignores custom directives when ignoreDirectives is false or start equals end', () => {
    const sql = '-- FORMAT_OFF\nselect   1,2   from u;\n-- FORMAT_ON\nselect a from t;';
    expect(fmt(sql, { noFormatStart: 'FORMAT_OFF', noFormatEnd: 'FORMAT_ON', ignoreDirectives: false })).not.toContain(
      'select   1,2   from u;',
    );
    const same = '-- FORMAT_OFF\nselect   1,2   from u;\n-- FORMAT_OFF\nselect a from t;';
    expect(fmt(same, { noFormatStart: 'FORMAT_OFF', noFormatEnd: 'FORMAT_OFF' })).not.toContain('select   1,2   from u;');
  });

  it('handles finalNewline preserve / always / never', () => {
    expect(fmt('select a from t', { finalNewline: 'preserve' })).toBe('SELECT\n  a\nFROM\n  t');
    expect(fmt('select a from t', { finalNewline: 'always' })).toBe('SELECT\n  a\nFROM\n  t\n');
    expect(fmt('select a from t;\n', { finalNewline: 'never' })).toBe('SELECT\n  a\nFROM\n  t;');
  });
});

describe('post-processing safety and idempotency', () => {
  it('never modifies multi-line string literals when alignment is enabled', () => {
    const sql = "select 'line one\nline two' as x, y as longer from t;";
    const base = fmt(sql);
    expect(fmt(sql, { alignAliases: true, commaStyle: 'leading', alignCommas: true })).toBe(base);
    expect(base).toContain("'line one\nline two' AS x,");
  });

  it('is idempotent across combined style options', () => {
    const sql =
      "select a.id, b.name as n, count(*) as cnt from users a join orders b on a.id = b.user_id and b.status = 'ok' where a.age >= 18 and a.active = 1 order by cnt desc;";
    const variants: Partial<FormatSettings>[] = [
      { commaStyle: 'leading', alignAliases: true },
      { commasPerLine: 2, alignCommas: true },
      { alignAliases: true, alignEquals: true, alignComments: true, alignCommas: true },
      { indentStyle: 'tabularLeft', alignAliases: true, alignCommas: true },
      { indentStyle: 'tabularRight', alignEquals: true, alignAliases: true },
      { indentLogicalOperators: true, alignEquals: true },
      { newlineBeforeLineComment: true, alignComments: true },
      { commaSpacing: 'around', commaStyle: 'leading' },
    ];
    for (const variant of variants) {
      const once = fmt(sql, variant);
      expect(fmt(once, variant), JSON.stringify(variant)).toBe(once);
    }
  });
});
