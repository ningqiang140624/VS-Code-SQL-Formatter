import * as vscode from 'vscode';
import {
  formatDocumentText,
  formatRangeEdit,
  formatStatementEdit,
  summarizeFormatError,
} from '../core/format';
import type { SqlLanguage } from '../core/dialects';
import type { Locale } from '../core/messages';
import { detectForDocument, editorOptionsFor, isSqlDocument, readFormatSettings } from './config';
import { ui } from './i18n';

export interface FormattingServiceDeps {
  locale: Locale;
  log: (message: string) => void;
  showOutput: () => void;
}

/**
 * Thin VS Code adapter around the pure formatter core: computes TextEdits for
 * document / range / statement formatting and implements the format commands.
 */
export class FormattingService {
  constructor(private readonly deps: FormattingServiceDeps) {}

  private log(message: string): void {
    this.deps.log(message);
  }

  private showFormatError(err: unknown, language: SqlLanguage): void {
    const summary = summarizeFormatError(err);
    const full = err instanceof Error ? err.message : String(err);
    this.log(`[format] ERROR dialect=${language}: ${full.slice(0, 2000)}`);
    const action = ui(this.deps.locale, 'btn.showOutput');
    void vscode.window.showErrorMessage(ui(this.deps.locale, 'err.formatFailed', { message: summary }), action).then((choice) => {
      if (choice === action) this.deps.showOutput();
    });
  }

  private async confirmLargeFile(document: vscode.TextDocument, limitKB: number): Promise<boolean> {
    const sizeKB = Math.ceil(document.getText().length / 1024);
    const formatBtn = ui(this.deps.locale, 'btn.formatAnyway');
    const choice = await vscode.window.showWarningMessage(
      ui(this.deps.locale, 'warn.tooLarge.format', { size: sizeKB, limit: limitKB }),
      { modal: true },
      formatBtn,
    );
    return choice === formatBtn;
  }

  private buildDocumentEdits(
    document: vscode.TextDocument,
    options: { tabSize: number; insertSpaces: boolean },
    allowLarge: boolean,
    silent: boolean,
  ): vscode.TextEdit[] {
    const settings = readFormatSettings(document.uri);
    if (!settings.enable) {
      if (!silent) void vscode.window.showInformationMessage(ui(this.deps.locale, 'info.formatDisabled'));
      return [];
    }
    const text = document.getText();
    if (!allowLarge && text.length > settings.maxFileSizeKB * 1024) {
      this.log(
        `[format] skipped: file size ${Math.ceil(text.length / 1024)} KB exceeds sqlkit.format.maxFileSizeKB (${settings.maxFileSizeKB} KB)`,
      );
      return [];
    }

    const detection = detectForDocument(document);
    try {
      const result = formatDocumentText(text, settings, options, detection.language);
      this.log(
        `[format] document file=${document.fileName} dialect=${detection.language} via=${detection.source} (${detection.evidence}) changed=${result.changed}`,
      );
      if (!result.changed) return [];
      const fullRange = new vscode.Range(document.positionAt(0), document.positionAt(text.length));
      return [vscode.TextEdit.replace(fullRange, result.text)];
    } catch (err) {
      if (silent) {
        this.log(`[format] onSave skipped (parse/format error): ${summarizeFormatError(err)}`);
      } else {
        this.showFormatError(err, detection.language);
      }
      return [];
    }
  }

  /** DocumentFormattingEditProvider entry point (also used by format-on-save and the format command). */
  provideDocumentFormattingEdits(
    document: vscode.TextDocument,
    options: { tabSize: number; insertSpaces: boolean },
    allowLarge = false,
    silent = false,
  ): vscode.TextEdit[] {
    return this.buildDocumentEdits(
      document,
      { tabSize: options.tabSize, insertSpaces: options.insertSpaces },
      allowLarge,
      silent,
    );
  }

  /** DocumentRangeFormattingEditProvider entry point. */
  provideDocumentRangeFormattingEdits(
    document: vscode.TextDocument,
    range: vscode.Range,
    options: { tabSize: number; insertSpaces: boolean },
    allowLarge = false,
  ): vscode.TextEdit[] {
    const settings = readFormatSettings(document.uri);
    if (!settings.enable) return [];
    const text = document.getText();
    if (!allowLarge && text.length > settings.maxFileSizeKB * 1024) {
      this.log(
        `[format] skipped selection: file size ${Math.ceil(text.length / 1024)} KB exceeds sqlkit.format.maxFileSizeKB (${settings.maxFileSizeKB} KB)`,
      );
      return [];
    }
    const detection = detectForDocument(document);
    try {
      const edit = formatRangeEdit(
        text,
        document.offsetAt(range.start),
        document.offsetAt(range.end),
        settings,
        { tabSize: options.tabSize, insertSpaces: options.insertSpaces },
        detection.language,
      );
      if (!edit) return [];
      return [
        vscode.TextEdit.replace(
          new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end)),
          edit.newText,
        ),
      ];
    } catch (err) {
      this.showFormatError(err, detection.language);
      return [];
    }
  }

  /** Called from onWillSaveTextDocument when sqlkit.format.onSave is enabled. */
  formatOnSaveEdits(document: vscode.TextDocument): vscode.TextEdit[] {
    if (!isSqlDocument(document)) return [];
    const settings = readFormatSettings(document.uri);
    if (!settings.enable || !settings.onSave) return [];
    const text = document.getText();
    if (text.length > settings.maxFileSizeKB * 1024) {
      this.log(
        `[format] onSave skipped: file size ${Math.ceil(text.length / 1024)} KB exceeds sqlkit.format.maxFileSizeKB (${settings.maxFileSizeKB} KB)`,
      );
      return [];
    }
    const active = vscode.window.activeTextEditor;
    const editor = active && active.document === document ? active : undefined;
    return this.buildDocumentEdits(document, editorOptionsFor(document, editor), false, true);
  }

  private editorFormatOptions(editor: vscode.TextEditor): { tabSize: number; insertSpaces: boolean } {
    return editorOptionsFor(editor.document, editor);
  }

  private async applyEdits(uri: vscode.Uri, edits: vscode.TextEdit[]): Promise<boolean> {
    if (edits.length === 0) return false;
    const wsEdit = new vscode.WorkspaceEdit();
    for (const edit of edits) wsEdit.replace(uri, edit.range, edit.newText);
    return vscode.workspace.applyEdit(wsEdit);
  }

  async formatDocumentCommand(editor: vscode.TextEditor | undefined): Promise<void> {
    if (!editor || !isSqlDocument(editor.document)) {
      void vscode.window.showInformationMessage(ui(this.deps.locale, 'info.notSql'));
      return;
    }
    const document = editor.document;
    const settings = readFormatSettings(document.uri);
    if (!settings.enable) {
      void vscode.window.showInformationMessage(ui(this.deps.locale, 'info.formatDisabled'));
      return;
    }
    let allowLarge = false;
    if (document.getText().length > settings.maxFileSizeKB * 1024) {
      allowLarge = await this.confirmLargeFile(document, settings.maxFileSizeKB);
      if (!allowLarge) return;
    }
    const options = this.editorFormatOptions(editor);
    const edits = this.provideDocumentFormattingEdits(document, options, allowLarge);
    await this.applyEdits(document.uri, edits);
  }

  async formatSelectionCommand(editor: vscode.TextEditor | undefined): Promise<void> {
    if (!editor || !isSqlDocument(editor.document)) {
      void vscode.window.showInformationMessage(ui(this.deps.locale, 'info.notSql'));
      return;
    }
    const document = editor.document;
    const settings = readFormatSettings(document.uri);
    if (!settings.enable) {
      void vscode.window.showInformationMessage(ui(this.deps.locale, 'info.formatDisabled'));
      return;
    }
    const selections = editor.selections.filter((s) => !s.isEmpty);
    if (selections.length === 0) {
      void vscode.window.showInformationMessage(ui(this.deps.locale, 'info.noSelection'));
      return;
    }
    let allowLarge = false;
    if (document.getText().length > settings.maxFileSizeKB * 1024) {
      allowLarge = await this.confirmLargeFile(document, settings.maxFileSizeKB);
      if (!allowLarge) return;
    }
    const options = this.editorFormatOptions(editor);
    const formattingOptions = { tabSize: options.tabSize, insertSpaces: options.insertSpaces };
    // Compute all edits first so a failure never leaves a half-formatted multi-cursor edit.
    const collected: vscode.TextEdit[] = [];
    for (const selection of selections) {
      const edits = this.provideDocumentRangeFormattingEdits(document, selection, formattingOptions, allowLarge);
      collected.push(...edits);
    }
    await this.applyEdits(document.uri, collected);
  }

  async formatStatementCommand(editor: vscode.TextEditor | undefined): Promise<void> {
    if (!editor || !isSqlDocument(editor.document)) {
      void vscode.window.showInformationMessage(ui(this.deps.locale, 'info.notSql'));
      return;
    }
    const document = editor.document;
    const settings = readFormatSettings(document.uri);
    if (!settings.enable) {
      void vscode.window.showInformationMessage(ui(this.deps.locale, 'info.formatDisabled'));
      return;
    }
    if (document.getText().length > settings.maxFileSizeKB * 1024) {
      const ok = await this.confirmLargeFile(document, settings.maxFileSizeKB);
      if (!ok) return;
    }
    const detection = detectForDocument(document);
    const text = document.getText();
    const offset = document.offsetAt(editor.selection.active);
    try {
      const edit = formatStatementEdit(text, offset, settings, this.editorFormatOptions(editor), detection.language);
      if (!edit) {
        void vscode.window.showInformationMessage(ui(this.deps.locale, 'info.nothingToFormat'));
        return;
      }
      this.log(`[format] statement dialect=${detection.language} offset=${offset} replaced=${edit.end - edit.start}`);
      const textEdit = vscode.TextEdit.replace(
        new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end)),
        edit.newText,
      );
      await this.applyEdits(document.uri, [textEdit]);
    } catch (err) {
      this.showFormatError(err, detection.language);
    }
  }
}

/** Registers DocumentFormattingEditProvider + DocumentRangeFormattingEditProvider for all SQL language ids. */
export function registerFormattingProviders(
  service: FormattingService,
  selector: vscode.DocumentSelector,
): vscode.Disposable[] {
  const provider = {
    provideDocumentFormattingEdits(
      document: vscode.TextDocument,
      options: vscode.FormattingOptions,
      token: vscode.CancellationToken,
    ): vscode.TextEdit[] {
      if (token.isCancellationRequested) return [];
      return service.provideDocumentFormattingEdits(document, {
        tabSize: typeof options.tabSize === 'number' ? options.tabSize : 2,
        insertSpaces: options.insertSpaces !== false,
      });
    },
    provideDocumentRangeFormattingEdits(
      document: vscode.TextDocument,
      range: vscode.Range,
      options: vscode.FormattingOptions,
      token: vscode.CancellationToken,
    ): vscode.TextEdit[] {
      if (token.isCancellationRequested) return [];
      return service.provideDocumentRangeFormattingEdits(document, range, {
        tabSize: typeof options.tabSize === 'number' ? options.tabSize : 2,
        insertSpaces: options.insertSpaces !== false,
      });
    },
  } satisfies vscode.DocumentFormattingEditProvider & vscode.DocumentRangeFormattingEditProvider;
  return [
    vscode.languages.registerDocumentFormattingEditProvider(selector, provider),
    vscode.languages.registerDocumentRangeFormattingEditProvider(selector, provider),
  ];
}
