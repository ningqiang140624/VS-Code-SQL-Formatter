import { describe, expect, it } from 'vitest';
import { format } from 'sql-formatter';
import {
  applyConvertLineComments,
  applySpacingPasses,
  type SpacingOptions,
} from '../src/core/postprocess-spacing';
import type { SqlLanguage } from '../src/core/dialects';

const BASE_FORMAT = {
  language: 'mysql',
  keywordCase: 'upper',
  dataTypeCase: 'upper',
  functionCase: 'preserve',
  identifierCase: 'preserve',
  tabWidth: 2,
  useTabs: false,
  expressionWidth: 50,
  linesBetweenQueries: 1,
  logicalOperatorNewline: 'before',
  denseOperators: false,
  newlineBeforeSemicolon: false,
} as const;

const DEFAULTS: SpacingOptions = {
  bracketSpacing: 'none',
  emptyLines: 'all',
  smallStatementWidth: 0,
  doubleNewlineAfterSemicolon: false,
  alignOperators: false,
  alignConcat: false,
  newlineBeforeConcat: false,
  newlineAfterConcat: false,
  blockCommentNewline: false,
  convertLineComments: false,
};

type FormatOverrides = Partial<Record<keyof typeof BASE_FORMAT, string | number | boolean>>;

function raw(sql: string, formatOverrides: FormatOverrides = {}): string {
  return format(sql, { ...BASE_FORMAT, ...formatOverrides } as Parameters<typeof format>[1]);
}

function run(
  text: string,
  overrides: Partial<SpacingOptions> = {},
  indentUnit = '  ',
  dialect: SqlLanguage = 'mysql',
): string {
  return applySpacingPasses(text, dialect, { ...DEFAULTS, ...overrides }, indentUnit);
}

function fmt(
  sql: string,
  overrides: Partial<SpacingOptions> = {},
  indentUnit = '  ',
  formatOverrides: FormatOverrides = {},
  dialect: SqlLanguage = 'mysql',
): string {
  return run(raw(sql, formatOverrides), overrides, indentUnit, dialect);
}

describe('defaults and safety', () => {
  it('returns text byte-for-byte when all options are at defaults', () => {
    const base = raw('select count(a, b), id from t where id in (1, 2, 3);');
    expect(run(base)).toBe(base);
    const tricky = "SELECT\n  'a -- b' /* c */\nFROM\n  t;";
    expect(applyConvertLineComments("SELECT\n  a -- c\nFROM\n  t;", 'mysql')).not.toBe(
      "SELECT\n  a -- c\nFROM\n  t;",
    );
    expect(run(tricky)).toBe(tricky);
  });

  it('ignores convertLineComments inside applySpacingPasses', () => {
    const base = raw('select a, b -- c\nfrom t;');
    expect(run(base, { convertLineComments: true })).toBe(base);
  });

  it('is idempotent for combined whitespace passes', () => {
    const base = raw('select a || b as x, ccc || d as y from t; -- note');
    const opts: Partial<SpacingOptions> = {
      bracketSpacing: 'oneAround',
      newlineBeforeConcat: true,
      newlineAfterConcat: true,
      emptyLines: 'one',
      doubleNewlineAfterSemicolon: true,
    };
    const once = run(base, opts);
    expect(run(once, opts)).toBe(once);
  });
});

describe('bracketSpacing', () => {
  const sql = 'select count(a, b), id from t where id in (1, 2, 3);';
  const base = raw(sql);

  it('none leaves brackets untouched', () => {
    expect(fmt(sql)).toBe(base);
  });

  it('oneInside pads inside paired brackets on the same line', () => {
    expect(fmt(sql, { bracketSpacing: 'oneInside' })).toBe(
      ['SELECT', '  count( a, b ),', '  id', 'FROM', '  t', 'WHERE', '  id IN ( 1, 2, 3 );'].join('\n'),
    );
  });

  it('oneOutside pads outside brackets, including a space before function parens', () => {
    expect(fmt(sql, { bracketSpacing: 'oneOutside' })).toBe(
      ['SELECT', '  count (a, b),', '  id', 'FROM', '  t', 'WHERE', '  id IN (1, 2, 3);'].join('\n'),
    );
  });

  it('noAround removes outside spaces only when adjacent to operands', () => {
    expect(fmt(sql, { bracketSpacing: 'noAround' })).toBe(
      ['SELECT', '  count(a, b),', '  id', 'FROM', '  t', 'WHERE', '  id IN(1, 2, 3);'].join('\n'),
    );
  });

  it('oneAround combines inside and outside padding', () => {
    expect(fmt(sql, { bracketSpacing: 'oneAround' })).toBe(
      ['SELECT', '  count ( a, b ),', '  id', 'FROM', '  t', 'WHERE', '  id IN ( 1, 2, 3 );'].join('\n'),
    );
  });

  it('never pads inside empty parentheses, while outside modes still pad before (', () => {
    const empty = raw('select count() from t;');
    expect(run(empty, { bracketSpacing: 'oneInside' })).toBe(empty);
    expect(run(empty, { bracketSpacing: 'oneOutside' })).toBe('SELECT\n  count ()\nFROM\n  t;');
    expect(run(empty, { bracketSpacing: 'oneAround' })).toBe('SELECT\n  count ()\nFROM\n  t;');

    const nested = raw('select ((a + b)) as x from t;');
    expect(run(nested, { bracketSpacing: 'oneInside' })).toContain('  ( ( a + b ) ) AS x');
    expect(run(nested, { bracketSpacing: 'oneOutside' })).toContain('  ( (a + b)) AS x');
  });

  it('skips groups whose parentheses span multiple lines', () => {
    const multiline = raw(
      'select a from t where id in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10);',
      { expressionWidth: 20 },
    );
    expect(multiline).toContain('id IN (\n');
    for (const bracketSpacing of ['oneInside', 'oneOutside', 'noAround', 'oneAround'] as const) {
      expect(run(multiline, { bracketSpacing })).toBe(multiline);
    }
  });

  it('ignores parentheses inside strings (token based)', () => {
    const s = "select '(a, b)' as x, ')' as y from t;";
    const text = raw(s);
    for (const bracketSpacing of ['oneInside', 'oneOutside', 'noAround', 'oneAround'] as const) {
      expect(run(text, { bracketSpacing })).toBe(text);
    }
  });

  it('is idempotent', () => {
    for (const bracketSpacing of ['oneInside', 'oneOutside', 'noAround', 'oneAround'] as const) {
      const once = run(base, { bracketSpacing });
      expect(run(once, { bracketSpacing }), bracketSpacing).toBe(once);
    }
  });
});

describe('emptyLines', () => {
  const text = 'SELECT\n  1;\n\n\n\nSELECT\n  2;';

  it('all keeps every blank line', () => {
    expect(run(text, { emptyLines: 'all' })).toBe(text);
  });

  it('one collapses consecutive blank lines into a single blank line', () => {
    expect(run(text, { emptyLines: 'one' })).toBe('SELECT\n  1;\n\nSELECT\n  2;');
    expect(run('SELECT\n  1;\n\nSELECT\n  2;', { emptyLines: 'one' })).toBe('SELECT\n  1;\n\nSELECT\n  2;');
  });

  it('none removes all blank and whitespace-only lines', () => {
    expect(run(text, { emptyLines: 'none' })).toBe('SELECT\n  1;\nSELECT\n  2;');
    expect(run('\n  \nSELECT 1;\n \n\nSELECT 2;\n', { emptyLines: 'none' })).toBe('SELECT 1;\nSELECT 2;\n');
  });

  it('is idempotent', () => {
    for (const emptyLines of ['one', 'none'] as const) {
      const once = run(text, { emptyLines });
      expect(run(once, { emptyLines }), emptyLines).toBe(once);
    }
  });
});

describe('smallStatementWidth', () => {
  const sql = 'select a from t where x = 1 and y = 2;';
  const base = raw(sql);
  const joined = 'SELECT a FROM t WHERE x = 1 AND y = 2;';

  it('merges a simple multi-line statement when shorter than the threshold', () => {
    expect(base).toBe('SELECT\n  a\nFROM\n  t\nWHERE\n  x = 1\n  AND y = 2;');
    expect(run(base, { smallStatementWidth: joined.length + 1 })).toBe(joined);
  });

  it('uses strict less-than on the merged length including the semicolon', () => {
    expect(joined.length).toBe(38);
    expect(run(base, { smallStatementWidth: joined.length })).toBe(base);
    expect(run(base, { smallStatementWidth: joined.length + 1 })).toBe(joined);
    expect(joined.endsWith(';')).toBe(true);
  });

  it('merges a short single-value select and a text-end statement without semicolon', () => {
    expect(run(raw('select 1;'), { smallStatementWidth: 20 })).toBe('SELECT 1;');
    expect(run(raw('select a from t where x = 1 and y = 2'), { smallStatementWidth: 50 })).toBe(
      'SELECT a FROM t WHERE x = 1 AND y = 2',
    );
  });

  it('pulls a semicolon on its own line back to the end of the statement', () => {
    const baseSemi = raw('select a from t;', { newlineBeforeSemicolon: true });
    expect(baseSemi).toBe('SELECT\n  a\nFROM\n  t\n;');
    expect(run(baseSemi, { smallStatementWidth: 30 })).toBe('SELECT a FROM t;');
  });

  it('does not touch statements that are already single lines or exceed the width', () => {
    expect(run(base, { smallStatementWidth: 0 })).toBe(base);
    expect(run(base, { smallStatementWidth: 10 })).toBe(base);
    const oneLine = 'SELECT 1;';
    expect(run(oneLine, { smallStatementWidth: 100 })).toBe(oneLine);
  });

  it('skips blocks containing comments', () => {
    const commented = raw('select a, b -- note\nfrom t where x = 1;');
    for (const smallStatementWidth of [50, 200, 500]) {
      expect(run(commented, { smallStatementWidth }), String(smallStatementWidth)).toBe(commented);
    }
    const block = raw('select a, b /* note */ from t;');
    expect(run(block, { smallStatementWidth: 200 })).toBe(block);
  });

  it('skips blocks with expanded parentheses or CASE', () => {
    const parens = raw('select a from t where id in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10);', { expressionWidth: 20 });
    expect(parens).toContain('id IN (\n');
    expect(run(parens, { smallStatementWidth: 500 })).toBe(parens);

    const caseSql = raw('select case when x = 1 then 2 else 3 end as y from t;');
    expect(run(caseSql, { smallStatementWidth: 500 })).toBe(caseSql);
  });

  it('keeps string contents intact when cleaning spacing before punctuation', () => {
    const quoted = raw("select 'a ; b' as x from t;");
    expect(run(quoted, { smallStatementWidth: 100 })).toBe("SELECT 'a ; b' AS x FROM t;");
  });

  it('is idempotent', () => {
    const once = run(base, { smallStatementWidth: 50 });
    expect(run(once, { smallStatementWidth: 50 })).toBe(once);
  });
});

describe('doubleNewlineAfterSemicolon', () => {
  it('inserts a blank line between statements produced with linesBetweenQueries: 0', () => {
    const base = raw('select 1; select 2;', { linesBetweenQueries: 0 });
    expect(base).toBe('SELECT\n  1;\nSELECT\n  2;');
    expect(run(base, { doubleNewlineAfterSemicolon: true })).toBe('SELECT\n  1;\n\nSELECT\n  2;');
  });

  it('does not duplicate existing blank lines and does not add one after the last statement', () => {
    const spaced = raw('select 1;\n\nselect 2;');
    expect(spaced).toBe('SELECT\n  1;\n\nSELECT\n  2;');
    expect(run(spaced, { doubleNewlineAfterSemicolon: true })).toBe(spaced);

    const single = raw('select 1;');
    expect(run(single, { doubleNewlineAfterSemicolon: true })).toBe(single);
  });

  it('handles several consecutive statements and is idempotent', () => {
    const base = raw('select 1; select 2; select 3;', { linesBetweenQueries: 0 });
    const once = run(base, { doubleNewlineAfterSemicolon: true });
    expect(once).toBe('SELECT\n  1;\n\nSELECT\n  2;\n\nSELECT\n  3;');
    expect(run(once, { doubleNewlineAfterSemicolon: true })).toBe(once);
  });
});

describe('alignOperators', () => {
  const sql = 'select a + b as x, ccc - d as y, eeeee * f as z from t;';

  it('right-pads arithmetic operators to the widest left-hand side', () => {
    expect(fmt(sql, { alignOperators: true })).toBe(
      [
        'SELECT',
        '  a     + b AS x,',
        '  ccc   - d AS y,',
        '  eeeee * f AS z',
        'FROM',
        '  t;',
      ].join('\n'),
    );
  });

  it('ignores unary minus and negative literals', () => {
    const unary = raw('select a, -1 as n, -x as m from t;');
    expect(unary).toBe('SELECT\n  a,\n  -1 AS n,\n  - x AS m\nFROM\n  t;');
    expect(run(unary, { alignOperators: true })).toBe(unary);

    const neg = raw('select a from t where x = -1 and y = -2;');
    expect(run(neg, { alignOperators: true })).toBe(neg);
  });

  it('ignores SELECT * , qualified t.* and star inside parentheses', () => {
    const star = raw('select * from t;');
    expect(run(star, { alignOperators: true })).toBe(star);

    const qualified = raw('select a.b, t.* from t where x = 1;');
    expect(run(qualified, { alignOperators: true })).toBe(qualified);

    const countStar = raw('select count(*) from t;');
    expect(run(countStar, { alignOperators: true })).toBe(countStar);
  });

  it('does not align a single matching line or lines with different indentation', () => {
    const single = raw('select a + b from t;');
    expect(run(single, { alignOperators: true })).toBe(single);

    const custom = 'SELECT\n  a + b,\n    ccc + d;';
    expect(run(custom, { alignOperators: true })).toBe(custom);
  });

  it('does not align lines whose first operator is || and is idempotent', () => {
    const concat = raw('select a || b as x, ccc || d as y from t;');
    expect(run(concat, { alignOperators: true })).toBe(concat);

    const once = fmt(sql, { alignOperators: true });
    expect(run(once, { alignOperators: true })).toBe(once);
  });
});

describe('alignConcat', () => {
  it('right-pads the first || based on its left operand', () => {
    expect(fmt('select a || b as x, ccc || d as y, eeeee || f as z from t;', { alignConcat: true })).toBe(
      [
        'SELECT',
        '  a     || b AS x,',
        '  ccc   || d AS y,',
        '  eeeee || f AS z',
        'FROM',
        '  t;',
      ].join('\n'),
    );
  });

  it('ignores || inside string literals', () => {
    const sql = "select 'a || b' as x, cccc || d as y, e || f as z from t;";
    expect(fmt(sql, { alignConcat: true })).toBe(
      ['SELECT', "  'a || b' AS x,", '  cccc || d AS y,', '  e    || f AS z', 'FROM', '  t;'].join('\n'),
    );
  });

  it('does not align arithmetic lines and is idempotent', () => {
    const arith = raw('select a + b as x, ccc - d as y from t;');
    expect(run(arith, { alignConcat: true })).toBe(arith);

    const base = raw('select a || b as x, ccc || d as y from t;');
    const once = run(base, { alignConcat: true });
    expect(run(once, { alignConcat: true })).toBe(once);
  });
});

describe('newlineBeforeConcat / newlineAfterConcat', () => {
  const base = raw('select a || b as x, ccc || d as y from t;');

  it('newlineBeforeConcat moves each || to a new line indented by indentUnit', () => {
    expect(run(base, { newlineBeforeConcat: true })).toBe(
      ['SELECT', '  a', '    || b AS x,', '  ccc', '    || d AS y', 'FROM', '  t;'].join('\n'),
    );
  });

  it('newlineAfterConcat keeps || at the end of the line and indents the continuation', () => {
    expect(run(base, { newlineAfterConcat: true })).toBe(
      ['SELECT', '  a ||', '    b AS x,', '  ccc ||', '    d AS y', 'FROM', '  t;'].join('\n'),
    );
  });

  it('combines before and after into a single || line', () => {
    expect(run(base, { newlineBeforeConcat: true, newlineAfterConcat: true })).toBe(
      ['SELECT', '  a', '    ||', '    b AS x,', '  ccc', '    ||', '    d AS y', 'FROM', '  t;'].join('\n'),
    );
  });

  it('handles multiple || on the same line', () => {
    const multi = 'SELECT\n  a || b || c\nFROM\n  t;';
    expect(run(multi, { newlineBeforeConcat: true })).toBe(
      ['SELECT', '  a', '    || b', '    || c', 'FROM', '  t;'].join('\n'),
    );
    expect(run(multi, { newlineAfterConcat: true })).toBe(
      ['SELECT', '  a ||', '    b ||', '    c', 'FROM', '  t;'].join('\n'),
    );
    const both = run(multi, { newlineBeforeConcat: true, newlineAfterConcat: true });
    expect(both).toBe(['SELECT', '  a', '    ||', '    b', '    ||', '    c', 'FROM', '  t;'].join('\n'));
    expect(run(both, { newlineBeforeConcat: true, newlineAfterConcat: true })).toBe(both);
  });

  it('honours tab indentation and indentUnit', () => {
    const tabBase = raw('select a || b as x, ccc || d as y from t;', { useTabs: true, tabWidth: 1 });
    expect(tabBase).toBe('SELECT\n\ta || b AS x,\n\tccc || d AS y\nFROM\n\tt;');
    expect(run(tabBase, { newlineBeforeConcat: true }, '\t')).toBe(
      ['SELECT', '\ta', '\t\t|| b AS x,', '\tccc', '\t\t|| d AS y', 'FROM', '\tt;'].join('\n'),
    );
    expect(run(tabBase, { newlineAfterConcat: true }, '\t')).toBe(
      ['SELECT', '\ta ||', '\t\tb AS x,', '\tccc ||', '\t\td AS y', 'FROM', '\tt;'].join('\n'),
    );
  });

  it('ignores || inside string literals', () => {
    const sql = "select 'a || b' as x from t;";
    const text = raw(sql);
    expect(run(text, { newlineBeforeConcat: true, newlineAfterConcat: true })).toBe(text);
  });

  it('is idempotent', () => {
    const opts = { newlineBeforeConcat: true, newlineAfterConcat: true };
    const once = run(base, opts);
    expect(run(once, opts)).toBe(once);
  });
});

describe('blockCommentNewline', () => {
  it('moves a trailing block comment to its own line with the same indentation', () => {
    const base = raw('select a, b /* c */ from t;');
    expect(base).toBe('SELECT\n  a,\n  b /* c */\nFROM\n  t;');
    expect(run(base, { blockCommentNewline: true })).toBe(
      ['SELECT', '  a,', '  b', '  /* c */', 'FROM', '  t;'].join('\n'),
    );
  });

  it('splits a leading block comment from code on the same line', () => {
    const custom = 'SELECT\n  /* c */ a\nFROM\n  t;';
    expect(run(custom, { blockCommentNewline: true })).toBe(
      ['SELECT', '  /* c */', '  a', 'FROM', '  t;'].join('\n'),
    );
    const both = 'SELECT\n  /* c */ a /* d */\nFROM\n  t;';
    expect(run(both, { blockCommentNewline: true })).toBe(
      ['SELECT', '  /* c */', '  a', '  /* d */', 'FROM', '  t;'].join('\n'),
    );
  });

  it('leaves a block comment that already sits alone on its line untouched', () => {
    const base = raw('select /* c */ a from t;');
    expect(base).toBe('SELECT\n  /* c */\n  a\nFROM\n  t;');
    expect(run(base, { blockCommentNewline: true })).toBe(base);
  });

  it('skips comments preceded by comma or open paren', () => {
    const leadingSpace = 'SELECT\n  a, /* c */\n  b\nFROM\n  t;';
    expect(run(leadingSpace, { blockCommentNewline: true })).toBe(leadingSpace);

    const beforeComma = raw('select a /* c */, b from t;');
    expect(beforeComma).toBe('SELECT\n  a /* c */,\n  b\nFROM\n  t;');
    expect(run(beforeComma, { blockCommentNewline: true })).toBe(beforeComma);

    const middle = 'SELECT\n  a, /* c */ b\nFROM\n  t;';
    expect(run(middle, { blockCommentNewline: true })).toBe(middle);
  });

  it('skips /*+ and /*! executable/hint comments and multi-line comments', () => {
    for (const sql of ['select a /*+ hint */ from t;', 'select a /*!40101 x */ from t;']) {
      const base = raw(sql);
      expect(run(base, { blockCommentNewline: true }), sql).toBe(base);
    }
    const multi = raw('select /* multi\nline */ a from t;');
    expect(run(multi, { blockCommentNewline: true })).toBe(multi);
  });

  it('is idempotent', () => {
    const base = raw('select a, b /* c */ from t;');
    const once = run(base, { blockCommentNewline: true });
    expect(run(once, { blockCommentNewline: true })).toBe(once);
  });
});

describe('applyConvertLineComments', () => {
  it('converts trailing and standalone -- comments to block comments', () => {
    const trailing = raw('select a, b -- c\nfrom t;');
    expect(trailing).toBe('SELECT\n  a,\n  b -- c\nFROM\n  t;');
    expect(applyConvertLineComments(trailing, 'mysql')).toBe('SELECT\n  a,\n  b /* c */\nFROM\n  t;');

    const standalone = raw('select a\n-- note\nfrom t;');
    expect(standalone).toBe('SELECT\n  a\n  -- note\nFROM\n  t;');
    expect(applyConvertLineComments(standalone, 'mysql')).toBe('SELECT\n  a\n  /* note */\nFROM\n  t;');
  });

  it('preserves indentation and spacing before the comment', () => {
    const custom = 'SELECT\n  1;  -- tail\n--\n  --   \n';
    expect(applyConvertLineComments(custom, 'mysql')).toBe('SELECT\n  1;  /* tail */\n--\n  --   \n');
  });

  it('converts MySQL # comments but not # in dialects where it is not a comment', () => {
    const hash = raw('select a # c\nfrom t;');
    expect(hash).toBe('SELECT\n  a # c\nFROM\n  t;');
    expect(applyConvertLineComments(hash, 'mysql')).toBe('SELECT\n  a /* c */\nFROM\n  t;');
    const pg = 'SELECT\n  1 # 2;';
    expect(applyConvertLineComments(pg, 'postgresql')).toBe(pg);
  });

  it('skips comments whose body would break the block comment', () => {
    const cases = [
      'SELECT 1; -- a */ b',
      'SELECT 1; -- a /* b',
      'SELECT 1; --+ special',
      'SELECT 1; --! special',
      'SELECT 1; -- sql-formatter: off',
      'SELECT 1; --',
      'SELECT 1; --   ',
    ];
    for (const text of cases) {
      expect(applyConvertLineComments(text, 'mysql'), text).toBe(text);
    }
  });

  it('ignores -- inside string literals', () => {
    const text = "SELECT\n  '-- not a comment'\nFROM\n  t;";
    expect(applyConvertLineComments(text, 'mysql')).toBe(text);
  });

  it('is idempotent and does not touch existing block comments', () => {
    const base = raw('select a, b -- c\nfrom t;');
    const once = applyConvertLineComments(base, 'mysql');
    expect(applyConvertLineComments(once, 'mysql')).toBe(once);
    const block = 'SELECT\n  a /* keep */\nFROM\n  t;';
    expect(applyConvertLineComments(block, 'mysql')).toBe(block);
  });
});
