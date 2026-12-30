import { describe, expect, it } from 'vitest';
import {
  buildFormatOptions,
  buildParamTypes,
  formatDocumentText,
  formatRangeEdit,
  formatSqlCore,
  formatStatementEdit,
  summarizeFormatError,
} from '../src/core/format';
import { DEFAULT_FORMAT_SETTINGS, type FormatSettings } from '../src/core/settings';

const editor = { tabSize: 2, insertSpaces: true };

function settings(overrides: Partial<FormatSettings> = {}): FormatSettings {
  return { ...DEFAULT_FORMAT_SETTINGS, ...overrides };
}

describe('buildFormatOptions', () => {
  it('derives indentation from editor options in editor mode', () => {
    const o = buildFormatOptions(settings(), { tabSize: 4, insertSpaces: false }, 'mysql');
    expect(o).toMatchObject({ language: 'mysql', tabWidth: 4, useTabs: true, keywordCase: 'upper', indentStyle: 'standard' });
  });

  it('uses indentSize in spaces/tabs modes and clamps invalid values', () => {
    expect(buildFormatOptions(settings({ indentMode: 'spaces', indentSize: 4 }), editor, 'sql')).toMatchObject({
      tabWidth: 4,
      useTabs: false,
    });
    expect(buildFormatOptions(settings({ indentMode: 'tabs', indentSize: 99 }), editor, 'sql')).toMatchObject({
      tabWidth: 8,
      useTabs: true,
    });
    expect(buildFormatOptions(settings({ indentSize: 0 }), { tabSize: 0, insertSpaces: true }, 'sql')).toMatchObject({
      tabWidth: 1,
    });
  });

  it('clamps expressionWidth and linesBetweenQueries and drops invalid paramTypes', () => {
    const o = buildFormatOptions(
      settings({ expressionWidth: 0, linesBetweenQueries: -5, paramTypes: { custom: [{ regex: '(' }] } }),
      editor,
      'sql',
    );
    expect(o.expressionWidth).toBe(1);
    expect(o.linesBetweenQueries).toBe(0);
    expect(o.paramTypes).toBeUndefined();
  });

  it('falls back to defaults for invalid enum values', () => {
    const o = buildFormatOptions(settings({ keywordCase: 'bogus' as never }), editor, 'sql');
    expect(o.keywordCase).toBe('upper');
  });
});

describe('buildParamTypes', () => {
  it('keeps valid settings and ignores invalid regexes / characters', () => {
    const p = buildParamTypes({
      positional: true,
      named: [':', '@', 'x'],
      custom: [{ regex: '\\$\\{[^}]+\\}' }, { regex: '' }, { regex: '[' }],
    });
    expect(p).toMatchObject({ positional: true, named: [':', '@'] });
    expect(p?.custom).toHaveLength(1);
  });
});

describe('formatDocumentText', () => {
  it('formats with default settings (upper keywords, 2 spaces)', () => {
    const r = formatDocumentText('select a,b from t where x=1 and y=2', settings(), editor, 'mysql');
    expect(r.text).toBe('SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1\n  AND y = 2');
    expect(r.changed).toBe(true);
  });

  it('is idempotent', () => {
    const first = formatDocumentText('select a,b from t where x=1 and y=2;', settings(), editor, 'mysql').text;
    const second = formatDocumentText(first, settings(), editor, 'mysql').text;
    expect(second).toBe(first);
  });

  it('separates statements by linesBetweenQueries and keeps semicolons', () => {
    expect(formatDocumentText('select 1; select 2;', settings({ linesBetweenQueries: 0 }), editor, 'mysql').text).toBe(
      'SELECT\n  1;\nSELECT\n  2;',
    );
    expect(formatDocumentText('select 1; select 2;', settings({ linesBetweenQueries: 2 }), editor, 'mysql').text).toBe(
      'SELECT\n  1;\n\n\nSELECT\n  2;',
    );
  });

  it('applies case / operator / semicolon options', () => {
    const r = formatDocumentText(
      'select count(*) from t where a+b > 1 and c = 2;',
      settings({
        keywordCase: 'lower',
        functionCase: 'upper',
        denseOperators: true,
        logicalOperatorNewline: 'after',
        newlineBeforeSemicolon: true,
      }),
      editor,
      'mysql',
    );
    expect(r.text).toContain('select');
    expect(r.text).toContain('COUNT(*)');
    expect(r.text).toContain('a+b');
    expect(r.text).toMatch(/and\n/);
    expect(r.text.trimEnd().endsWith(';')).toBe(true);
    expect(r.text.split('\n').pop()).toBe(';');
  });

  it('preserves CRLF EOL and a trailing newline', () => {
    const r = formatDocumentText('select a,\r\n  b\r\nfrom t\r\n', settings(), editor, 'mysql');
    expect(r.text).toContain('\r\n');
    expect(r.text.replace(/\r\n/g, '')).not.toContain('\n');
    expect(r.text.endsWith('\r\n')).toBe(true);
  });

  it('preserves T-SQL bracket identifiers and MySQL backticks per dialect', () => {
    expect(formatDocumentText('select top 10 [id] from [dbo].[t]', settings(), editor, 'transactsql').text).toBe(
      'SELECT\n  TOP 10 [id]\nFROM\n  [dbo].[t]',
    );
    expect(formatDocumentText('select `id` from `t` limit 10', settings(), editor, 'mysql').text).toContain('`id`');
  });

  it('returns whitespace-only input unchanged and never clears a non-empty document', () => {
    expect(formatDocumentText('   \n\t ', settings(), editor, 'sql')).toEqual({ text: '   \n\t ', changed: false });
    const comment = formatDocumentText('-- only a comment', settings(), editor, 'sql');
    expect(comment.text).toBe('-- only a comment');
  });

  it('throws on lexical errors (unterminated string)', () => {
    expect(() => formatDocumentText("SELECT 'abc", settings(), editor, 'mysql')).toThrow();
    expect(summarizeFormatError(new Error('Parse error: Unexpected "\'abc" at line 1 column 8.\nmore'))).toBe(
      'Parse error: Unexpected "\'abc" at line 1 column 8.',
    );
  });

  it('formats parseable statements and keeps a broken mid-edit statement verbatim', () => {
    const doc = "select a,b from t;\ninsert into t (a) values ('broken);\nselect c,d from u;\n";
    const out = formatDocumentText(doc, settings(), editor, 'mysql');
    expect(out.changed).toBe(true);
    expect(out.text).toBe(
      "SELECT\n  a,\n  b\nFROM\n  t;\ninsert into t (a) values ('broken);\nselect c,d from u;\n",
    );
    // A second pass is stable even though the broken statement is still present.
    expect(formatDocumentText(out.text, settings(), editor, 'mysql').changed).toBe(false);
  });

  it('respects -- sql-formatter: off/on directives and keeps protected lines verbatim', () => {
    const input = [
      'select a,b from t;',
      '-- sql-formatter: off',
      'select   1,2   from u;',
      '-- sql-formatter: on',
      'select c,d from v;',
    ].join('\n');
    const out = formatDocumentText(input, settings(), editor, 'mysql').text;
    expect(out).toContain('SELECT\n  a,\n  b\nFROM\n  t;');
    expect(out).toContain('-- sql-formatter: off\nselect   1,2   from u;\n-- sql-formatter: on');
    expect(out).toContain('SELECT\n  c,\n  d\nFROM\n  v;');
  });

  it('does not treat a directive-like string literal as a directive', () => {
    const input = "SELECT '-- sql-formatter: off' AS s, a FROM t;";
    const out = formatDocumentText(input, settings(), editor, 'mysql').text;
    expect(out).toContain("'-- sql-formatter: off'");
    expect(out).not.toContain('\nSELECT');
  });

  it('keeps the native block-comment disable region untouched', () => {
    const input = 'select a,b from t;\n/* sql-formatter-disable */\nselect   1,2   from u;\n/* sql-formatter-enable */\nselect c,d from v;';
    const out = formatDocumentText(input, settings(), editor, 'mysql').text;
    expect(out).toContain('select   1,2   from u;');
  });

  it('keeps everything after an unclosed off directive unformatted', () => {
    const input = 'select a,b from t;\n-- sql-formatter: off\nselect   1,2   from u;\nselect   3,4   from w;';
    const out = formatDocumentText(input, settings(), editor, 'mysql').text;
    expect(out).toContain('select   3,4   from w;');
  });
});

describe('formatSqlCore', () => {
  it('formats a single snippet without adding trailing newline', () => {
    const out = formatSqlCore('select a,b from t', buildFormatOptions(settings(), editor, 'mysql'), true, 'mysql');
    expect(out).toBe('SELECT\n  a,\n  b\nFROM\n  t');
  });
});

describe('formatRangeEdit', () => {
  it('formats a selection and re-indents continuation lines with the line indentation', () => {
    const doc = 'function x() {\n    select a,b from t;\n}\n';
    const start = doc.indexOf('select');
    const end = doc.indexOf(';', start);
    const edit = formatRangeEdit(doc, start, end, settings(), editor, 'mysql');
    expect(edit).not.toBeNull();
    const result = doc.slice(0, edit!.start) + edit!.newText + doc.slice(edit!.end);
    expect(result).toContain('    SELECT\n      a,\n      b\n    FROM\n      t;');
  });

  it('returns null for whitespace-only selections and when nothing changes', () => {
    expect(formatRangeEdit('SELECT a FROM t', 0, 6, settings(), editor, 'mysql')).toBeNull();
    expect(formatRangeEdit('   \n  ', 0, 6, settings(), editor, 'mysql')).toBeNull();
  });

  it('expands to complete statements when the selection is a broken fragment', () => {
    const doc = 'SELECT a, b FROM t WHERE (x = 1);\n';
    const start = doc.indexOf('b FROM');
    const end = doc.indexOf('x = 1');
    const edit = formatRangeEdit(doc, start, end, settings(), editor, 'mysql');
    // Either the fragment itself formats, or it expands to the statement; both must be valid edits.
    expect(edit).not.toBeNull();
    const result = doc.slice(0, edit!.start) + edit!.newText + doc.slice(edit!.end);
    expect(result).toContain('SELECT');
  });

  it('returns null instead of throwing when the selection sits inside an unparseable statement', () => {
    const doc = "select a,b from t;\ninsert into t (a) values ('broken);\nselect c,d from u;\n";
    const start = doc.indexOf('broken');
    expect(() => formatRangeEdit(doc, start, start + 6, settings(), editor, 'mysql')).not.toThrow();
    expect(formatRangeEdit(doc, start, start + 6, settings(), editor, 'mysql')).toBeNull();
  });
});

describe('formatStatementEdit', () => {
  it('formats only the statement under the cursor and preserves indentation', () => {
    const doc = 'select 1;\n  select a,b from t;\nselect 2;\n';
    const cursor = doc.indexOf('b from');
    const edit = formatStatementEdit(doc, cursor, settings(), editor, 'mysql');
    expect(edit).not.toBeNull();
    const result = doc.slice(0, edit!.start) + edit!.newText + doc.slice(edit!.end);
    expect(result).toBe('select 1;\n  SELECT\n    a,\n    b\n  FROM\n    t;\nselect 2;\n');
  });

  it('returns null when there is no statement', () => {
    expect(formatStatementEdit('   \n\n', 0, settings(), editor, 'mysql')).toBeNull();
  });
});
