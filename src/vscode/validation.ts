import * as vscode from 'vscode';
import type { DialectDetection } from '../core/dialects';
import { validateSql, type SkipReason, type ValidationResult } from '../core/lint';
import type { Locale } from '../core/messages';
import type { RawDiagnostic } from '../core/linter';
import { detectForDocument, isSqlDocument, readLintSettings } from './config';
import { ui } from './i18n';

export const DIAGNOSTIC_SOURCE = 'SQL Formatter & Validator';

export interface DocumentState {
  detection: DialectDetection;
  result?: ValidationResult;
  checking: boolean;
  skippedLogged?: SkipReason;
}

export interface ValidationControllerDeps {
  locale: Locale;
  log: (message: string) => void;
  onUpdate: (uri?: vscode.Uri) => void;
}

function toDiagnosticSeverity(severity: RawDiagnostic['severity']): vscode.DiagnosticSeverity {
  switch (severity) {
    case 'error':
      return vscode.DiagnosticSeverity.Error;
    case 'warning':
      return vscode.DiagnosticSeverity.Warning;
    default:
      return vscode.DiagnosticSeverity.Information;
  }
}

export class ValidationController implements vscode.Disposable {
  private readonly collection: vscode.DiagnosticCollection;
  private readonly states = new Map<string, DocumentState>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly runSeq = new Map<string, number>();
  private readonly lastSignature = new Map<string, string>();
  private readonly warnedDialects = new Set<string>();
  private disposed = false;

  constructor(private readonly deps: ValidationControllerDeps) {
    this.collection = vscode.languages.createDiagnosticCollection('sqlkit');
  }

  private key(uri: vscode.Uri): string {
    return uri.toString();
  }

  private cancelTimer(key: string): void {
    const timer = this.timers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(key);
    }
  }

  /** Latest known state for a document (detection is computed on demand if absent). */
  getState(doc: vscode.TextDocument): DocumentState {
    const key = this.key(doc.uri);
    let state = this.states.get(key);
    if (!state) {
      state = { detection: detectForDocument(doc), checking: false };
      this.states.set(key, state);
    }
    return state;
  }

  private toRange(doc: vscode.TextDocument, start: number, end: number): vscode.Range {
    const len = doc.getText().length;
    if (len === 0) return new vscode.Range(0, 0, 0, 0);
    let s = Math.min(Math.max(0, start), len);
    let e = Math.min(Math.max(0, end), len);
    if (s >= len) s = len - 1;
    if (e <= s) e = Math.min(len, s + 1);
    return new vscode.Range(doc.positionAt(s), doc.positionAt(e));
  }

  private toDiagnostics(doc: vscode.TextDocument, result: ValidationResult): vscode.Diagnostic[] {
    return result.diagnostics.map((raw) => {
      const diagnostic = new vscode.Diagnostic(
        this.toRange(doc, raw.start, raw.end),
        raw.message,
        toDiagnosticSeverity(raw.severity),
      );
      diagnostic.source = DIAGNOSTIC_SOURCE;
      diagnostic.code = raw.code;
      return diagnostic;
    });
  }

  /**
   * Validate a document and publish diagnostics. Sync core work; awaits nothing internally
   * except keeping the signature async so callers can await ordering.
   */
  async validateDocument(doc: vscode.TextDocument, manual = false): Promise<ValidationResult | undefined> {
    if (!isSqlDocument(doc) || this.disposed) return undefined;
    const key = this.key(doc.uri);
    this.cancelTimer(key);
    const seq = (this.runSeq.get(key) ?? 0) + 1;
    this.runSeq.set(key, seq);

    const settings = readLintSettings(doc.uri);
    const detection = detectForDocument(doc);
    const state: DocumentState = { detection, checking: false, result: this.states.get(key)?.result };
    this.states.set(key, state);

    const result = validateSql(doc.getText(), { dialect: detection.language, settings, locale: this.deps.locale });
    if (this.disposed || this.runSeq.get(key) !== seq) return undefined;

    state.result = result;
    state.checking = false;

    if (result.skipped) {
      this.collection.delete(doc.uri);
    } else {
      this.collection.set(doc.uri, this.toDiagnostics(doc, result));
    }

    const counts = { error: 0, warning: 0, information: 0 };
    for (const d of result.diagnostics) counts[d.severity]++;
    const signature = [
      detection.language,
      result.tier,
      result.skipped ?? '',
      result.truncated ? 'trunc' : '',
      result.diagnostics.map((d) => `${d.code}@${d.start}:${d.end}:${d.severity}`).join(','),
    ].join('|');

    if (manual || this.lastSignature.get(key) !== signature) {
      this.lastSignature.set(key, signature);
      this.deps.log(
        `[validate] file=${doc.fileName} dialect=${detection.language} via=${detection.source} (${detection.evidence}) tier=${result.tier}` +
          ` stmts=${result.statements} errors=${counts.error} warnings=${counts.warning} infos=${counts.information}` +
          ` skipped=${result.skipped ?? 'no'} truncated=${result.truncated} time=${result.durationMs}ms` +
          (result.diagnostics.length
            ? ` first=[${result.diagnostics[0].code}] ${result.diagnostics[0].message}`
            : ''),
      );
    }
    if (result.skipped === 'template' || result.skipped === 'delimiter' || result.skipped === 'too-large') {
      const prev = state.skippedLogged;
      if (prev !== result.skipped) {
        state.skippedLogged = result.skipped;
        this.deps.log(`[validate] check skipped for ${doc.fileName}: ${ui(this.deps.locale, `validate.skipped.${result.skipped}`, { limit: settings.maxFileSizeKB })}`);
      }
    }

    if (
      result.tier === 'lexical' &&
      !result.skipped &&
      settings.unsupportedDialect === 'warn' &&
      !this.warnedDialects.has(detection.language)
    ) {
      this.warnedDialects.add(detection.language);
      const dialectName = detection.language;
      void vscode.window.showWarningMessage(ui(this.deps.locale, 'warn.unsupportedDialect', { dialect: dialectName }));
    }

    this.deps.onUpdate(doc.uri);
    return result;
  }

  /** Debounced validation used while typing. */
  scheduleValidation(doc: vscode.TextDocument, delayOverride?: number): void {
    if (!isSqlDocument(doc) || this.disposed) return;
    const key = this.key(doc.uri);
    const settings = readLintSettings(doc.uri);
    if (settings.run !== 'onType') {
      this.cancelTimer(key);
      return;
    }
    this.cancelTimer(key);
    const state = this.states.get(key) ?? { detection: detectForDocument(doc), checking: false };
    state.detection = detectForDocument(doc);
    state.checking = true;
    this.states.set(key, state);
    this.deps.onUpdate(doc.uri);

    const delay = delayOverride ?? Math.min(2000, Math.max(0, Number(settings.delay) || 0));
    const timer = setTimeout(() => {
      this.timers.delete(key);
      if (this.disposed) return;
      void this.validateDocument(doc);
    }, delay);
    this.timers.set(key, timer);
  }

  handleOpen(doc: vscode.TextDocument): void {
    if (!isSqlDocument(doc)) return;
    const settings = readLintSettings(doc.uri);
    this.states.set(this.key(doc.uri), { detection: detectForDocument(doc), checking: false });
    if (settings.enable && settings.run === 'onType') {
      this.scheduleValidation(doc, 0);
    } else {
      this.deps.onUpdate(doc.uri);
    }
  }

  handleChange(doc: vscode.TextDocument): void {
    if (!isSqlDocument(doc)) return;
    const settings = readLintSettings(doc.uri);
    const key = this.key(doc.uri);
    const state = this.states.get(key);
    if (state) state.detection = detectForDocument(doc);
    if (settings.run === 'onType' && settings.enable) {
      this.scheduleValidation(doc);
    } else {
      // No on-type validation: make sure stale diagnostics do not linger.
      if (settings.run === 'onSave' || settings.run === 'manual') {
        this.cancelTimer(key);
        this.collection.delete(doc.uri);
        const s = this.states.get(key);
        if (s) {
          s.result = undefined;
          s.checking = false;
        }
      }
      this.deps.onUpdate(doc.uri);
    }
  }

  async handleSave(doc: vscode.TextDocument): Promise<void> {
    if (!isSqlDocument(doc)) return;
    const settings = readLintSettings(doc.uri);
    if (settings.run === 'manual' || !settings.enable) return;
    this.cancelTimer(this.key(doc.uri));
    await this.validateDocument(doc);
  }

  handleClose(doc: vscode.TextDocument): void {
    const key = this.key(doc.uri);
    this.cancelTimer(key);
    this.collection.delete(doc.uri);
    this.states.delete(key);
    this.runSeq.delete(key);
    this.lastSignature.delete(key);
    this.deps.onUpdate();
  }

  /** Settings changed or dialect was switched: recompute every open SQL document. */
  async refreshAll(): Promise<void> {
    if (this.disposed) return;
    for (const doc of vscode.workspace.textDocuments) {
      if (!isSqlDocument(doc)) continue;
      const key = this.key(doc.uri);
      this.cancelTimer(key);
      const settings = readLintSettings(doc.uri);
      if (!settings.enable || settings.run === 'manual') {
        // Clear diagnostics; for manual mode the next explicit validation recomputes them.
        this.runSeq.set(key, (this.runSeq.get(key) ?? 0) + 1);
        this.collection.delete(doc.uri);
        const state = this.states.get(key);
        if (state) {
          state.detection = detectForDocument(doc);
          state.result = undefined;
          state.checking = false;
          state.skippedLogged = undefined;
        }
        this.lastSignature.delete(key);
        this.deps.onUpdate(doc.uri);
        continue;
      }
      await this.validateDocument(doc);
    }
  }

  /** Remove diagnostics and state for documents that are no longer open. */
  pruneClosedDocuments(): void {
    const open = new Set(vscode.workspace.textDocuments.filter(isSqlDocument).map((d) => this.key(d.uri)));
    for (const key of Array.from(this.states.keys())) {
      if (!open.has(key)) {
        this.cancelTimer(key);
        this.states.delete(key);
        this.runSeq.delete(key);
        this.lastSignature.delete(key);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.collection.dispose();
  }
}
