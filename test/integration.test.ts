import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as mock from './mocks/vscode';
import { activate } from '../src/extension';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let context: { subscriptions: { dispose(): void }[] };

function setup(docs: mock.MockDocument[] = []): void {
  mock.__reset();
  for (const doc of docs) mock.__documents.push(doc);
  context = { subscriptions: [] };
  activate(context as never);
}

function makeEditor(doc: mock.MockDocument, line = 0, character = 0): unknown {
  const pos = new mock.Position(line, character);
  const sel = new mock.Selection(pos, pos);
  return {
    document: doc,
    selection: sel,
    selections: [sel],
    options: { tabSize: 2, insertSpaces: true },
  };
}

function latestDiagnostics(): mock.Diagnostic[] {
  const col = mock.__diagnosticCollections[0];
  if (!col) return [];
  const values = Array.from(col.map.values());
  return values.length ? values[0] : [];
}

function statusBarText(): string {
  return mock.__statusBarItems[0]?.text ?? '';
}

beforeEach(() => {
  mock.__reset();
});

afterEach(() => {
  for (const d of context?.subscriptions ?? []) d.dispose();
});

describe('extension wiring', () => {
  it('registers formatter providers, commands and updates the SQL context key', () => {
    const doc = mock.makeDocument('D:/work/query.sql', 'sql', 'select 1;');
    setup([doc]);
    expect(mock.__formatProviders).toHaveLength(1);
    expect(Array.from(mock.__commands.keys())).toEqual(
      expect.arrayContaining([
        'sqlkit.formatDocument',
        'sqlkit.formatSelection',
        'sqlkit.formatStatement',
        'sqlkit.validateDocument',
        'sqlkit.selectDialect',
        'sqlkit.applyPreset',
        'sqlkit.showOutput',
        'sqlkit.statusMenu',
      ]),
    );
    expect(mock.__context['sqlkit.isSqlDocument']).toBe(false);

    mock.__setActiveEditor(makeEditor(doc));
    expect(mock.__context['sqlkit.isSqlDocument']).toBe(true);
    expect(mock.__statusBarItems[0].visible).toBe(true);
  });

  it('provides formatted text edits and applies the Format Document command', async () => {
    const doc = mock.makeDocument('D:/work/format.sql', 'sql', 'select a,b from t where x=1 and y=2');
    setup([doc]);
    mock.__setActiveEditor(makeEditor(doc));

    const provider = mock.__formatProviders[0] as {
      provideDocumentFormattingEdits(doc: unknown, options: unknown, token: unknown): { newText: string }[];
    };
    const edits = provider.provideDocumentFormattingEdits(
      doc,
      { tabSize: 2, insertSpaces: true, eol: 2 },
      { isCancellationRequested: false },
    );
    expect(edits).toHaveLength(1);
    expect(edits[0].newText).toBe('SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1\n  AND y = 2');

    await mock.commands.executeCommand('sqlkit.formatDocument');
    expect(doc.getText()).toBe('SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1\n  AND y = 2');
  });

  it('formats the current statement only (command)', async () => {
    const text = 'select 1;\n  select a,b from t;\nselect 2;';
    const doc = mock.makeDocument('D:/work/stmt.sql', 'sql', text);
    mock.__documents.push(doc);
    context = { subscriptions: [] };
    activate(context as never);
    const cursor = text.indexOf('b from');
    mock.__setActiveEditor(makeEditor(doc, 1, cursor - text.indexOf('\n') - 1));

    await mock.commands.executeCommand('sqlkit.formatStatement');
    expect(doc.getText()).toBe('select 1;\n  SELECT\n    a,\n    b\n  FROM\n    t;\nselect 2;');
  });

  it('shows a message when Format Selection is invoked without a selection', async () => {
    const doc = mock.makeDocument('D:/work/sel.sql', 'sql', 'select 1;');
    mock.__documents.push(doc);
    context = { subscriptions: [] };
    activate(context as never);
    mock.__setActiveEditor(makeEditor(doc));
    await mock.commands.executeCommand('sqlkit.formatSelection');
    expect(mock.__messages.some((m) => m.text.includes('Select the SQL you want to format'))).toBe(true);
  });

  it('formats on save when sqlkit.format.onSave is enabled', async () => {
    const doc = mock.makeDocument('D:/work/save.sql', 'mysql', 'select a,b from t;');
    setup([doc]);
    await mock.workspace.getConfiguration('sqlkit').update('format.onSave', true, mock.ConfigurationTarget.Global);
    mock.__setActiveEditor(makeEditor(doc));
    const edits = await mock.__willSaveWaitUntil(doc);
    const flat = (edits[0] as { newText: string }[] | undefined) ?? [];
    expect(flat).toHaveLength(1);
    expect(flat[0].newText).toBe('SELECT\n  a,\n  b\nFROM\n  t;');
  });

  it('applies SQLinForm-style formatting settings read from configuration', async () => {
    const doc = mock.makeDocument('D:/work/style.sql', 'mysql', 'select a as x, bbbb as yy from t;');
    setup([doc]);
    await mock.workspace.getConfiguration('sqlkit').update('format.alignAliases', true, mock.ConfigurationTarget.Global);
    mock.__setActiveEditor(makeEditor(doc));
    await mock.commands.executeCommand('sqlkit.formatDocument');
    expect(doc.getText()).toBe('SELECT\n  a    AS x,\n  bbbb AS yy\nFROM\n  t;');
  });

  it('applies the new clause and structure settings from configuration', async () => {
    const doc = mock.makeDocument(
      'D:/work/style2.sql',
      'mysql',
      'select a from t where x = 1 and y = 2;',
    );
    setup([doc]);
    const config = mock.workspace.getConfiguration('sqlkit');
    await config.update('format.newlineAfterWhere', false, mock.ConfigurationTarget.Global);
    await config.update('format.indentWhereLogicalOperators', true, mock.ConfigurationTarget.Global);
    await config.update('format.bracketSpacing', 'oneInside', mock.ConfigurationTarget.Global);
    await config.update('format.insertItemsPerLine', 1, mock.ConfigurationTarget.Global);
    await config.update('format.caseThenNewlineBefore', true, mock.ConfigurationTarget.Global);
    await config.update('format.initialIndent', 2, mock.ConfigurationTarget.Global);
    mock.__setActiveEditor(makeEditor(doc));
    await mock.commands.executeCommand('sqlkit.formatDocument');
    expect(doc.getText()).toBe('  SELECT\n    a\n  FROM\n    t\n  WHERE x = 1\n      AND y = 2;');
  });
});

describe('validation integration', () => {
  it('publishes diagnostics after opening a file and updates the status bar', async () => {
    const doc = mock.makeDocument('D:/work/bad.sql', 'sql', 'DELETE FROM users;');
    setup([doc]);
    mock.__setActiveEditor(makeEditor(doc));
    await sleep(30);

    const diags = latestDiagnostics();
    expect(diags).toHaveLength(1);
    expect(diags[0].code).toBe('lint.dml-without-where');
    expect(diags[0].severity).toBe(mock.DiagnosticSeverity.Warning);
    expect(statusBarText()).toContain('$(warning) 1');

    // Fix the statement: debounced revalidation clears diagnostics.
    await mock.workspace.getConfiguration('sqlkit').update('lint.delay', 20, mock.ConfigurationTarget.Global);
    await sleep(250);
    mock.__fireChangeDocument(doc, 'DELETE FROM users WHERE id = 1;');
    await sleep(80);
    expect(latestDiagnostics()).toHaveLength(0);
    expect(statusBarText()).toContain('$(check)');
  });

  it('reports parser errors for MySQL and summarizes on manual validation', async () => {
    const doc = mock.makeDocument('D:/work/mysql.sql', 'mysql', 'SELECT FROM users;');
    setup([doc]);
    mock.__setActiveEditor(makeEditor(doc));
    await sleep(30);

    const diags = latestDiagnostics();
    expect(diags).toHaveLength(1);
    expect(diags[0].code).toBe('syntax.parse');
    expect(diags[0].severity).toBe(mock.DiagnosticSeverity.Error);
    expect(statusBarText()).toContain('$(error) 1');

    await mock.commands.executeCommand('sqlkit.validateDocument');
    expect(mock.__messages.some((m) => m.kind === 'info' && m.text.includes('SQL check: 1 error(s)'))).toBe(true);
  });

  it('auto-detects MySQL from backticks and switches to PostgreSQL via Select Dialect', async () => {
    const doc = mock.makeDocument('D:/work/detect.sql', 'sql', 'SELECT `id` FROM `t` LIMIT 1, 2;');
    setup([doc]);
    mock.__setActiveEditor(makeEditor(doc));
    await sleep(30);
    expect(latestDiagnostics()).toHaveLength(0);
    expect(statusBarText()).toContain('MySQL');

    mock.__quickPickResponses.push((items: { label: string; value: string }[]) => items.find((i) => i.value === 'postgresql'));
    await mock.commands.executeCommand('sqlkit.selectDialect');
    expect(mock.__configUpdates.some((u) => u.key === 'sqlkit.dialect' && u.value === 'postgresql')).toBe(true);
    expect(mock.__messages.some((m) => m.text.includes('SQL dialect set to PostgreSQL'))).toBe(true);

    // Config change schedules a refresh; LIMIT 1, 2 is invalid in PostgreSQL.
    await sleep(250);
    const diags = latestDiagnostics();
    expect(diags.length).toBeGreaterThanOrEqual(1);
    expect(diags[0].code).toBe('syntax.parse');
    expect(statusBarText()).toContain('PostgreSQL');
  });

  it('applies a formatting preset by writing workspace-level settings', async () => {
    const doc = mock.makeDocument('D:/work/preset.sql', 'mysql', 'select 1;');
    setup([doc]);
    mock.__quickPickResponses.push((items: { label: string; id: string }[]) => items.find((i) => i.id === 'keywordLower'));
    await mock.commands.executeCommand('sqlkit.applyPreset');
    const updates = mock.__configUpdates.filter((u) => u.key.startsWith('sqlkit.format.'));
    expect(updates.length).toBeGreaterThanOrEqual(8);
    expect(updates.every((u) => u.value !== undefined)).toBe(true);
    expect(updates.some((u) => u.key === 'sqlkit.format.keywordCase' && u.value === 'lower')).toBe(true);
    expect(mock.__messages.some((m) => m.text.includes('Applied formatting preset'))).toBe(true);
  });

  it('reports lexical errors even in dialects without a parser', async () => {
    const doc = mock.makeDocument('D:/work/snow.sql', 'snowflake', "SELECT 'oops FROM t;");
    setup([doc]);
    mock.__setActiveEditor(makeEditor(doc));
    await sleep(30);
    const diags = latestDiagnostics();
    expect(diags).toHaveLength(1);
    expect(diags[0].code).toBe('syntax.lexical');
    expect(statusBarText()).toContain('Snowflake');
  });

  it('registers a completion provider and suggests tables, columns and snippets', async () => {
    const doc = mock.makeDocument(
      'D:/work/complete.sql',
      'mysql',
      'CREATE TABLE users (id INT, name VARCHAR(50));\nSELECT * FROM us',
    );
    setup([doc]);
    mock.__setActiveEditor(makeEditor(doc));
    expect(mock.__completionProviders).toHaveLength(1);
    expect(mock.__completionProviders[0].triggerCharacters).toEqual(['.']);

    const provider = mock.__completionProviders[0].provider as {
      provideCompletionItems(
        document: unknown,
        position: unknown,
      ): { label: string; kind?: number; detail?: string; insertText?: unknown }[] | undefined;
    };
    const items = provider.provideCompletionItems(doc, doc.positionAt(doc.getText().length)) ?? [];
    const table = items.find((item) => item.label === 'users');
    expect(table).toBeDefined();
    expect(table?.kind).toBe(mock.CompletionItemKind.Struct);
    expect(table?.detail).toBe('Table');

    const qualified = mock.makeDocument(
      'D:/work/qualified.sql',
      'mysql',
      'CREATE TABLE users (id INT, name VARCHAR(50));\nSELECT u.na FROM users u',
    );
    const columnAt = qualified.getText().indexOf('u.na') + 'u.na'.length;
    const columnItems = provider.provideCompletionItems(qualified, qualified.positionAt(columnAt)) ?? [];
    expect(columnItems.map((item) => item.label)).toEqual(['name']);
    expect(columnItems[0].detail).toBe('Column');

    const snippet = mock.makeDocument('D:/work/snippet.sql', 'mysql', 'sel');
    const snippetItems = provider.provideCompletionItems(snippet, snippet.positionAt(3)) ?? [];
    const snippetItem = snippetItems.find((item) => item.detail === 'Snippet');
    expect(snippetItem?.insertText).toBeInstanceOf(mock.SnippetString);
    expect(snippetItems.some((item) => item.label === 'SELECT')).toBe(true);

    const stringDoc = mock.makeDocument('D:/work/string.sql', 'mysql', "SELECT 'not closed");
    expect(provider.provideCompletionItems(stringDoc, stringDoc.positionAt(stringDoc.getText().length))).toBeUndefined();

    await mock.workspace.getConfiguration('sqlkit').update('completion.enable', false);
    expect(provider.provideCompletionItems(snippet, snippet.positionAt(3))).toBeUndefined();
  });

  it('localizes completion details in Chinese by default', () => {
    mock.env.language = 'zh-cn';
    try {
      const doc = mock.makeDocument(
        'D:/work/complete-zh.sql',
        'mysql',
        'CREATE TABLE users (id INT);\nSELECT * FROM us',
      );
      setup([doc]);
      const provider = mock.__completionProviders[0].provider as {
        provideCompletionItems(document: unknown, position: unknown): { label: string; detail?: string }[] | undefined;
      };
      const items = provider.provideCompletionItems(doc, doc.positionAt(doc.getText().length)) ?? [];
      expect(items.find((item) => item.label === 'users')?.detail).toBe('表');

      const keywordDoc = mock.makeDocument('D:/work/complete-zh-2.sql', 'mysql', 'sel');
      const keywordItems = provider.provideCompletionItems(keywordDoc, keywordDoc.positionAt(3)) ?? [];
      expect(keywordItems.find((item) => item.label === 'SELECT')?.detail).toBe('关键字');
      expect(keywordItems.find((item) => item.detail === '代码片段')).toBeDefined();
    } finally {
      mock.env.language = 'en';
    }
  });
});
