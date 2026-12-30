import * as vscode from 'vscode';
import { SQL_LANGUAGE_IDS } from './core/dialects';
import { normalizeLocale } from './core/messages';
import { registerCommands } from './vscode/commands';
import { registerCompletionProvider } from './vscode/completion';
import { isSqlDocument } from './vscode/config';
import { FormattingService, registerFormattingProviders } from './vscode/formatting';
import { StatusBar } from './vscode/statusBar';
import { ValidationController } from './vscode/validation';

export function activate(context: vscode.ExtensionContext): void {
  const locale = normalizeLocale(vscode.env.language);
  const output = vscode.window.createOutputChannel('SQL Formatter & Validator');
  context.subscriptions.push(output);
  const log = (message: string): void => {
    output.appendLine(`[${new Date().toISOString()}] ${message}`);
  };
  log(`Activated (vscode=${vscode.version}, locale=${locale})`);

  const statusBar = new StatusBar(locale);
  context.subscriptions.push(statusBar);

  let controller: ValidationController;
  const refreshStatusBar = (): void => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !isSqlDocument(editor.document)) {
      statusBar.update(undefined, undefined);
      return;
    }
    statusBar.update(editor, controller.getState(editor.document));
  };

  controller = new ValidationController({
    locale,
    log,
    onUpdate: () => refreshStatusBar(),
  });
  context.subscriptions.push(controller);

  const showOutput = (): void => {
    output.show(true);
  };
  const formatting = new FormattingService({ locale, log, showOutput });

  const selector: vscode.DocumentSelector = SQL_LANGUAGE_IDS.map((language) => ({ language }));
  context.subscriptions.push(...registerFormattingProviders(formatting, selector));
  context.subscriptions.push(registerCompletionProvider(selector, locale));

  const updateContextKey = (): void => {
    const editor = vscode.window.activeTextEditor;
    const isSql = Boolean(editor && isSqlDocument(editor.document));
    void vscode.commands.executeCommand('setContext', 'sqlkit.isSqlDocument', isSql);
    refreshStatusBar();
  };

  let configRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleConfigRefresh = (): void => {
    if (configRefreshTimer !== undefined) clearTimeout(configRefreshTimer);
    configRefreshTimer = setTimeout(() => {
      configRefreshTimer = undefined;
      void controller.refreshAll().then(() => updateContextKey());
    }, 150);
  };

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(() => updateContextKey()),
    vscode.workspace.onDidOpenTextDocument((doc) => controller.handleOpen(doc)),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.contentChanges.length > 0) controller.handleChange(e.document);
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      void controller.handleSave(doc);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      controller.handleClose(doc);
      refreshStatusBar();
    }),
    vscode.workspace.onWillSaveTextDocument((e) => {
      if (!isSqlDocument(e.document)) return;
      const edits = formatting.formatOnSaveEdits(e.document);
      if (edits.length > 0) e.waitUntil(Promise.resolve(edits));
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('sqlkit')) return;
      log('[config] sqlkit settings changed; refreshing open SQL documents');
      scheduleConfigRefresh();
    }),
  );

  context.subscriptions.push(
    ...registerCommands({
      locale,
      log,
      controller,
      formatting,
      showOutput,
    }),
  );

  context.subscriptions.push({
    dispose: () => {
      if (configRefreshTimer !== undefined) clearTimeout(configRefreshTimer);
    },
  });

  // Re-evaluate documents that were already open when the extension activated.
  for (const doc of vscode.workspace.textDocuments) {
    controller.handleOpen(doc);
  }
  updateContextKey();
}

export function deactivate(): void {
  // All resources are disposed through context.subscriptions.
}
