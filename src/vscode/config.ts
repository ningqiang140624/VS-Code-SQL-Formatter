import * as vscode from 'vscode';
import {
  detectDialect,
  SQL_LANGUAGE_IDS,
  type DetectDialectInput,
  type DialectDetection,
} from '../core/dialects';
import {
  DEFAULT_COMPLETION_SETTINGS,
  DEFAULT_FORMAT_SETTINGS,
  DEFAULT_LINT_SETTINGS,
  DEFAULT_UI_SETTINGS,
  type CompletionSettings,
  type FormatSettings,
  type LintSettings,
  type UiSettings,
} from '../core/settings';

const SQL_LANGUAGE_ID_SET = new Set(SQL_LANGUAGE_IDS);

export function isSqlDocument(doc: vscode.TextDocument): boolean {
  return SQL_LANGUAGE_ID_SET.has(doc.languageId);
}

export function readFormatSettings(uri?: vscode.Uri): FormatSettings {
  const c = vscode.workspace.getConfiguration('sqlkit', uri ?? null);
  return {
    dialect: c.get<string>('dialect', DEFAULT_FORMAT_SETTINGS.dialect),
    dialectAutoDetect: c.get<boolean>('dialect.autoDetect', DEFAULT_FORMAT_SETTINGS.dialectAutoDetect),
    enable: c.get<boolean>('format.enable', DEFAULT_FORMAT_SETTINGS.enable),
    onSave: c.get<boolean>('format.onSave', DEFAULT_FORMAT_SETTINGS.onSave),
    keywordCase: c.get('format.keywordCase', DEFAULT_FORMAT_SETTINGS.keywordCase),
    dataTypeCase: c.get('format.dataTypeCase', DEFAULT_FORMAT_SETTINGS.dataTypeCase),
    functionCase: c.get('format.functionCase', DEFAULT_FORMAT_SETTINGS.functionCase),
    identifierCase: c.get('format.identifierCase', DEFAULT_FORMAT_SETTINGS.identifierCase),
    indentMode: c.get('format.indentMode', DEFAULT_FORMAT_SETTINGS.indentMode),
    indentSize: c.get<number>('format.indentSize', DEFAULT_FORMAT_SETTINGS.indentSize),
    indentStyle: c.get('format.indentStyle', DEFAULT_FORMAT_SETTINGS.indentStyle),
    indentLogicalOperators: c.get<boolean>(
      'format.indentLogicalOperators',
      DEFAULT_FORMAT_SETTINGS.indentLogicalOperators,
    ),
    expressionWidth: c.get<number>('format.expressionWidth', DEFAULT_FORMAT_SETTINGS.expressionWidth),
    linesBetweenQueries: c.get<number>('format.linesBetweenQueries', DEFAULT_FORMAT_SETTINGS.linesBetweenQueries),
    logicalOperatorNewline: c.get('format.logicalOperatorNewline', DEFAULT_FORMAT_SETTINGS.logicalOperatorNewline),
    denseOperators: c.get<boolean>('format.denseOperators', DEFAULT_FORMAT_SETTINGS.denseOperators),
    newlineBeforeSemicolon: c.get<boolean>('format.newlineBeforeSemicolon', DEFAULT_FORMAT_SETTINGS.newlineBeforeSemicolon),
    commaStyle: c.get('format.commaStyle', DEFAULT_FORMAT_SETTINGS.commaStyle),
    commasPerLine: c.get<number>('format.commasPerLine', DEFAULT_FORMAT_SETTINGS.commasPerLine),
    commaSpacing: c.get('format.commaSpacing', DEFAULT_FORMAT_SETTINGS.commaSpacing),
    alignAliases: c.get<boolean>('format.alignAliases', DEFAULT_FORMAT_SETTINGS.alignAliases),
    aliasPosition: c.get<number>('format.aliasPosition', DEFAULT_FORMAT_SETTINGS.aliasPosition),
    alignEquals: c.get<boolean>('format.alignEquals', DEFAULT_FORMAT_SETTINGS.alignEquals),
    alignComments: c.get<boolean>('format.alignComments', DEFAULT_FORMAT_SETTINGS.alignComments),
    alignCommas: c.get<boolean>('format.alignCommas', DEFAULT_FORMAT_SETTINGS.alignCommas),
    newlineBeforeLineComment: c.get<boolean>(
      'format.newlineBeforeLineComment',
      DEFAULT_FORMAT_SETTINGS.newlineBeforeLineComment,
    ),
    blankLineAroundSetOperators: c.get<boolean>(
      'format.blankLineAroundSetOperators',
      DEFAULT_FORMAT_SETTINGS.blankLineAroundSetOperators,
    ),
    stackGroupByList: c.get<boolean>('format.stackGroupByList', DEFAULT_FORMAT_SETTINGS.stackGroupByList),
    stackOrderByList: c.get<boolean>('format.stackOrderByList', DEFAULT_FORMAT_SETTINGS.stackOrderByList),
    newlineAfterFrom: c.get<boolean>('format.newlineAfterFrom', DEFAULT_FORMAT_SETTINGS.newlineAfterFrom),
    newlineAfterWhere: c.get<boolean>('format.newlineAfterWhere', DEFAULT_FORMAT_SETTINGS.newlineAfterWhere),
    newlineAfterHaving: c.get<boolean>('format.newlineAfterHaving', DEFAULT_FORMAT_SETTINGS.newlineAfterHaving),
    indentWhereLogicalOperators: c.get<boolean>(
      'format.indentWhereLogicalOperators',
      DEFAULT_FORMAT_SETTINGS.indentWhereLogicalOperators,
    ),
    indentHavingLogicalOperators: c.get<boolean>(
      'format.indentHavingLogicalOperators',
      DEFAULT_FORMAT_SETTINGS.indentHavingLogicalOperators,
    ),
    indentJoinOnLogicalOperators: c.get<boolean>(
      'format.indentJoinOnLogicalOperators',
      DEFAULT_FORMAT_SETTINGS.indentJoinOnLogicalOperators,
    ),
    newlineBeforeJoinOn: c.get<boolean>('format.newlineBeforeJoinOn', DEFAULT_FORMAT_SETTINGS.newlineBeforeJoinOn),
    newlineAfterJoinOn: c.get<boolean>('format.newlineAfterJoinOn', DEFAULT_FORMAT_SETTINGS.newlineAfterJoinOn),
    alignJoinOnLogicalOperators: c.get<boolean>(
      'format.alignJoinOnLogicalOperators',
      DEFAULT_FORMAT_SETTINGS.alignJoinOnLogicalOperators,
    ),
    conditionBracketStyle: c.get(
      'format.conditionBracketStyle',
      DEFAULT_FORMAT_SETTINGS.conditionBracketStyle,
    ),
    caseCompactWidth: c.get<number>('format.caseCompactWidth', DEFAULT_FORMAT_SETTINGS.caseCompactWidth),
    caseWhenNewlineAfter: c.get<boolean>(
      'format.caseWhenNewlineAfter',
      DEFAULT_FORMAT_SETTINGS.caseWhenNewlineAfter,
    ),
    caseThenNewlineBefore: c.get<boolean>(
      'format.caseThenNewlineBefore',
      DEFAULT_FORMAT_SETTINGS.caseThenNewlineBefore,
    ),
    caseThenNewlineAfter: c.get<boolean>(
      'format.caseThenNewlineAfter',
      DEFAULT_FORMAT_SETTINGS.caseThenNewlineAfter,
    ),
    caseElseNewlineAfter: c.get<boolean>(
      'format.caseElseNewlineAfter',
      DEFAULT_FORMAT_SETTINGS.caseElseNewlineAfter,
    ),
    caseKeywordNewline: c.get<boolean>('format.caseKeywordNewline', DEFAULT_FORMAT_SETTINGS.caseKeywordNewline),
    insertItemsPerLine: c.get<number>('format.insertItemsPerLine', DEFAULT_FORMAT_SETTINGS.insertItemsPerLine),
    singleLineInsert: c.get<boolean>('format.singleLineInsert', DEFAULT_FORMAT_SETTINGS.singleLineInsert),
    expandCreateTable: c.get<boolean>('format.expandCreateTable', DEFAULT_FORMAT_SETTINGS.expandCreateTable),
    overBracketNewlineBefore: c.get<boolean>(
      'format.overBracketNewlineBefore',
      DEFAULT_FORMAT_SETTINGS.overBracketNewlineBefore,
    ),
    bracketSpacing: c.get('format.bracketSpacing', DEFAULT_FORMAT_SETTINGS.bracketSpacing),
    emptyLines: c.get('format.emptyLines', DEFAULT_FORMAT_SETTINGS.emptyLines),
    smallStatementWidth: c.get<number>(
      'format.smallStatementWidth',
      DEFAULT_FORMAT_SETTINGS.smallStatementWidth,
    ),
    doubleNewlineAfterSemicolon: c.get<boolean>(
      'format.doubleNewlineAfterSemicolon',
      DEFAULT_FORMAT_SETTINGS.doubleNewlineAfterSemicolon,
    ),
    alignOperators: c.get<boolean>('format.alignOperators', DEFAULT_FORMAT_SETTINGS.alignOperators),
    alignConcat: c.get<boolean>('format.alignConcat', DEFAULT_FORMAT_SETTINGS.alignConcat),
    newlineBeforeConcat: c.get<boolean>(
      'format.newlineBeforeConcat',
      DEFAULT_FORMAT_SETTINGS.newlineBeforeConcat,
    ),
    newlineAfterConcat: c.get<boolean>('format.newlineAfterConcat', DEFAULT_FORMAT_SETTINGS.newlineAfterConcat),
    blockCommentNewline: c.get<boolean>(
      'format.blockCommentNewline',
      DEFAULT_FORMAT_SETTINGS.blockCommentNewline,
    ),
    convertLineComments: c.get<boolean>('format.convertLineComments', DEFAULT_FORMAT_SETTINGS.convertLineComments),
    initialIndent: c.get<number>('format.initialIndent', DEFAULT_FORMAT_SETTINGS.initialIndent),
    keepFirstLineIndent: c.get<boolean>(
      'format.keepFirstLineIndent',
      DEFAULT_FORMAT_SETTINGS.keepFirstLineIndent,
    ),
    customKeywords: c.get<string[]>('format.customKeywords', DEFAULT_FORMAT_SETTINGS.customKeywords),
    customFunctions: c.get<string[]>('format.customFunctions', DEFAULT_FORMAT_SETTINGS.customFunctions),
    noFormatStart: c.get<string>('format.noFormatStart', DEFAULT_FORMAT_SETTINGS.noFormatStart),
    noFormatEnd: c.get<string>('format.noFormatEnd', DEFAULT_FORMAT_SETTINGS.noFormatEnd),
    finalNewline: c.get('format.finalNewline', DEFAULT_FORMAT_SETTINGS.finalNewline),
    paramTypes: c.get('format.paramTypes', DEFAULT_FORMAT_SETTINGS.paramTypes),
    ignoreDirectives: c.get<boolean>('format.ignoreDirectives', DEFAULT_FORMAT_SETTINGS.ignoreDirectives),
    maxFileSizeKB: c.get<number>('format.maxFileSizeKB', DEFAULT_FORMAT_SETTINGS.maxFileSizeKB),
  };
}

export function readLintSettings(uri?: vscode.Uri): LintSettings {
  const c = vscode.workspace.getConfiguration('sqlkit', uri ?? null);
  return {
    enable: c.get<boolean>('lint.enable', DEFAULT_LINT_SETTINGS.enable),
    run: c.get('lint.run', DEFAULT_LINT_SETTINGS.run),
    delay: c.get<number>('lint.delay', DEFAULT_LINT_SETTINGS.delay),
    severity: c.get('lint.severity', DEFAULT_LINT_SETTINGS.severity),
    rules: c.get('lint.rules', DEFAULT_LINT_SETTINGS.rules),
    maxDiagnostics: c.get<number>('lint.maxDiagnostics', DEFAULT_LINT_SETTINGS.maxDiagnostics),
    maxFileSizeKB: c.get<number>('lint.maxFileSizeKB', DEFAULT_LINT_SETTINGS.maxFileSizeKB),
    unsupportedDialect: c.get('lint.unsupportedDialect', DEFAULT_LINT_SETTINGS.unsupportedDialect),
    maxMessageLength: c.get<number>('lint.maxMessageLength', DEFAULT_LINT_SETTINGS.maxMessageLength),
    ignoreComments: c.get<boolean>('lint.ignoreComments', DEFAULT_LINT_SETTINGS.ignoreComments),
    skipTemplates: c.get<boolean>('lint.skipTemplates', DEFAULT_LINT_SETTINGS.skipTemplates),
    longLineLength: c.get<number>('lint.longLineLength', DEFAULT_LINT_SETTINGS.longLineLength),
  };
}

export function readUiSettings(): UiSettings {
  const c = vscode.workspace.getConfiguration('sqlkit');
  return { statusBar: c.get<boolean>('ui.statusBar', DEFAULT_UI_SETTINGS.statusBar) };
}

export function readCompletionSettings(uri?: vscode.Uri): CompletionSettings {
  const c = vscode.workspace.getConfiguration('sqlkit', uri ?? null);
  return {
    enable: c.get<boolean>('completion.enable', DEFAULT_COMPLETION_SETTINGS.enable),
    keywords: c.get<boolean>('completion.keywords', DEFAULT_COMPLETION_SETTINGS.keywords),
    functions: c.get<boolean>('completion.functions', DEFAULT_COMPLETION_SETTINGS.functions),
    dataTypes: c.get<boolean>('completion.dataTypes', DEFAULT_COMPLETION_SETTINGS.dataTypes),
    snippets: c.get<boolean>('completion.snippets', DEFAULT_COMPLETION_SETTINGS.snippets),
    documentSymbols: c.get<boolean>('completion.documentSymbols', DEFAULT_COMPLETION_SETTINGS.documentSymbols),
    caseMode: c.get('completion.case', DEFAULT_COMPLETION_SETTINGS.caseMode),
    maxFileSizeKB: c.get<number>('completion.maxFileSizeKB', DEFAULT_COMPLETION_SETTINGS.maxFileSizeKB),
  };
}

export function detectForDocument(doc: vscode.TextDocument): DialectDetection {
  const settings = readFormatSettings(doc.uri);
  const input: DetectDialectInput = {
    configured: settings.dialect,
    languageId: doc.languageId,
    fileName: doc.fileName,
    text: doc.getText(),
    autoDetect: settings.dialectAutoDetect,
  };
  return detectDialect(input);
}

export function editorOptionsFor(
  doc: vscode.TextDocument,
  editor?: vscode.TextEditor,
): { tabSize: number; insertSpaces: boolean } {
  if (editor && editor.document === doc) {
    const tabSize = typeof editor.options.tabSize === 'number' ? editor.options.tabSize : 2;
    return { tabSize, insertSpaces: editor.options.insertSpaces !== false };
  }
  const c = vscode.workspace.getConfiguration('editor', doc.uri);
  const tabSize = c.get<number>('tabSize', 2);
  const insertSpaces = c.get<boolean>('insertSpaces', true);
  return { tabSize, insertSpaces };
}
