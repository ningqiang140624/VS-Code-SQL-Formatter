import * as vscode from 'vscode';
import { DIALECTS } from '../core/dialects';
import type { Locale } from '../core/messages';
import { isSqlDocument, readUiSettings } from './config';
import { ui } from './i18n';
import type { DocumentState } from './validation';

/** Status bar item showing the resolved dialect and validation summary for the active SQL editor. */
export class StatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;

  constructor(private readonly locale: Locale) {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    this.item.name = 'SQL Formatter & Validator';
    this.item.command = 'sqlkit.statusMenu';
  }

  update(editor: vscode.TextEditor | undefined, state: DocumentState | undefined): void {
    if (!editor || !isSqlDocument(editor.document) || !readUiSettings().statusBar) {
      this.item.hide();
      return;
    }

    const detection = state?.detection;
    const language = detection?.language;
    const info = language ? DIALECTS[language] : undefined;
    const label = info?.label ?? 'SQL';
    const result = state?.result;
    const checking = state?.checking === true;

    let counts = { error: 0, warning: 0, information: 0 };
    if (result) {
      for (const d of result.diagnostics) counts[d.severity]++;
    }

    let icon: string;
    if (checking && !result) {
      icon = '$(loading~spin)';
    } else if (!result) {
      icon = '$(database)';
    } else if (result.skipped) {
      icon = '$(circle-slash)';
    } else if (counts.error > 0) {
      icon = '$(error)';
    } else if (counts.warning > 0) {
      icon = '$(warning)';
    } else {
      icon = '$(check)';
    }

    const plus = result?.truncated ? '+' : '';
    let text = `${icon} ${label}`;
    if (result && !result.skipped) {
      if (counts.error > 0) text = `${icon} ${counts.error}${plus} · ${label}`;
      else if (counts.warning > 0) text = `${icon} ${counts.warning}${plus} · ${label}`;
    }
    this.item.text = text;

    const tip = new vscode.MarkdownString(undefined, true);
    tip.appendMarkdown(`**${label}** — SQL Formatter & Validator\n\n`);
    if (detection) {
      tip.appendMarkdown(
        `${escapeMarkdown(detection.evidence)}${detection.source === 'setting' ? '' : ''}\n\n`,
      );
    }
    if (result) {
      tip.appendMarkdown(`${ui(this.locale, `tier.${result.tier}`)}\n\n`);
      if (result.skipped) {
        tip.appendMarkdown(`${ui(this.locale, `status.skipped.${result.skipped}`)}\n\n`);
      } else {
        tip.appendMarkdown(
          `${ui(this.locale, 'status.stats', {
            statements: result.statements,
            errors: counts.error,
            warnings: counts.warning,
            infos: counts.information,
            time: result.durationMs,
          })}\n\n`,
        );
        if (result.truncated) tip.appendMarkdown(`${ui(this.locale, 'status.truncated')}\n\n`);
      }
      if (checking) tip.appendMarkdown(`${ui(this.locale, 'status.checking')}\n\n`);
    } else {
      tip.appendMarkdown(`${ui(this.locale, 'status.notValidated')}\n\n`);
    }
    tip.appendMarkdown(ui(this.locale, 'status.clickHint'));
    this.item.tooltip = tip;
    this.item.show();
  }

  dispose(): void {
    this.item.dispose();
  }
}

function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!|>]/g, '\\$&');
}
