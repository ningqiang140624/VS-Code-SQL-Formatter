import { describe, expect, it } from 'vitest';
import { format } from 'sql-formatter';
import {
  applyStructureLayout,
  type ConditionBracketStyle,
  type StructureOptions,
} from '../src/core/postprocess-structure';
import type { SqlLanguage } from '../src/core/dialects';

const BASE_OPTIONS = {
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

function fmt(sql: string, overrides: Record<string, unknown> = {}): string {
  return format(sql, { ...BASE_OPTIONS, ...overrides } as Parameters<typeof format>[1]);
}

const DEFAULTS: StructureOptions = {
  conditionBracketStyle: 'auto',
  caseCompactWidth: 0,
  caseWhenNewlineAfter: false,
  caseThenNewlineBefore: false,
  caseThenNewlineAfter: false,
  caseElseNewlineAfter: false,
  caseKeywordNewline: false,
  insertItemsPerLine: 0,
  singleLineInsert: false,
  expandCreateTable: false,
  overBracketNewlineBefore: false,
};

function apply(sql: string, overrides: Partial<StructureOptions> = {}, dialect: SqlLanguage = 'mysql'): string {
  return applyStructureLayout(sql, dialect, { ...DEFAULTS, ...overrides });
}

function lines(...rows: string[]): string {
  return rows.join('\n');
}

describe('applyStructureLayout defaults', () => {
  it('returns the input byte-for-byte unchanged when every option is at its default', () => {
    const sqls = [
      fmt('select * from t where a = 1 and (b = 2)'),
      fmt('select case when a = 1 then 2 else 3 end as v from t'),
      fmt('insert into t (a, b) values (1, 2)'),
      fmt('create table t (a int, b varchar(10))'),
      fmt('select sum(x) over (partition by a) from t'),
    ];
    for (const sql of sqls) {
      expect(apply(sql)).toBe(sql);
    }
    expect(apply('')).toBe('');
    expect(apply('SELECT 1', {}, 'postgresql')).toBe('SELECT 1');
  });

  it('treats conditionBracketStyle auto as a no-op even when other case options are set', () => {
    const base = fmt('select * from t where a = 1 and (b = 2)');
    const opts: Partial<StructureOptions> = { conditionBracketStyle: 'auto' as ConditionBracketStyle };
    expect(apply(base, opts)).toBe(base);
  });
});

describe('conditionBracketStyle', () => {
  it('expand: expands a single-line boolean group after AND, closing paren aligned with the line', () => {
    const base = fmt('select * from t where a = 1 and (b = 2)');
    expect(apply(base, { conditionBracketStyle: 'expand' })).toBe(
      lines('SELECT', '  *', 'FROM', '  t', 'WHERE', '  a = 1', '  AND (', '    b = 2', '  )'),
    );
  });

  it('expand: keeps the opening paren on the keyword line for WHERE / NOT groups', () => {
    const whereBase = fmt('select * from t where (a = 1)');
    expect(apply(whereBase, { conditionBracketStyle: 'expand' })).toBe(
      lines('SELECT', '  *', 'FROM', '  t', 'WHERE', '  (', '    a = 1', '  )'),
    );
    const notBase = fmt('select * from t where a = 1 and not (b = 2)');
    expect(apply(notBase, { conditionBracketStyle: 'expand' })).toBe(
      lines('SELECT', '  *', 'FROM', '  t', 'WHERE', '  a = 1', '  AND NOT (', '    b = 2', '  )'),
    );
  });

  it('expand: leaves already multi-line groups untouched', () => {
    const base = fmt('select * from t where a = 1 and (b = 2 or c = 3)');
    expect(apply(base, { conditionBracketStyle: 'expand' })).toBe(base);
  });

  it('stacked: puts the opening paren on its own line below AND/OR, content indented two levels', () => {
    const base = fmt('select * from t where a = 1 and (b = 2)');
    expect(apply(base, { conditionBracketStyle: 'stacked' })).toBe(
      lines('SELECT', '  *', 'FROM', '  t', 'WHERE', '  a = 1', '  AND', '    (', '      b = 2', '    )'),
    );
  });

  it('stacked: handles a manually single-line OR group after AND', () => {
    const manual = lines('SELECT', '  *', 'FROM', '  t', 'WHERE', '  a = 1', '  AND (b = 2 OR c = 3)');
    expect(apply(manual, { conditionBracketStyle: 'stacked' })).toBe(
      lines('SELECT', '  *', 'FROM', '  t', 'WHERE', '  a = 1', '  AND', '    (', '      b = 2 OR c = 3', '    )'),
    );
  });

  it('stacked: behaves like expand when the paren is preceded by WHERE instead of AND/OR', () => {
    const base = fmt('select * from t where (a = 1)');
    expect(apply(base, { conditionBracketStyle: 'stacked' })).toBe(
      lines('SELECT', '  *', 'FROM', '  t', 'WHERE', '  (', '    a = 1', '  )'),
    );
  });

  it('guard: IN lists, function calls, EXISTS and subqueries are never expanded', () => {
    const inBase = fmt('select id from t where id in (1,2,3)');
    expect(apply(inBase, { conditionBracketStyle: 'expand' })).toBe(inBase);
    expect(apply(inBase, { conditionBracketStyle: 'stacked' })).toBe(inBase);

    const fnBase = fmt("select * from t where a = 1 and lower(b) = 'x'");
    expect(apply(fnBase, { conditionBracketStyle: 'expand' })).toBe(fnBase);

    const subBase = fmt('select (select max(x) from u where u.id = t.id) as m from t');
    expect(apply(subBase, { conditionBracketStyle: 'expand' })).toBe(subBase);
    expect(apply(subBase, { conditionBracketStyle: 'stacked' })).toBe(subBase);

    const existsBase = fmt('select * from t where exists (select 1 from u where a = 1 and b = 2)');
    expect(apply(existsBase, { conditionBracketStyle: 'expand' })).toBe(existsBase);
  });

  it('infers a four-space indent unit and keeps tabs when the input uses tabs', () => {
    const four = lines('WHERE', '    a = 1', '    AND (b = 2)');
    expect(apply(four, { conditionBracketStyle: 'expand' })).toBe(
      lines('WHERE', '    a = 1', '    AND (', '        b = 2', '    )'),
    );
    const tabbed = lines('SELECT', '\ta', 'FROM', '\tt', 'WHERE', '\ta = 1', '\tAND (b = 2)');
    expect(apply(tabbed, { conditionBracketStyle: 'expand' })).toBe(
      lines('SELECT', '\ta', 'FROM', '\tt', 'WHERE', '\ta = 1', '\tAND (', '\t\tb = 2', '\t)'),
    );
  });
});

describe('caseCompactWidth', () => {
  it('compacts a multi-line CASE block into one line, keeping the alias and surrounding lines', () => {
    const base = fmt('select case when a = 1 then 2 else 3 end as v from t');
    expect(apply(base, { caseCompactWidth: 40 })).toBe(
      lines('SELECT', '  CASE WHEN a = 1 THEN 2 ELSE 3 END AS v', 'FROM', '  t'),
    );
  });

  it('leaves the CASE block untouched when the flattened text exceeds the width', () => {
    const base = fmt('select case when a = 1 then 2 else 3 end as v from t');
    expect(apply(base, { caseCompactWidth: 20 })).toBe(base);
  });

  it('compacts nested CASE blocks recursively (outer first when it fits, inner otherwise)', () => {
    const base = fmt('select case when a = 1 then case when b = 2 then 10 else 20 end else 30 end as v from t');
    expect(apply(base, { caseCompactWidth: 80 })).toBe(
      lines('SELECT', '  CASE WHEN a = 1 THEN CASE WHEN b = 2 THEN 10 ELSE 20 END ELSE 30 END AS v', 'FROM', '  t'),
    );
    expect(apply(base, { caseCompactWidth: 40 })).toBe(
      lines(
        'SELECT',
        '  CASE',
        '    WHEN a = 1 THEN CASE WHEN b = 2 THEN 10 ELSE 20 END',
        '    ELSE 30',
        '  END AS v',
        'FROM',
        '  t',
      ),
    );
  });

  it('merges an alias / comma that sits on the line after END back into the compacted line', () => {
    const manual = lines('SELECT', '  CASE', '    WHEN a = 1 THEN 2', '  END', '  AS v', 'FROM', '  t');
    expect(apply(manual, { caseCompactWidth: 40 })).toBe(
      lines('SELECT', '  CASE WHEN a = 1 THEN 2 END AS v', 'FROM', '  t'),
    );
  });

  it('guard: CASE blocks containing comments or multi-line strings are skipped', () => {
    const commentBase = fmt('select case when a = 1 then 2 -- c\nelse 3 end as v from t');
    expect(apply(commentBase, { caseCompactWidth: 80 })).toBe(commentBase);
    const stringBase = fmt("select case when a = 1 then 'x\ny' else 3 end as v from t");
    expect(apply(stringBase, { caseCompactWidth: 80 })).toBe(stringBase);
  });

  it('wins over case layout switches once the block is compacted', () => {
    const base = fmt('select case when a = 1 then 2 else 3 end as v from t');
    const opts: Partial<StructureOptions> = {
      caseCompactWidth: 40,
      caseWhenNewlineAfter: true,
      caseThenNewlineBefore: true,
      caseThenNewlineAfter: true,
      caseKeywordNewline: true,
    };
    expect(apply(base, opts)).toBe(lines('SELECT', '  CASE WHEN a = 1 THEN 2 ELSE 3 END AS v', 'FROM', '  t'));
  });
});

describe('CASE layout toggles', () => {
  const base = fmt('select case when a = 1 then 2 else 3 end as v from t');

  it('caseWhenNewlineAfter: condition starts on the next line, indented one level below WHEN', () => {
    expect(apply(base, { caseWhenNewlineAfter: true })).toBe(
      lines(
        'SELECT',
        '  CASE',
        '    WHEN',
        '      a = 1 THEN 2',
        '    ELSE 3',
        '  END AS v',
        'FROM',
        '  t',
      ),
    );
  });

  it('caseThenNewlineBefore: THEN starts a new line aligned with WHEN, including after a closing paren', () => {
    expect(apply(base, { caseThenNewlineBefore: true })).toBe(
      lines('SELECT', '  CASE', '    WHEN a = 1', '    THEN 2', '    ELSE 3', '  END AS v', 'FROM', '  t'),
    );
    const parenBase = fmt('select case when (a = 1 and b = 2) then 4 else 5 end from t');
    expect(apply(parenBase, { caseThenNewlineBefore: true })).toBe(
      lines(
        'SELECT',
        '  CASE',
        '    WHEN (',
        '      a = 1',
        '      AND b = 2',
        '    )',
        '    THEN 4',
        '    ELSE 5',
        '  END',
        'FROM',
        '  t',
      ),
    );
  });

  it('caseThenNewlineAfter: result expression moves to the next line indented below THEN', () => {
    expect(apply(base, { caseThenNewlineAfter: true })).toBe(
      lines(
        'SELECT',
        '  CASE',
        '    WHEN a = 1 THEN',
        '      2',
        '    ELSE 3',
        '  END AS v',
        'FROM',
        '  t',
      ),
    );
  });

  it('caseElseNewlineAfter: ELSE result moves to the next line indented below ELSE', () => {
    expect(apply(base, { caseElseNewlineAfter: true })).toBe(
      lines(
        'SELECT',
        '  CASE',
        '    WHEN a = 1 THEN 2',
        '    ELSE',
        '      3',
        '  END AS v',
        'FROM',
        '  t',
      ),
    );
  });

  it('combines caseThenNewlineBefore + caseThenNewlineAfter + caseWhenNewlineAfter', () => {
    expect(
      apply(base, { caseWhenNewlineAfter: true, caseThenNewlineBefore: true, caseThenNewlineAfter: true }),
    ).toBe(
      lines(
        'SELECT',
        '  CASE',
        '    WHEN',
        '      a = 1',
        '    THEN',
        '      2',
        '    ELSE 3',
        '  END AS v',
        'FROM',
        '  t',
      ),
    );
  });

  it('handles multiple WHEN branches and keeps each branch aligned', () => {
    const multi = fmt('select case when a = 1 and b = 2 then 3 when a = 4 then 5 else 6 end as v from t');
    expect(apply(multi, { caseThenNewlineBefore: true })).toBe(
      lines(
        'SELECT',
        '  CASE',
        '    WHEN a = 1',
        '    AND b = 2',
        '    THEN 3',
        '    WHEN a = 4',
        '    THEN 5',
        '    ELSE 6',
        '  END AS v',
        'FROM',
        '  t',
      ),
    );
  });
});

describe('caseKeywordNewline', () => {
  it('moves an inline CASE to the next line and shifts the whole block so END aligns with CASE', () => {
    const base = fmt('select a + case when x = 1 then 2 else 3 end as y from t');
    expect(apply(base, { caseKeywordNewline: true })).toBe(
      lines(
        'SELECT',
        '  a +',
        '    CASE',
        '      WHEN x = 1 THEN 2',
        '      ELSE 3',
        '    END AS y',
        'FROM',
        '  t',
      ),
    );
  });

  it('handles a nested inline CASE after THEN', () => {
    const base = fmt('select case when a = 1 then case when b = 2 then 10 else 20 end else 30 end as v from t');
    expect(apply(base, { caseKeywordNewline: true })).toBe(
      lines(
        'SELECT',
        '  CASE',
        '    WHEN a = 1 THEN',
        '      CASE',
        '        WHEN b = 2 THEN 10',
        '        ELSE 20',
        '      END',
        '    ELSE 30',
        '  END AS v',
        'FROM',
        '  t',
      ),
    );
  });

  it('leaves CASE blocks that already start a line untouched', () => {
    const base = fmt('select case when a = 1 then 2 else 3 end as v from t');
    expect(apply(base, { caseKeywordNewline: true })).toBe(base);
  });

  it('expands an inline single-line CASE block into the standard multi-line form', () => {
    const manual = lines('SELECT', '  a + CASE WHEN x = 1 THEN 2 ELSE 3 END AS y', 'FROM', '  t');
    expect(apply(manual, { caseKeywordNewline: true })).toBe(
      lines(
        'SELECT',
        '  a +',
        '    CASE',
        '      WHEN x = 1 THEN 2',
        '      ELSE 3',
        '    END AS y',
        'FROM',
        '  t',
      ),
    );
  });

  it('guard: skips inline CASE lines that contain comments and CASE starting a single line', () => {
    const commented = lines('SELECT', '  a + CASE -- note', '    WHEN x = 1 THEN 2', '  END AS y', 'FROM', '  t');
    expect(apply(commented, { caseKeywordNewline: true })).toBe(commented);
    const single = lines('SELECT', '  CASE WHEN x = 1 THEN 2 ELSE 3 END AS y', 'FROM', '  t');
    expect(apply(single, { caseKeywordNewline: true })).toBe(single);
  });

  it('does not re-expand a block compacted by caseCompactWidth', () => {
    const base = fmt('select a + case when x = 1 then 2 else 3 end as y from t');
    expect(apply(base, { caseCompactWidth: 60, caseKeywordNewline: true })).toBe(
      lines('SELECT', '  a + CASE WHEN x = 1 THEN 2 ELSE 3 END AS y', 'FROM', '  t'),
    );
  });
});

describe('insertItemsPerLine', () => {
  it('expands the column list and each VALUES tuple with trailing commas, N items per line', () => {
    const base = fmt("insert into users (id, name, age) values (1, 'a', 20), (2, 'b', 30), (3, 'c', 40)");
    expect(apply(base, { insertItemsPerLine: 2 })).toBe(
      lines(
        'INSERT INTO users (',
        '  id, name,',
        '  age',
        ')',
        'VALUES (',
        "  1, 'a',",
        '  20',
        '),',
        '(',
        "  2, 'b',",
        '  30',
        '),',
        '(',
        "  3, 'c',",
        '  40',
        ')',
      ),
    );
  });

  it('supports one item per line for column lists and tuples without a column list', () => {
    const noCols = fmt('insert into t values (1,2,3)');
    expect(apply(noCols, { insertItemsPerLine: 2 })).toBe(
      lines('INSERT INTO t', 'VALUES (', '  1, 2,', '  3', ')'),
    );
    const withCols = fmt('insert into t (a, b) values (1, 2)');
    expect(apply(withCols, { insertItemsPerLine: 1 })).toBe(
      lines('INSERT INTO t (', '  a,', '  b', ')', 'VALUES (', '  1,', '  2', ')'),
    );
  });

  it('expands only the column list for INSERT ... SELECT and keeps the SELECT untouched', () => {
    const base = fmt('insert into t (a, b) select x, y from u');
    expect(apply(base, { insertItemsPerLine: 1 })).toBe(
      lines('INSERT INTO t (', '  a,', '  b', ')', 'SELECT', '  x,', '  y', 'FROM', '  u'),
    );
  });

  it('keeps trailing clauses such as ON DUPLICATE KEY UPDATE after the tuples', () => {
    const base = fmt('insert into t (a, b) values (1, 2) on duplicate key update a = 1');
    expect(apply(base, { insertItemsPerLine: 2 })).toBe(
      lines(
        'INSERT INTO t (',
        '  a, b',
        ')',
        'VALUES (',
        '  1, 2',
        ')',
        'ON DUPLICATE KEY UPDATE',
        '  a = 1',
      ),
    );
  });

  it('guard: skips statements whose lists contain comments or multi-line strings', () => {
    const commentBase = fmt('insert into t (a, /*x*/ b) values (1, 2)');
    expect(apply(commentBase, { insertItemsPerLine: 2 })).toBe(commentBase);
    const stringBase = fmt("insert into t (a, b) values (1, 'x\ny')");
    expect(apply(stringBase, { insertItemsPerLine: 2 })).toBe(stringBase);
  });

  it('is idempotent on already-expanded INSERT statements', () => {
    const base = fmt("insert into users (id, name, age) values (1, 'a', 20), (2, 'b', 30), (3, 'c', 40)");
    const once = apply(base, { insertItemsPerLine: 2 });
    expect(apply(once, { insertItemsPerLine: 2 })).toBe(once);
  });
});

describe('expandCreateTable', () => {
  it('expands a single-line column list into one column per line', () => {
    const base = fmt('create table if not exists t (a int, b varchar(10))');
    expect(apply(base, { expandCreateTable: true })).toBe(
      lines('CREATE TABLE IF NOT EXISTS t (', '  a INT,', '  b VARCHAR(10)', ')'),
    );
  });

  it('does not split nested type / constraint parentheses', () => {
    const base = fmt('create table t (id int, price decimal(10,2), primary key (id))');
    expect(apply(base, { expandCreateTable: true })).toBe(
      lines(
        'CREATE TABLE t (',
        '  id INT,',
        '  price DECIMAL(10, 2),',
        '  PRIMARY KEY (id)',
        ')',
      ),
    );
  });

  it('guard: already multi-line CREATE TABLE, CREATE TABLE ... LIKE and CREATE TABLE ... AS SELECT are untouched', () => {
    const multi = fmt('create table users (id int, name varchar(20), age int, primary key (id))');
    expect(apply(multi, { expandCreateTable: true })).toBe(multi);
    const likeBase = fmt('create table t like u');
    expect(apply(likeBase, { expandCreateTable: true })).toBe(likeBase);
    const asBase = fmt('create table t as select a from u');
    expect(apply(asBase, { expandCreateTable: true })).toBe(asBase);
  });

  it('keeps a trailing table option suffix on the closing paren line', () => {
    const base = fmt('create table t (a int, b int) engine=innodb');
    expect(apply(base, { expandCreateTable: true })).toBe(
      lines('CREATE TABLE t (', '  a INT,', '  b INT', ') engine = innodb'),
    );
  });

  it('expands column lists that contain single-line block comments', () => {
    const base = fmt('create table t (id int /* pk */, name varchar(20))', { expressionWidth: 400 });
    expect(apply(base, { expandCreateTable: true })).toBe(
      lines('CREATE TABLE t (', '  id INT /* pk */,', '  name VARCHAR(20)', ')'),
    );
  });

  it('preserves literal spacing inside string defaults when expanding', () => {
    const base = fmt("create table t (id int, name varchar(20) default 'a  b')", { expressionWidth: 400 });
    expect(apply(base, { expandCreateTable: true })).toBe(
      lines('CREATE TABLE t (', '  id INT,', "  name VARCHAR(20) default 'a  b'", ')'),
    );
  });

  it('skips multi-line block comments instead of corrupting them', () => {
    const base = fmt('create table t (id int /* a\nb */, name varchar(20))');
    expect(apply(base, { expandCreateTable: true })).toBe(base);
  });
});

describe('overBracketNewlineBefore', () => {
  it('moves OVER ( to a new line and shifts the window contents and closing paren by one unit', () => {
    const base = fmt('select row_number() over (partition by dept order by salary desc) as rn from emp');
    expect(apply(base, { overBracketNewlineBefore: true })).toBe(
      lines(
        'SELECT',
        '  row_number() OVER',
        '    (',
        '      PARTITION BY',
        '        dept',
        '      ORDER BY',
        '        salary DESC',
        '    ) AS rn',
        'FROM',
        '  emp',
      ),
    );
  });

  it('handles several OVER clauses in the same statement', () => {
    const base = fmt(
      'select sum(x) over (partition by a order by b) as s, count(*) over (partition by c) as cc from t',
    );
    expect(apply(base, { overBracketNewlineBefore: true })).toBe(
      lines(
        'SELECT',
        '  sum(x) OVER',
        '    (',
        '      PARTITION BY',
        '        a',
        '      ORDER BY',
        '        b',
        '    ) AS s,',
        '  count(*) OVER',
        '    (',
        '      PARTITION BY',
        '        c',
        '    ) AS cc',
        'FROM',
        '  t',
      ),
    );
  });

  it('guard: OVER () and a paren already on its own line are unchanged; WINDOW clauses have no OVER', () => {
    const emptyOver = fmt('select sum(x) over () as s from t');
    expect(apply(emptyOver, { overBracketNewlineBefore: true })).toBe(emptyOver);
    const already = lines('SELECT', '  sum(x) OVER', '    (', '      a', '    )', 'FROM', '  t');
    expect(apply(already, { overBracketNewlineBefore: true })).toBe(already);
    const windowOnly = fmt('select sum(x) from t window w as (order by b)');
    expect(apply(windowOnly, { overBracketNewlineBefore: true })).toBe(windowOnly);
  });

  it('moves a single-line OVER (...) group paren to its own line', () => {
    const manual = lines('SELECT', '  sum(x) OVER (PARTITION BY a) AS s', 'FROM', '  t');
    expect(apply(manual, { overBracketNewlineBefore: true })).toBe(
      lines('SELECT', '  sum(x) OVER', '    (PARTITION BY a) AS s', 'FROM', '  t'),
    );
  });

  it('guard: skips OVER brackets containing comments', () => {
    const manual = lines('SELECT', '  sum(x) OVER (PARTITION BY a -- c', '  )', 'FROM', '  t');
    expect(apply(manual, { overBracketNewlineBefore: true })).toBe(manual);
  });
});

describe('structure layout idempotency', () => {
  it('is idempotent across every option and combined configurations', () => {
    const cases: Array<{ sql: string; opts: Partial<StructureOptions> }> = [
      { sql: fmt('select * from t where a = 1 and (b = 2)'), opts: { conditionBracketStyle: 'expand' } },
      { sql: fmt('select * from t where a = 1 and (b = 2)'), opts: { conditionBracketStyle: 'stacked' } },
      {
        sql: fmt('select case when a = 1 then 2 else 3 end as v from t'),
        opts: { caseCompactWidth: 40 },
      },
      {
        sql: fmt('select case when a = 1 then 2 else 3 end as v from t'),
        opts: { caseWhenNewlineAfter: true, caseThenNewlineBefore: true },
      },
      {
        sql: fmt('select case when a = 1 then 2 else 3 end as v from t'),
        opts: { caseThenNewlineAfter: true, caseElseNewlineAfter: true },
      },
      {
        sql: fmt('select a + case when x = 1 then 2 else 3 end as y from t'),
        opts: { caseKeywordNewline: true },
      },
      {
        sql: fmt("insert into users (id, name, age) values (1, 'a', 20), (2, 'b', 30), (3, 'c', 40)"),
        opts: { insertItemsPerLine: 2 },
      },
      {
        sql: fmt('create table if not exists t (a int, b varchar(10))'),
        opts: { expandCreateTable: true },
      },
      {
        sql: fmt('select row_number() over (partition by dept order by salary desc) as rn from emp'),
        opts: { overBracketNewlineBefore: true },
      },
    ];
    for (const c of cases) {
      const once = apply(c.sql, c.opts);
      expect(once, JSON.stringify(c.opts)).not.toBe(c.sql);
      expect(apply(once, c.opts), JSON.stringify(c.opts)).toBe(once);
    }
  });

  it('is idempotent when all structural options are combined on one query', () => {
    const sql = fmt(
      'select a + case when a = 1 then 2 else 3 end as v from t where a = 1 and (b = 2) and id in (1, 2, 3)',
    );
    const opts: Partial<StructureOptions> = {
      conditionBracketStyle: 'stacked',
      caseCompactWidth: 60,
      caseKeywordNewline: true,
      caseThenNewlineBefore: true,
      caseThenNewlineAfter: true,
      caseElseNewlineAfter: true,
      insertItemsPerLine: 0,
      expandCreateTable: false,
      overBracketNewlineBefore: true,
    };
    const once = apply(sql, opts);
    expect(apply(once, opts)).toBe(once);
  });
});
