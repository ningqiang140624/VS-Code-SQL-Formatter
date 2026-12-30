import * as vscode from 'vscode';
import { provideCompletions, type CompletionCandidate, type CompletionKind } from '../core/completion';
import type { Locale } from '../core/messages';
import { detectForDocument, readCompletionSettings, readFormatSettings } from './config';
import { ui } from './i18n';

const KIND_MAP: Record<CompletionKind, vscode.CompletionItemKind> = {
  keyword: vscode.CompletionItemKind.Keyword,
  function: vscode.CompletionItemKind.Function,
  dataType: vscode.CompletionItemKind.TypeParameter,
  snippet: vscode.CompletionItemKind.Snippet,
  table: vscode.CompletionItemKind.Struct,
  view: vscode.CompletionItemKind.Struct,
  cte: vscode.CompletionItemKind.Class,
  column: vscode.CompletionItemKind.Field,
  alias: vscode.CompletionItemKind.Variable,
};

export class SqlCompletionProvider implements vscode.CompletionItemProvider {
  constructor(private readonly locale: Locale) {}

  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.CompletionItem[] | undefined {
    const settings = readCompletionSettings(document.uri);
    if (!settings.enable) return undefined;
    const format = readFormatSettings(document.uri);
    const detection = detectForDocument(document);
    const candidates = provideCompletions({
      text: document.getText(),
      offset: document.offsetAt(position),
      dialect: detection.language,
      settings,
      format: {
        keywordCase: format.keywordCase,
        dataTypeCase: format.dataTypeCase,
        functionCase: format.functionCase,
      },
    });
    if (!candidates || candidates.length === 0) return undefined;
    return candidates.map((candidate) => this.toItem(candidate));
  }

  private toItem(candidate: CompletionCandidate): vscode.CompletionItem {
    const item = new vscode.CompletionItem(candidate.label, KIND_MAP[candidate.kind]);
    item.detail = ui(this.locale, `completion.${candidate.kind}`);
    item.sortText = `${candidate.group}_${candidate.label.toLowerCase()}`;
    if (candidate.snippet && candidate.insertText !== undefined) {
      item.insertText = new vscode.SnippetString(candidate.insertText);
    }
    return item;
  }
}

export function registerCompletionProvider(selector: vscode.DocumentSelector, locale: Locale): vscode.Disposable {
  return vscode.languages.registerCompletionItemProvider(selector, new SqlCompletionProvider(locale), '.');
}
