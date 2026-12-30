/* Minimal in-memory mock of the VS Code API used by adapter smoke tests. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Disposable = { dispose(): void };

export class Position {
  constructor(
    public line: number,
    public character: number,
  ) {}
}

export class Range {
  start: Position;
  end: Position;
  constructor(a: Position | number, b: Position | number, c?: number, d?: number) {
    if (typeof a === 'number' && typeof b === 'number') {
      this.start = new Position(a, b);
      this.end = new Position(c ?? a, d ?? b);
    } else {
      this.start = a as Position;
      this.end = b as Position;
    }
  }
}

export class Selection extends Range {
  anchor: Position;
  active: Position;
  constructor(anchor: Position, active: Position) {
    super(anchor, active);
    this.anchor = anchor;
    this.active = active;
  }
  get isEmpty(): boolean {
    return this.anchor.line === this.active.line && this.anchor.character === this.active.character;
  }
}

export class TextEdit {
  constructor(
    public range: Range,
    public newText: string,
  ) {}
  static replace(range: Range, newText: string): TextEdit {
    return new TextEdit(range, newText);
  }
}

export class WorkspaceEdit {
  entries: { uri: Uri; range: Range; newText: string }[] = [];
  replace(uri: Uri, range: Range, newText: string): void {
    this.entries.push({ uri, range, newText });
  }
}

export const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 } as const;

export const CompletionItemKind = {
  Text: 0,
  Method: 1,
  Function: 2,
  Constructor: 3,
  Field: 4,
  Variable: 5,
  Class: 6,
  Interface: 7,
  Module: 8,
  Property: 9,
  Unit: 10,
  Value: 11,
  Enum: 12,
  Keyword: 13,
  Snippet: 14,
  Color: 15,
  File: 16,
  Reference: 17,
  Folder: 18,
  EnumMember: 19,
  Constant: 20,
  Struct: 21,
  Event: 22,
  Operator: 23,
  TypeParameter: 24,
  User: 25,
  Issue: 26,
} as const;

export class SnippetString {
  constructor(public value: string) {}
}

export class CompletionItem {
  detail?: string;
  documentation?: unknown;
  sortText?: string;
  filterText?: string;
  insertText?: string | SnippetString;
  constructor(
    public label: string,
    public kind?: number,
  ) {}
}

export class Diagnostic {
  source?: string;
  code?: string;
  constructor(
    public range: Range,
    public message: string,
    public severity: number,
  ) {}
}

export class MarkdownString {
  value: string;
  constructor(value = '') {
    this.value = value;
  }
  appendMarkdown(text: string): MarkdownString {
    this.value += text;
    return this;
  }
}

export class Uri {
  scheme = 'file';
  constructor(
    public fsPath: string,
    public raw = false,
  ) {}
  get path(): string {
    return this.fsPath;
  }
  toString(): string {
    return this.raw ? this.fsPath : 'file:///' + this.fsPath.replace(/\\/g, '/');
  }
  static file(fsPath: string): Uri {
    return new Uri(fsPath);
  }
  static parse(value: string): Uri {
    return new Uri(value.replace(/^file:\/\/\//, ''), true);
  }
}

export const env = { language: 'en', version: '1.85.0-mock' };
export const StatusBarAlignment = { Left: 1, Right: 2 } as const;
export const ConfigurationTarget = { Global: 1, Workspace: 2, WorkspaceFolder: 3 } as const;

export interface MockDocument {
  uri: Uri;
  fileName: string;
  languageId: string;
  version: number;
  isUntitled: boolean;
  lineCount: number;
  getText(range?: Range): string;
  positionAt(offset: number): Position;
  offsetAt(position: Position): number;
  _setText(text: string): void;
  _lineStarts: number[];
  _text: string;
}

export function makeDocument(fileName: string, languageId: string, text: string): MockDocument {
  const uri = Uri.file(fileName);
  const doc: MockDocument = {
    uri,
    fileName,
    languageId,
    version: 1,
    isUntitled: false,
    _lineStarts: [0],
    lineCount: 1,
    _setText(next: string) {
      this._text = next;
      this.version++;
      const starts = [0];
      for (let i = 0; i < next.length; i++) if (next.charCodeAt(i) === 10) starts.push(i + 1);
      this._lineStarts = starts;
      this.lineCount = starts.length;
    },
    getText(range?: Range) {
      if (!range) return this._text;
      return this._text.slice(this.offsetAt(range.start), this.offsetAt(range.end));
    },
    positionAt(offset: number) {
      const off = Math.max(0, Math.min(this._text.length, offset));
      let lo = 0;
      let hi = this._lineStarts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (this._lineStarts[mid] <= off) lo = mid;
        else hi = mid - 1;
      }
      return new Position(lo, off - this._lineStarts[lo]);
    },
    offsetAt(position: Position) {
      const line = Math.max(0, Math.min(this._lineStarts.length - 1, position.line));
      return Math.min(this._text.length, this._lineStarts[line] + position.character);
    },
    _text: text,
  };
  doc._setText(text);
  doc.version = 1;
  return doc;
}

// ---------- package.json defaults ----------
const packageJson = JSON.parse(readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8')) as {
  contributes: { configuration: { properties: Record<string, { default?: unknown }> } };
};
const sqlkitDefaults: Record<string, unknown> = {};
for (const [key, schema] of Object.entries(packageJson.contributes.configuration.properties)) {
  if (key.startsWith('sqlkit.')) sqlkitDefaults[key.slice('sqlkit.'.length)] = schema.default;
}

const configStore = new Map<string, Record<string, unknown>>();
export const __configUpdates: { key: string; value: unknown; target?: number }[] = [];

function getConfiguration(section?: string, _scope?: unknown) {
  const sec = section ?? '';
  return {
    get<T>(key: string, defaultValue?: T): T {
      const store = configStore.get(sec) ?? {};
      if (Object.prototype.hasOwnProperty.call(store, key)) return store[key] as T;
      if (sec === 'sqlkit' && Object.prototype.hasOwnProperty.call(sqlkitDefaults, key)) {
        return sqlkitDefaults[key] as T;
      }
      if (sec === 'editor') {
        if (key === 'tabSize') return 2 as T;
        if (key === 'insertSpaces') return true as T;
      }
      return defaultValue as T;
    },
    async update(key: string, value: unknown, target?: number): Promise<void> {
      const store = configStore.get(sec) ?? {};
      store[key] = value;
      configStore.set(sec, store);
      __configUpdates.push({ key: `${sec}.${key}`, value, target });
      if (sec === 'sqlkit') {
        fireConfigChange([`${sec}.${key}`]);
      }
    },
  };
}

// ---------- events / registries ----------
type Listener<T> = (e: T) => void;
function emitter<T>() {
  const listeners: Listener<T>[] = [];
  return {
    listeners,
    event: (fn: Listener<T>): Disposable => {
      listeners.push(fn);
      return { dispose: () => listeners.splice(listeners.indexOf(fn), 1) };
    },
    fire: (e: T) => {
      for (const l of [...listeners]) l(e);
    },
  };
}

const onActiveEditor = emitter<unknown>();
const onOpenDoc = emitter<MockDocument>();
const onChangeDoc = emitter<{ document: MockDocument; contentChanges: unknown[] }>();
const onSaveDoc = emitter<MockDocument>();
const onCloseDoc = emitter<MockDocument>();
const onWillSave = emitter<{ document: MockDocument; waitUntil: (p: Thenable<unknown>) => void }>();
const onConfigChange = emitter<{ affectsConfiguration: (section: string) => boolean }>();

function fireConfigChange(keys: string[]): void {
  onConfigChange.fire({
    affectsConfiguration: (section: string) => keys.some((k) => k === section || k.startsWith(section + '.') || section.startsWith(k + '.')),
  });
}

export const __outputLines: string[] = [];
export const __messages: { kind: string; text: string }[] = [];
export const __messageResponses: (string | undefined)[] = [];
export const __quickPickResponses: unknown[] = [];
export const __statusBarItems: MockStatusBarItem[] = [];
export const __diagnosticCollections: MockDiagnosticCollection[] = [];
export const __formatProviders: unknown[] = [];
export const __completionProviders: { provider: unknown; triggerCharacters: string[] }[] = [];
export const __documents: MockDocument[] = [];
export const __commands = new Map<string, (...args: unknown[]) => unknown>();
export const __context: Record<string, unknown> = {};
export const __workspaceEdits: WorkspaceEdit[] = [];

interface MockStatusBarItem {
  text: string;
  tooltip: unknown;
  command: unknown;
  name: string;
  visible: boolean;
  show(): void;
  hide(): void;
  dispose(): void;
}

interface MockDiagnosticCollection {
  name: string;
  map: Map<string, { range: Range; message: string; severity: number; code?: string; source?: string }[]>;
  set(uri: Uri, diags: unknown[]): void;
  delete(uri: Uri): void;
  clear(): void;
  dispose(): void;
}

export const window = {
  activeTextEditor: undefined as unknown,
  createOutputChannel(name: string) {
    return {
      name,
      appendLine: (line: string) => __outputLines.push(line),
      show: () => undefined,
      dispose: () => undefined,
    };
  },
  createStatusBarItem(_alignment?: number, _priority?: number): MockStatusBarItem {
    const item: MockStatusBarItem = {
      text: '',
      tooltip: undefined,
      command: undefined,
      name: '',
      visible: false,
      show() {
        item.visible = true;
      },
      hide() {
        item.visible = false;
      },
      dispose: () => undefined,
    };
    __statusBarItems.push(item);
    return item;
  },
  showInformationMessage(message: string): Promise<string | undefined> {
    __messages.push({ kind: 'info', text: message });
    return Promise.resolve(__messageResponses.shift());
  },
  showWarningMessage(message: string): Promise<string | undefined> {
    __messages.push({ kind: 'warning', text: message });
    return Promise.resolve(__messageResponses.shift());
  },
  showErrorMessage(message: string): Promise<string | undefined> {
    __messages.push({ kind: 'error', text: message });
    return Promise.resolve(__messageResponses.shift());
  },
  showQuickPick(items: unknown): Promise<unknown> {
    const next = __quickPickResponses.shift();
    if (typeof next === 'function') return Promise.resolve((next as (items: unknown) => unknown)(items));
    return Promise.resolve(next);
  },
  onDidChangeActiveTextEditor: onActiveEditor.event,
};

export const workspace = {
  get textDocuments(): MockDocument[] {
    return __documents;
  },
  get workspaceFolders(): unknown {
    return undefined;
  },
  getConfiguration,
  onDidOpenTextDocument: onOpenDoc.event,
  onDidChangeTextDocument: onChangeDoc.event,
  onDidSaveTextDocument: onSaveDoc.event,
  onDidCloseTextDocument: onCloseDoc.event,
  onWillSaveTextDocument: onWillSave.event,
  onDidChangeConfiguration: onConfigChange.event,
  async applyEdit(edit: WorkspaceEdit): Promise<boolean> {
    __workspaceEdits.push(edit);
    const byUri = new Map<string, { uri: Uri; range: Range; newText: string }[]>();
    for (const entry of edit.entries) {
      const key = entry.uri.toString();
      byUri.set(key, [...(byUri.get(key) ?? []), entry]);
    }
    for (const [key, entries] of byUri) {
      const doc = __documents.find((d) => d.uri.toString() === key);
      if (!doc) continue;
      let text = doc.getText();
      for (const entry of entries.sort((a, b) => doc.offsetAt(b.range.start) - doc.offsetAt(a.range.start))) {
        const s = doc.offsetAt(entry.range.start);
        const e = doc.offsetAt(entry.range.end);
        text = text.slice(0, s) + entry.newText + text.slice(e);
      }
      doc._setText(text);
    }
    return true;
  },
};

export const commands = {
  registerCommand(id: string, callback: (...args: unknown[]) => unknown): Disposable {
    __commands.set(id, callback);
    return { dispose: () => __commands.delete(id) };
  },
  async executeCommand(id: string, ...args: unknown[]): Promise<unknown> {
    if (id === 'setContext') {
      __context[args[0] as string] = args[1];
      return undefined;
    }
    if (id === 'vscode.open') return undefined;
    const cb = __commands.get(id);
    if (cb) return cb(...args);
    return undefined;
  },
};

export const languages = {
  createDiagnosticCollection(name: string): MockDiagnosticCollection {
    const col: MockDiagnosticCollection = {
      name,
      map: new Map(),
      set(uri: Uri, diags: unknown[]) {
        col.map.set(uri.toString(), diags as MockDiagnosticCollection['map'] extends Map<string, infer V> ? V : never);
      },
      delete(uri: Uri) {
        col.map.delete(uri.toString());
      },
      clear() {
        col.map.clear();
      },
      dispose: () => undefined,
    };
    __diagnosticCollections.push(col);
    return col;
  },
  registerDocumentFormattingEditProvider(_selector: unknown, provider: unknown): Disposable {
    __formatProviders.push(provider);
    return { dispose: () => undefined };
  },
  registerDocumentRangeFormattingEditProvider(_selector: unknown, provider: unknown): Disposable {
    return { dispose: () => undefined };
  },
  registerCompletionItemProvider(_selector: unknown, provider: unknown, ...triggerCharacters: string[]): Disposable {
    __completionProviders.push({ provider, triggerCharacters });
    return { dispose: () => undefined };
  },
};

// ---------- test helpers ----------
export function __reset(): void {
  __outputLines.length = 0;
  __messages.length = 0;
  __messageResponses.length = 0;
  __quickPickResponses.length = 0;
  __statusBarItems.length = 0;
  __diagnosticCollections.length = 0;
  __formatProviders.length = 0;
  __completionProviders.length = 0;
  __documents.length = 0;
  __commands.clear();
  __workspaceEdits.length = 0;
  __configUpdates.length = 0;
  configStore.clear();
  for (const key of Object.keys(__context)) delete __context[key];
  window.activeTextEditor = undefined;
  onActiveEditor.listeners.length = 0;
  onOpenDoc.listeners.length = 0;
  onChangeDoc.listeners.length = 0;
  onSaveDoc.listeners.length = 0;
  onCloseDoc.listeners.length = 0;
  onWillSave.listeners.length = 0;
  onConfigChange.listeners.length = 0;
}

export function __setActiveEditor(editor: unknown): void {
  window.activeTextEditor = editor;
  onActiveEditor.fire(editor);
}

export function __fireOpenDocument(doc: MockDocument): void {
  if (!__documents.includes(doc)) __documents.push(doc);
  onOpenDoc.fire(doc);
}

export function __fireChangeDocument(doc: MockDocument, newText: string): void {
  doc._setText(newText);
  onChangeDoc.fire({ document: doc, contentChanges: [{ text: newText }] });
}

export function __fireSaveDocument(doc: MockDocument): void {
  onSaveDoc.fire(doc);
}

export function __willSaveWaitUntil(doc: MockDocument): Promise<unknown[]> {
  const promises: Promise<unknown>[] = [];
  onWillSave.fire({ document: doc, waitUntil: (p) => promises.push(p as Promise<unknown>) });
  return Promise.all(promises);
}

export function __fireCloseDocument(doc: MockDocument): void {
  const idx = __documents.indexOf(doc);
  if (idx >= 0) __documents.splice(idx, 1);
  onCloseDoc.fire(doc);
}
