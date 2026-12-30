export type CaseRule = 'preserve' | 'upper' | 'lower';
export type IndentMode = 'editor' | 'spaces' | 'tabs';
export type LogicalOperatorNewline = 'before' | 'after';
export type LintRunMode = 'onType' | 'onSave' | 'manual';
export type SeverityName = 'error' | 'warning' | 'information';
export type RuleSeveritySetting = 'off' | 'info' | 'information' | 'warning' | 'error';
export type UnsupportedDialectBehavior = 'skip' | 'warn';
export type CompletionCase = 'auto' | 'upper' | 'lower';

export interface CustomParam {
  regex: string;
  key?: string;
}

export interface ParamTypesSettings {
  positional?: boolean;
  numbered?: string[];
  named?: string[];
  quoted?: string[];
  custom?: CustomParam[];
}

export interface FormatSettings {
  dialect: string;
  dialectAutoDetect: boolean;
  enable: boolean;
  onSave: boolean;
  keywordCase: CaseRule;
  dataTypeCase: CaseRule;
  functionCase: CaseRule;
  identifierCase: CaseRule;
  indentMode: IndentMode;
  indentSize: number;
  expressionWidth: number;
  linesBetweenQueries: number;
  logicalOperatorNewline: LogicalOperatorNewline;
  denseOperators: boolean;
  newlineBeforeSemicolon: boolean;
  paramTypes: ParamTypesSettings;
  ignoreDirectives: boolean;
  maxFileSizeKB: number;
}

export interface LintSettings {
  enable: boolean;
  run: LintRunMode;
  delay: number;
  severity: SeverityName;
  rules: Record<string, RuleSeveritySetting>;
  maxDiagnostics: number;
  maxFileSizeKB: number;
  unsupportedDialect: UnsupportedDialectBehavior;
  maxMessageLength: number;
  ignoreComments: boolean;
  skipTemplates: boolean;
  longLineLength: number;
}

export interface UiSettings {
  statusBar: boolean;
}

export interface CompletionSettings {
  enable: boolean;
  keywords: boolean;
  functions: boolean;
  dataTypes: boolean;
  snippets: boolean;
  documentSymbols: boolean;
  caseMode: CompletionCase;
  maxFileSizeKB: number;
}

export const DEFAULT_FORMAT_SETTINGS: FormatSettings = {
  dialect: 'auto',
  dialectAutoDetect: true,
  enable: true,
  onSave: false,
  keywordCase: 'upper',
  dataTypeCase: 'upper',
  functionCase: 'preserve',
  identifierCase: 'preserve',
  indentMode: 'editor',
  indentSize: 2,
  expressionWidth: 50,
  linesBetweenQueries: 1,
  logicalOperatorNewline: 'before',
  denseOperators: false,
  newlineBeforeSemicolon: false,
  paramTypes: {},
  ignoreDirectives: true,
  maxFileSizeKB: 512,
};

export const DEFAULT_LINT_SETTINGS: LintSettings = {
  enable: true,
  run: 'onType',
  delay: 300,
  severity: 'error',
  rules: {},
  maxDiagnostics: 50,
  maxFileSizeKB: 512,
  unsupportedDialect: 'skip',
  maxMessageLength: 160,
  ignoreComments: true,
  skipTemplates: true,
  longLineLength: 120,
};

export const DEFAULT_UI_SETTINGS: UiSettings = {
  statusBar: true,
};

export const DEFAULT_COMPLETION_SETTINGS: CompletionSettings = {
  enable: true,
  keywords: true,
  functions: true,
  dataTypes: true,
  snippets: true,
  documentSymbols: true,
  caseMode: 'auto',
  maxFileSizeKB: 512,
};

/** Formatting presets written to workspace settings by the "Apply Formatting Preset" command. */
export const FORMAT_PRESETS: Record<string, { label: string; description: string; values: Partial<FormatSettings> }> = {
  standard: {
    label: 'Standard',
    description: 'Keywords and types UPPERCASE, 2-space indentation, one blank line between statements.',
    values: {
      keywordCase: 'upper',
      dataTypeCase: 'upper',
      functionCase: 'preserve',
      identifierCase: 'preserve',
      indentMode: 'editor',
      indentSize: 2,
      expressionWidth: 50,
      linesBetweenQueries: 1,
      logicalOperatorNewline: 'before',
      denseOperators: false,
      newlineBeforeSemicolon: false,
    },
  },
  compact: {
    label: 'Compact',
    description: 'Preserve keyword case, dense operators, wide expressions, no blank lines between statements.',
    values: {
      keywordCase: 'preserve',
      dataTypeCase: 'preserve',
      functionCase: 'preserve',
      identifierCase: 'preserve',
      indentMode: 'editor',
      indentSize: 2,
      expressionWidth: 120,
      linesBetweenQueries: 0,
      logicalOperatorNewline: 'after',
      denseOperators: true,
      newlineBeforeSemicolon: false,
    },
  },
  expanded: {
    label: 'Expanded',
    description: 'UPPERCASE keywords, narrow expressions, semicolon on its own line, two blank lines between statements.',
    values: {
      keywordCase: 'upper',
      dataTypeCase: 'upper',
      functionCase: 'preserve',
      identifierCase: 'preserve',
      indentMode: 'editor',
      indentSize: 2,
      expressionWidth: 20,
      linesBetweenQueries: 2,
      logicalOperatorNewline: 'before',
      denseOperators: false,
      newlineBeforeSemicolon: true,
    },
  },
  keywordLower: {
    label: 'Keyword Lowercase',
    description: 'Keywords, types and functions lowercase; everything else like Standard.',
    values: {
      keywordCase: 'lower',
      dataTypeCase: 'lower',
      functionCase: 'lower',
      identifierCase: 'preserve',
      indentMode: 'editor',
      indentSize: 2,
      expressionWidth: 50,
      linesBetweenQueries: 1,
      logicalOperatorNewline: 'before',
      denseOperators: false,
      newlineBeforeSemicolon: false,
    },
  },
};
