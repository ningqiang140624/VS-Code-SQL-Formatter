import * as vscode from 'vscode';
import { DIALECTS, SQL_LANGUAGES } from '../core/dialects';
import type { Locale } from '../core/messages';
import { FORMAT_PRESETS, type FormatSettings } from '../core/settings';
import { isSqlDocument, readLintSettings } from './config';
import type { FormattingService } from './formatting';
import { ui } from './i18n';
import type { ValidationController } from './validation';

const EXTENSION_ID = 'ningqiang140624.sql-formatter-validator';

export interface CommandDeps {
  locale: Locale;
  log: (message: string) => void;
  controller: ValidationController;
  formatting: FormattingService;
  showOutput: () => void;
}

function activeEditor(): vscode.TextEditor | undefined {
  return vscode.window.activeTextEditor;
}

function settingsTarget(uri?: vscode.Uri): { target: vscode.ConfigurationTarget; label: string } {
  if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
    return { target: vscode.ConfigurationTarget.Workspace, label: 'workspace' };
  }
  void uri;
  return { target: vscode.ConfigurationTarget.Global, label: 'global' };
}

export async function validateCurrentDocument(deps: CommandDeps): Promise<void> {
  const editor = activeEditor();
  if (!editor || !isSqlDocument(editor.document)) {
    void vscode.window.showInformationMessage(ui(deps.locale, 'info.notSql'));
    return;
  }
  const doc = editor.document;
  const result = await deps.controller.validateDocument(doc, true);
  if (!result) return;
  const settings = readLintSettings(doc.uri);
  if (result.skipped) {
    const key =
      result.skipped === 'disabled'
        ? 'validate.skipped.disabled'
        : result.skipped === 'too-large'
          ? 'validate.skipped.tooLarge'
          : result.skipped === 'template'
            ? 'validate.skipped.template'
            : 'validate.skipped.delimiter';
    void vscode.window.showInformationMessage(ui(deps.locale, key, { limit: settings.maxFileSizeKB }));
    return;
  }
  const counts = { error: 0, warning: 0, information: 0 };
  for (const d of result.diagnostics) counts[d.severity]++;
  const detection = deps.controller.getState(doc).detection;
  const dialectLabel = DIALECTS[detection.language]?.label ?? 'SQL';
  if (result.diagnostics.length === 0) {
    void vscode.window.showInformationMessage(ui(deps.locale, 'validate.summaryOk', { dialect: dialectLabel }));
    return;
  }
  let message = ui(deps.locale, 'validate.summaryIssues', {
    errors: counts.error,
    warnings: counts.warning,
    infos: counts.information,
  });
  if (result.truncated) {
    message += ui(deps.locale, 'validate.summaryTruncated', { count: result.diagnostics.length });
  }
  const action = ui(deps.locale, 'btn.viewProblems');
  const choice = await vscode.window.showInformationMessage(message, action);
  if (choice === action) {
    await vscode.commands.executeCommand('workbench.actions.view.problems');
  }
}

export async function selectDialect(deps: CommandDeps): Promise<void> {
  const editor = activeEditor();
  const scopeUri = editor && isSqlDocument(editor.document) ? editor.document.uri : undefined;
  const cfg = vscode.workspace.getConfiguration('sqlkit', scopeUri ?? null);
  const current = cfg.get<string>('dialect', 'auto');

  interface DialectItem extends vscode.QuickPickItem {
    value: string;
  }
  const items: DialectItem[] = [
    {
      label: ui(deps.locale, 'dialect.autoLabel'),
      description: current === 'auto' ? '✓' : '',
      detail: ui(deps.locale, 'dialect.autoDescription'),
      value: 'auto',
    },
    ...SQL_LANGUAGES.slice()
      .sort((a, b) => DIALECTS[a].label.localeCompare(DIALECTS[b].label))
      .map<DialectItem>((lang) => ({
        label: DIALECTS[lang].label,
        description: [current === lang ? '✓' : '', lang === 'sql' ? 'generic' : lang, DIALECTS[lang].experimental ? 'experimental' : '']
          .filter(Boolean)
          .join(' · '),
        detail: DIALECTS[lang].description,
        value: lang,
      })),
  ];

  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: ui(deps.locale, 'dialect.pickPlaceholder'),
    matchOnDescription: true,
    matchOnDetail: true,
  });
  if (!picked) return;

  const { target, label } = settingsTarget(scopeUri);
  await cfg.update('dialect', picked.value, target);
  deps.log(`[dialect] user selected "${picked.value}" (${label} settings)`);
  const targetText = ui(deps.locale, label === 'workspace' ? 'target.workspace' : 'target.global');
  const name = picked.value === 'auto' ? ui(deps.locale, 'dialect.autoLabel') : (DIALECTS[picked.value as keyof typeof DIALECTS]?.label ?? picked.value);
  void vscode.window.showInformationMessage(ui(deps.locale, 'info.dialectSet', { dialect: name, target: targetText }));
}

export async function applyPreset(deps: CommandDeps): Promise<void> {
  const editor = activeEditor();
  const scopeUri = editor && isSqlDocument(editor.document) ? editor.document.uri : undefined;

  interface PresetItem extends vscode.QuickPickItem {
    id: string;
  }
  const items: PresetItem[] = Object.entries(FORMAT_PRESETS).map(([id, preset]) => ({
    id,
    label: preset.label,
    description: preset.description,
  }));
  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: ui(deps.locale, 'preset.pickPlaceholder'),
    matchOnDescription: true,
  });
  if (!picked) return;

  const preset = FORMAT_PRESETS[picked.id];
  const { target, label } = settingsTarget(scopeUri);
  const cfg = vscode.workspace.getConfiguration('sqlkit', scopeUri ?? null);
  for (const [key, value] of Object.entries(preset.values)) {
    await cfg.update(`format.${key as keyof FormatSettings}`, value, target);
  }
  deps.log(`[preset] applied "${picked.id}" to ${label} settings: ${JSON.stringify(preset.values)}`);
  const targetText = ui(deps.locale, label === 'workspace' ? 'target.workspace' : 'target.global');
  void vscode.window.showInformationMessage(
    ui(deps.locale, 'info.presetApplied', { name: preset.label, target: targetText }),
  );
}

export async function showStatusMenu(deps: CommandDeps): Promise<void> {
  const editor = activeEditor();
  const state = editor && isSqlDocument(editor.document) ? deps.controller.getState(editor.document) : undefined;
  const detection = state?.detection;
  const label = detection ? DIALECTS[detection.language].label : 'SQL';

  interface MenuItem extends vscode.QuickPickItem {
    action: 'revalidate' | 'dialect' | 'problems' | 'settings' | 'output';
  }
  const items: MenuItem[] = [
    { label: `$(sync) ${ui(deps.locale, 'status.menu.revalidate')}`, action: 'revalidate' },
    { label: `$(list-selection) ${ui(deps.locale, 'status.menu.dialect', { dialect: label })}`, action: 'dialect' },
    { label: `$(warning) ${ui(deps.locale, 'status.menu.problems')}`, action: 'problems' },
    { label: `$(gear) ${ui(deps.locale, 'status.menu.settings')}`, action: 'settings' },
    { label: `$(output) ${ui(deps.locale, 'status.menu.output')}`, action: 'output' },
  ];
  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: ui(deps.locale, 'status.menu.placeholder'),
  });
  if (!picked) return;
  switch (picked.action) {
    case 'revalidate':
      await vscode.commands.executeCommand('sqlkit.validateDocument');
      break;
    case 'dialect':
      await vscode.commands.executeCommand('sqlkit.selectDialect');
      break;
    case 'problems':
      await vscode.commands.executeCommand('workbench.actions.view.problems');
      break;
    case 'settings':
      await vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${EXTENSION_ID}`);
      break;
    case 'output':
      deps.showOutput();
      break;
  }
}

export function registerCommands(deps: CommandDeps): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand('sqlkit.formatDocument', () =>
      deps.formatting.formatDocumentCommand(activeEditor()),
    ),
    vscode.commands.registerCommand('sqlkit.formatSelection', () =>
      deps.formatting.formatSelectionCommand(activeEditor()),
    ),
    vscode.commands.registerCommand('sqlkit.formatStatement', () =>
      deps.formatting.formatStatementCommand(activeEditor()),
    ),
    vscode.commands.registerCommand('sqlkit.validateDocument', () => validateCurrentDocument(deps)),
    vscode.commands.registerCommand('sqlkit.selectDialect', () => selectDialect(deps)),
    vscode.commands.registerCommand('sqlkit.applyPreset', () => applyPreset(deps)),
    vscode.commands.registerCommand('sqlkit.showOutput', () => deps.showOutput()),
    vscode.commands.registerCommand('sqlkit.statusMenu', () => showStatusMenu(deps)),
  ];
}
