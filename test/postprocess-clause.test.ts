import { describe, expect, it } from 'vitest';
import { format, type FormatOptionsWithLanguage } from 'sql-formatter';
import {
  applyClauseLayout,
  type ClauseOptions,
} from '../src/core/postprocess-clause';

/** Base sql-formatter configuration mandated by the task. */
const BASE: FormatOptionsWithLanguage = {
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
};

const DEFAULTS: ClauseOptions = {
  blankLineAroundSetOperators: false,
  stackGroupByList: true,
  stackOrderByList: true,
  newlineAfterFrom: true,
  newlineAfterWhere: true,
  newlineAfterHaving: true,
  indentWhereLogicalOperators: false,
  indentHavingLogicalOperators: false,
  indentJoinOnLogicalOperators: false,
  newlineBeforeJoinOn: false,
  newlineAfterJoinOn: false,
  alignJoinOnLogicalOperators: false,
};

function base(sql: string, extra: Record<string, unknown> = {}): string {
  return format(sql, { ...BASE, ...extra } as FormatOptionsWithLanguage);
}

/** Format with sql-formatter first, then apply clause layout with defaults completed. */
function fmt(
  sql: string,
  overrides: Partial<ClauseOptions> = {},
  formatOverrides: Record<string, unknown> = {},
): string {
  return applyClauseLayout(base(sql, formatOverrides), 'mysql', { ...DEFAULTS, ...overrides });
}

/** Apply clause layout to already-formatted (or hand-written) text. */
function applyRaw(text: string, overrides: Partial<ClauseOptions> = {}): string {
  return applyClauseLayout(text, 'mysql', { ...DEFAULTS, ...overrides });
}

describe('defaults', () => {
  it('returns the input byte-for-byte when all options are at their defaults', () => {
    for (const sql of [
      'select a, b from t where a = 1 and b = 2 group by a, b order by a desc;',
      'select a from t union all select a from u;',
      'select * from a left join b on a.id = b.id and b.x = 1;',
    ]) {
      const input = base(sql);
      expect(applyClauseLayout(input, 'mysql', DEFAULTS)).toBe(input);
    }
  });
});

describe('blankLineAroundSetOperators', () => {
  it('adds blank lines around standalone UNION ALL / UNION DISTINCT lines', () => {
    const sql = 'select a from t union all select a from u union distinct select a from v';
    expect(fmt(sql, { blankLineAroundSetOperators: true })).toBe(
      [
        'SELECT',
        '  a',
        'FROM',
        '  t',
        '',
        'UNION ALL',
        '',
        'SELECT',
        '  a',
        'FROM',
        '  u',
        '',
        'UNION DISTINCT',
        '',
        'SELECT',
        '  a',
        'FROM',
        '  v',
      ].join('\n'),
    );
  });

  it('keeps existing blank lines, text boundaries, operator runs, EXCEPT/INTERSECT and comments', () => {
    const already = ['SELECT', '  1', '', 'UNION ALL', '', 'SELECT', '  2'].join('\n');
    expect(applyRaw(already, { blankLineAroundSetOperators: true })).toBe(already);
    expect(applyRaw('UNION ALL\nSELECT 1', { blankLineAroundSetOperators: true })).toBe(
      'UNION ALL\n\nSELECT 1',
    );
    expect(applyRaw('SELECT 1\nUNION ALL', { blankLineAroundSetOperators: true })).toBe(
      'SELECT 1\n\nUNION ALL',
    );
    expect(
      applyRaw('SELECT 1\nUNION ALL\nUNION\nSELECT 2', { blankLineAroundSetOperators: true }),
    ).toBe('SELECT 1\n\nUNION ALL\n\nUNION\n\nSELECT 2');
    expect(
      applyRaw('SELECT 1\nEXCEPT\nSELECT 2\nINTERSECT\nSELECT 3', {
        blankLineAroundSetOperators: true,
      }),
    ).toBe('SELECT 1\n\nEXCEPT\n\nSELECT 2\n\nINTERSECT\n\nSELECT 3');
    const comments = '-- UNION ALL\nSELECT 1\n-- UNION\nSELECT 2';
    expect(applyRaw(comments, { blankLineAroundSetOperators: true })).toBe(comments);
  });

  it('does not insert a blank line before a following parenthesized select', () => {
    const sql = 'select a from t union all (select a from u)';
    expect(fmt(sql, { blankLineAroundSetOperators: true })).toBe(
      [
        'SELECT',
        '  a',
        'FROM',
        '  t',
        '',
        'UNION ALL',
        '(',
        '  SELECT',
        '    a',
        '  FROM',
        '    u',
        ')',
      ].join('\n'),
    );
  });

});

describe('stackGroupByList / stackOrderByList', () => {
  it('collapses a stacked GROUP BY list into GROUP BY a, b, c', () => {
    expect(fmt('select a, b, c from t group by a, b, c', { stackGroupByList: false })).toBe(
      ['SELECT', '  a,', '  b,', '  c', 'FROM', '  t', 'GROUP BY a, b, c'].join('\n'),
    );
  });

  it('collapses a stacked ORDER BY list keeping DESC / ASC', () => {
    expect(
      fmt('select a, b from t order by a desc, b asc, c', { stackOrderByList: false }),
    ).toBe(
      [
        'SELECT',
        '  a,',
        '  b',
        'FROM',
        '  t',
        'ORDER BY a DESC, b ASC, c',
      ].join('\n'),
    );
  });

  it('leaves already single-line GROUP BY / ORDER BY lists untouched', () => {
    const group = ['SELECT', '  a,', '  b', 'FROM', '  t', 'GROUP BY a, b'].join('\n');
    expect(applyRaw(group, { stackGroupByList: false })).toBe(group);
    const order = ['SELECT', '  a', 'FROM', '  t', 'ORDER BY a DESC, b ASC'].join('\n');
    expect(applyRaw(order, { stackOrderByList: false })).toBe(order);
  });

  it('bails out when a comment interrupts the GROUP BY list', () => {
    const commentLine = [
      'SELECT',
      '  a',
      'FROM',
      '  t',
      'GROUP BY',
      '  a,',
      '  -- keep me here',
      '  b',
    ].join('\n');
    expect(applyRaw(commentLine, { stackGroupByList: false })).toBe(commentLine);
    const trailingComment = [
      'SELECT',
      '  a',
      'FROM',
      '  t',
      'GROUP BY',
      '  a, -- note',
      '  b',
    ].join('\n');
    expect(applyRaw(trailingComment, { stackGroupByList: false })).toBe(trailingComment);
    const deeper = [
      'SELECT',
      '  a',
      'FROM',
      '  t',
      'GROUP BY',
      '  a,',
      '    f(x),',
      '  b',
    ].join('\n');
    expect(applyRaw(deeper, { stackGroupByList: false })).toBe(deeper);
  });

  it('collapses a subquery GROUP BY list while preserving its indentation', () => {
    expect(
      fmt('select x from (select a, b from t group by a, b) s', { stackGroupByList: false }),
    ).toBe(
      [
        'SELECT',
        '  x',
        'FROM',
        '  (',
        '    SELECT',
        '      a,',
        '      b',
        '    FROM',
        '      t',
        '    GROUP BY a, b',
        '  ) s',
      ].join('\n'),
    );
  });
});

describe('newlineAfterFrom / newlineAfterWhere / newlineAfterHaving = false', () => {
  it('pulls FROM targets onto the FROM line, skipping parenthesized items', () => {
    expect(fmt('select a from t where x = 1', { newlineAfterFrom: false })).toBe(
      ['SELECT', '  a', 'FROM t', 'WHERE', '  x = 1'].join('\n'),
    );
    expect(fmt('select x from (select a from t) s', { newlineAfterFrom: false })).toBe(
      [
        'SELECT',
        '  x',
        'FROM',
        '  (',
        '    SELECT',
        '      a',
        '    FROM t',
        '  ) s',
      ].join('\n'),
    );
  });

  it('pulls the first WHERE condition onto the WHERE line, keeping AND lines', () => {
    expect(
      fmt('select * from t where a = 1 and b = 2 and c = 3', { newlineAfterWhere: false }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  t',
        'WHERE a = 1',
        '  AND b = 2',
        '  AND c = 3',
      ].join('\n'),
    );
  });

  it('pulls the first HAVING condition onto the HAVING line', () => {
    expect(
      fmt('select a, count(*) from t group by a having count(*) > 1 and sum(b) < 10', {
        newlineAfterHaving: false,
      }),
    ).toBe(
      [
        'SELECT',
        '  a,',
        '  count(*)',
        'FROM',
        '  t',
        'GROUP BY',
        '  a',
        'HAVING count(*) > 1',
        '  AND sum(b) < 10',
      ].join('\n'),
    );
  });

  it('leaves a WHERE line with content alone and skips comment lines', () => {
    const raw = ['SELECT', '  *', 'FROM', '  t', 'WHERE a = 1', '  AND b = 2'].join('\n');
    expect(applyRaw(raw, { newlineAfterWhere: false })).toBe(raw);
    const commentNext = ['SELECT', '  *', 'FROM', '  t', 'WHERE', '  -- note', '  a = 1'].join(
      '\n',
    );
    expect(applyRaw(commentNext, { newlineAfterWhere: false })).toBe(commentNext);
    const trailing = base('select * from t where a = 1 -- note');
    expect(applyRaw(trailing, { newlineAfterWhere: false })).toBe(trailing);
    const block = base('select * from t where a = 1 /* c */ and b = 2');
    expect(applyRaw(block, { newlineAfterWhere: false })).toBe(block);
  });

  it('does not merge a parenthesized WHERE condition group', () => {
    const input = base('select * from t where (a = 1 and b = 2) or c = 3');
    expect(applyRaw(input, { newlineAfterWhere: false })).toBe(input);
  });

  it('merges only the inner WHERE of a subquery, keeping outer clauses untouched', () => {
    expect(
      fmt('select * from (select a from t where x = 1 and y = 2) s', {
        newlineAfterWhere: false,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  (',
        '    SELECT',
        '      a',
        '    FROM',
        '      t',
        '    WHERE x = 1',
        '      AND y = 2',
        '  ) s',
      ].join('\n'),
    );
  });
});

describe('indentWhere / indentHaving / indentJoinOn logical operators', () => {
  it('indents top-level AND / OR lines of a WHERE clause one extra unit', () => {
    expect(
      fmt('select * from t where a = 1 and b = 2 or c = 3', {
        indentWhereLogicalOperators: true,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  t',
        'WHERE',
        '  a = 1',
        '    AND b = 2',
        '    OR c = 3',
      ].join('\n'),
    );
  });

  it('does not indent OR lines inside parenthesized condition groups', () => {
    expect(
      fmt('select * from t where a = 1 and (b = 2 or c = 3) and d = 4', {
        indentWhereLogicalOperators: true,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  t',
        'WHERE',
        '  a = 1',
        '    AND (',
        '    b = 2',
        '    OR c = 3',
        '  )',
        '    AND d = 4',
      ].join('\n'),
    );
  });

  it('does not treat BETWEEN ... AND as a logical operator in WHERE', () => {
    expect(
      fmt('select * from t where a between 1 and 2 and b = 3', {
        indentWhereLogicalOperators: true,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  t',
        'WHERE',
        '  a BETWEEN 1 AND 2',
        '    AND b = 3',
      ].join('\n'),
    );
    const raw = ['WHERE', '  a BETWEEN 1', '  AND 2', '  AND b = 3'].join('\n');
    expect(applyRaw(raw, { indentWhereLogicalOperators: true })).toBe(
      ['WHERE', '  a BETWEEN 1', '  AND 2', '    AND b = 3'].join('\n'),
    );
  });

  it('does not treat AND / OR inside CASE ... END as top-level logical operators', () => {
    expect(
      fmt('select * from t where a = 1 and case when b = 2 and c = 3 then 1 else 0 end = 1', {
        indentWhereLogicalOperators: true,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  t',
        'WHERE',
        '  a = 1',
        '    AND CASE',
        '    WHEN b = 2',
        '    AND c = 3 THEN 1',
        '    ELSE 0',
        '  END = 1',
      ].join('\n'),
    );
    // Top-level AND after the CASE block is still indented.
    const afterCase = fmt(
      'select * from t where case when a = 1 then 1 else 0 end = 1 and b = 2',
      { indentWhereLogicalOperators: true },
    );
    expect(afterCase).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  t',
        'WHERE',
        '  CASE',
        '    WHEN a = 1 THEN 1',
        '    ELSE 0',
        '  END = 1',
        '    AND b = 2',
      ].join('\n'),
    );
  });

  it('indents HAVING logical operators only when indentHavingLogicalOperators is enabled', () => {
    const sql = 'select a, count(*) from t group by a having count(*) > 1 and sum(b) < 10';
    const expected = [
      'SELECT',
      '  a,',
      '  count(*)',
      'FROM',
      '  t',
      'GROUP BY',
      '  a',
      'HAVING',
      '  count(*) > 1',
      '    AND sum(b) < 10',
    ].join('\n');
    expect(fmt(sql, { indentHavingLogicalOperators: true })).toBe(expected);
    // WHERE-only indentation must not touch HAVING.
    expect(fmt(sql, { indentWhereLogicalOperators: true })).toBe(base(sql));
  });

  it('indents JOIN ON logical operators including when ON shares the JOIN line', () => {
    expect(
      fmt('select * from a left join b on a.id = b.id and b.x = 1 where a.y = 2', {
        indentJoinOnLogicalOperators: true,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  a',
        '  LEFT JOIN b ON a.id = b.id',
        '    AND b.x = 1',
        'WHERE',
        '  a.y = 2',
      ].join('\n'),
    );
  });

  it('keeps multiple statements independent', () => {
    expect(
      fmt(
        'select a from t where x = 1 and y = 2; select b from u where m = 1 and n = 2',
        { indentWhereLogicalOperators: true },
      ),
    ).toBe(
      [
        'SELECT',
        '  a',
        'FROM',
        '  t',
        'WHERE',
        '  x = 1',
        '    AND y = 2;',
        '',
        'SELECT',
        '  b',
        'FROM',
        '  u',
        'WHERE',
        '  m = 1',
        '    AND n = 2',
      ].join('\n'),
    );
  });
});

describe('alignJoinOnLogicalOperators', () => {
  it('aligns JOIN ON logical operators with the character column of ON', () => {
    const sql = 'select * from a left join b on a.id = b.id and b.x = 1 and a.y = 2';
    const out = fmt(sql, { alignJoinOnLogicalOperators: true });
    expect(out).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  a',
        '  LEFT JOIN b ON a.id = b.id',
        ' '.repeat(14) + 'AND b.x = 1',
        ' '.repeat(14) + 'AND a.y = 2',
      ].join('\n'),
    );
  });

  it('aligns standalone ON clauses, ignores BETWEEN AND, and overrides indentJoinOn', () => {
    const raw = [
      'SELECT',
      '  *',
      'FROM',
      '  a',
      '  LEFT JOIN b',
      '    ON a.id = b.id',
      '  AND a.x BETWEEN 1',
      '  AND 2',
      '  AND a.y = 3',
    ].join('\n');
    expect(
      applyRaw(raw, {
        alignJoinOnLogicalOperators: true,
        indentJoinOnLogicalOperators: true,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  a',
        '  LEFT JOIN b',
        '    ON a.id = b.id',
        '    AND a.x BETWEEN 1',
        '  AND 2',
        '    AND a.y = 3',
      ].join('\n'),
    );
  });

  it('skips alignment when the input uses tab indentation', () => {
    const sql = 'select * from a left join b on a.id = b.id and b.x = 1 where a.y = 2';
    const tabbed = base(sql, { useTabs: true, tabWidth: 4 });
    expect(applyRaw(tabbed, { alignJoinOnLogicalOperators: true })).toBe(tabbed);
  });
});

describe('newlineBeforeJoinOn / newlineAfterJoinOn', () => {
  it('splits LEFT OUTER JOIN ... ON and indents subsequent AND lines to the ON line', () => {
    expect(
      fmt('select * from a left outer join b on a.id = b.id and b.x = 1 and b.y = 2', {
        newlineBeforeJoinOn: true,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  a',
        '  LEFT OUTER JOIN b',
        '    ON a.id = b.id',
        '    AND b.x = 1',
        '    AND b.y = 2',
      ].join('\n'),
    );
  });

  it('splits a JOIN inside a subquery at its own token depth', () => {
    expect(
      fmt('select * from (select * from a join b on a.id = b.id) s', {
        newlineBeforeJoinOn: true,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  (',
        '    SELECT',
        '      *',
        '    FROM',
        '      a',
        '      JOIN b',
        '        ON a.id = b.id',
        '  ) s',
      ].join('\n'),
    );
  });

  it('skips newlineBeforeJoinOn when ON has no content', () => {
    const raw = [
      'SELECT',
      '  *',
      'FROM',
      '  a',
      '  LEFT JOIN b ON',
      'WHERE',
      '  a.x = 1',
    ].join('\n');
    expect(applyRaw(raw, { newlineBeforeJoinOn: true })).toBe(raw);
  });

  it('skips JOIN lines that carry a line comment', () => {
    const input = base('select * from a left join b on a.id = b.id -- note\n where a.x = 1');
    expect(applyRaw(input, { newlineBeforeJoinOn: true })).toBe(input);
    expect(applyRaw(input, { newlineAfterJoinOn: true })).toBe(input);
  });

  it('moves the ON condition to the next line, leaving ON at the end of the JOIN line', () => {
    expect(
      fmt('select * from a left outer join b on a.id = b.id and b.x = 1 and b.y = 2', {
        newlineAfterJoinOn: true,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  a',
        '  LEFT OUTER JOIN b ON',
        '    a.id = b.id',
        '    AND b.x = 1',
        '    AND b.y = 2',
      ].join('\n'),
    );
  });

  it('skips newlineAfterJoinOn when ON already starts a line or has no content', () => {
    const onOwnLine = [
      'SELECT',
      '  *',
      'FROM',
      '  a',
      '  LEFT JOIN b',
      '    ON a.id = b.id',
      '  AND b.x = 1',
    ].join('\n');
    expect(applyRaw(onOwnLine, { newlineAfterJoinOn: true })).toBe(onOwnLine);
    const noContent = [
      'SELECT',
      '  *',
      'FROM',
      '  a',
      '  LEFT JOIN b ON',
      'WHERE',
      '  a.x = 1',
    ].join('\n');
    expect(applyRaw(noContent, { newlineAfterJoinOn: true })).toBe(noContent);
  });

  it('skips newlineAfterJoinOn when the condition starts with a parenthesized group', () => {
    const input = base('select * from a left join b on (a.id = b.id and b.x = 1) where a.y = 2');
    expect(applyRaw(input, { newlineAfterJoinOn: true })).toBe(input);
  });
});

describe('option combinations', () => {
  const joinSql = 'select * from a left outer join b on a.id = b.id and b.x = 1 and b.y = 2';

  it('lets newlineBeforeJoinOn win when both before and after options are enabled', () => {
    const beforeOnly = fmt(joinSql, { newlineBeforeJoinOn: true });
    expect(fmt(joinSql, { newlineBeforeJoinOn: true, newlineAfterJoinOn: true })).toBe(beforeOnly);
    expect(fmt(joinSql, { newlineBeforeJoinOn: true, newlineAfterJoinOn: true })).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  a',
        '  LEFT OUTER JOIN b',
        '    ON a.id = b.id',
        '    AND b.x = 1',
        '    AND b.y = 2',
      ].join('\n'),
    );
  });

  it('indents relative to the standalone ON line, while alignJoinOn overrides that indent', () => {
    const sql = 'select * from a left join b on a.id = b.id and b.x = 1 and a.y = 2';
    expect(fmt(sql, { newlineBeforeJoinOn: true, indentJoinOnLogicalOperators: true })).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  a',
        '  LEFT JOIN b',
        '    ON a.id = b.id',
        '      AND b.x = 1',
        '      AND a.y = 2',
      ].join('\n'),
    );
    expect(
      fmt(sql, {
        newlineBeforeJoinOn: true,
        alignJoinOnLogicalOperators: true,
        indentJoinOnLogicalOperators: true,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  a',
        '  LEFT JOIN b',
        '    ON a.id = b.id',
        '    AND b.x = 1',
        '    AND a.y = 2',
      ].join('\n'),
    );
  });

  it('combines newlineAfterJoinOn with indentJoinOnLogicalOperators', () => {
    expect(
      fmt('select * from a left join b on a.id = b.id and b.x = 1 and a.y = 2', {
        newlineAfterJoinOn: true,
        indentJoinOnLogicalOperators: true,
      }),
    ).toBe(
      [
        'SELECT',
        '  *',
        'FROM',
        '  a',
        '  LEFT JOIN b ON',
        '    a.id = b.id',
        '      AND b.x = 1',
        '      AND a.y = 2',
      ].join('\n'),
    );
  });
});

describe('safety and idempotency', () => {
  it('never touches multi-line string literal lines', () => {
    const sql = "select * from t where a = 'line one\nline two' and b = 2";
    const input = base(sql);
    expect(
      applyRaw(input, {
        newlineAfterWhere: false,
        indentWhereLogicalOperators: true,
      }),
    ).toBe(input);
  });

  it('treats multi-line block comments as a barrier for list collapsing', () => {
    const raw = [
      'SELECT',
      '  a',
      'FROM',
      '  t',
      'GROUP BY',
      '  a, /* multi',
      '  line */',
      '  b',
    ].join('\n');
    expect(applyRaw(raw, { stackGroupByList: false })).toBe(raw);
  });

  it('is idempotent across single options and combined options', () => {
    const sql =
      "select a.id, b.name as n from users a left join orders b on a.id = b.user_id and b.status = 'ok' where a.age >= 18 and a.active = 1 group by a.id, b.name having count(*) > 1 and sum(a.age) > 2 order by a.id desc, b.name asc; select x from t union all select x from u union distinct select x from v;";
    const variants: Partial<ClauseOptions>[] = [
      { blankLineAroundSetOperators: true },
      { stackGroupByList: false, stackOrderByList: false },
      { newlineAfterFrom: false, newlineAfterWhere: false, newlineAfterHaving: false },
      {
        indentWhereLogicalOperators: true,
        indentHavingLogicalOperators: true,
        indentJoinOnLogicalOperators: true,
      },
      { newlineBeforeJoinOn: true, indentWhereLogicalOperators: true },
      { newlineAfterJoinOn: true, indentJoinOnLogicalOperators: true },
      { newlineBeforeJoinOn: true, alignJoinOnLogicalOperators: true },
      {
        blankLineAroundSetOperators: true,
        stackGroupByList: false,
        stackOrderByList: false,
        newlineAfterFrom: false,
        newlineAfterWhere: false,
        newlineAfterHaving: false,
        alignJoinOnLogicalOperators: true,
      },
    ];
    for (const variant of variants) {
      const once = fmt(sql, variant);
      const options = { ...DEFAULTS, ...variant };
      expect(applyClauseLayout(once, 'mysql', options), JSON.stringify(variant)).toBe(once);
    }
  });

  it('only changes whitespace, never tokens', () => {
    const sql =
      'select a from t union all select a from u; select * from x left join y on x.id = y.id and y.k = 1 where x.z = 2 and x.w = 3 order by x.a desc, x.b asc;';
    const input = base(sql);
    const out = applyClauseLayout(input, 'mysql', {
      ...DEFAULTS,
      blankLineAroundSetOperators: true,
      stackOrderByList: false,
      newlineAfterWhere: false,
      newlineAfterJoinOn: true,
      indentWhereLogicalOperators: true,
    });
    const strip = (s: string): string => s.replace(/\s+/g, '');
    expect(strip(out)).toBe(strip(input));
  });
});
