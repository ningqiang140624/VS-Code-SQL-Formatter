export type CaseRule = 'preserve' | 'upper' | 'lower';
export type IndentMode = 'editor' | 'spaces' | 'tabs';
export type IndentStyle = 'standard' | 'tabularLeft' | 'tabularRight';
export type CommaStyle = 'trailing' | 'leading';
export type CommaSpacing = 'after' | 'none' | 'before' | 'around';
export type FinalNewline = 'preserve' | 'always' | 'never';
export type ConditionBracketStyle = 'auto' | 'expand' | 'stacked';
export type BracketSpacing = 'none' | 'noAround' | 'oneInside' | 'oneOutside' | 'oneAround';
export type EmptyLines = 'all' | 'one' | 'none';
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
  indentStyle: IndentStyle;
  indentLogicalOperators: boolean;
  expressionWidth: number;
  linesBetweenQueries: number;
  logicalOperatorNewline: LogicalOperatorNewline;
  denseOperators: boolean;
  newlineBeforeSemicolon: boolean;
  commaStyle: CommaStyle;
  commasPerLine: number;
  commaSpacing: CommaSpacing;
  alignAliases: boolean;
  aliasPosition: number;
  alignEquals: boolean;
  alignComments: boolean;
  alignCommas: boolean;
  newlineBeforeLineComment: boolean;
  // Clause-level layout (SQLinForm LBB_*/LBA_*/IND_* / ALI_JOINON_AND_TO_ON)
  blankLineAroundSetOperators: boolean;
  stackGroupByList: boolean;
  stackOrderByList: boolean;
  newlineAfterFrom: boolean;
  newlineAfterWhere: boolean;
  newlineAfterHaving: boolean;
  indentWhereLogicalOperators: boolean;
  indentHavingLogicalOperators: boolean;
  indentJoinOnLogicalOperators: boolean;
  newlineBeforeJoinOn: boolean;
  newlineAfterJoinOn: boolean;
  alignJoinOnLogicalOperators: boolean;
  // Brackets / CASE / OVER / INSERT / CREATE TABLE structure
  conditionBracketStyle: ConditionBracketStyle;
  caseCompactWidth: number;
  caseWhenNewlineAfter: boolean;
  caseThenNewlineBefore: boolean;
  caseThenNewlineAfter: boolean;
  caseElseNewlineAfter: boolean;
  caseKeywordNewline: boolean;
  insertItemsPerLine: number;
  singleLineInsert: boolean;
  expandCreateTable: boolean;
  overBracketNewlineBefore: boolean;
  // Whitespace, alignment and comments
  bracketSpacing: BracketSpacing;
  emptyLines: EmptyLines;
  smallStatementWidth: number;
  doubleNewlineAfterSemicolon: boolean;
  alignOperators: boolean;
  alignConcat: boolean;
  newlineBeforeConcat: boolean;
  newlineAfterConcat: boolean;
  blockCommentNewline: boolean;
  convertLineComments: boolean;
  initialIndent: number;
  keepFirstLineIndent: boolean;
  customKeywords: string[];
  customFunctions: string[];
  noFormatStart: string;
  noFormatEnd: string;
  finalNewline: FinalNewline;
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
  indentStyle: 'standard',
  indentLogicalOperators: false,
  expressionWidth: 50,
  linesBetweenQueries: 1,
  logicalOperatorNewline: 'before',
  denseOperators: false,
  newlineBeforeSemicolon: false,
  commaStyle: 'trailing',
  commasPerLine: 1,
  commaSpacing: 'after',
  alignAliases: false,
  aliasPosition: 0,
  alignEquals: false,
  alignComments: false,
  alignCommas: false,
  newlineBeforeLineComment: false,
  blankLineAroundSetOperators: false,
  stackGroupByList: true,
  stackOrderByList: true,
  newlineAfterFrom: true,
  newlineAfterWhere: true,
  newlineAfterHaving: true,
  indentWhereLogicalOperators: false,
  indentHavingLogicalOperators: false,
  indentJoinOnLogicalOperators: false,
  newlineBeforeJoinOn: false,
  newlineAfterJoinOn: false,
  alignJoinOnLogicalOperators: false,
  conditionBracketStyle: 'auto',
  caseCompactWidth: 0,
  caseWhenNewlineAfter: false,
  caseThenNewlineBefore: false,
  caseThenNewlineAfter: false,
  caseElseNewlineAfter: false,
  caseKeywordNewline: false,
  insertItemsPerLine: 0,
  singleLineInsert: false,
  expandCreateTable: false,
  overBracketNewlineBefore: false,
  bracketSpacing: 'none',
  emptyLines: 'all',
  smallStatementWidth: 0,
  doubleNewlineAfterSemicolon: false,
  alignOperators: false,
  alignConcat: false,
  newlineBeforeConcat: false,
  newlineAfterConcat: false,
  blockCommentNewline: false,
  convertLineComments: false,
  initialIndent: 0,
  keepFirstLineIndent: false,
  customKeywords: [],
  customFunctions: [],
  noFormatStart: 'sql-formatter: off',
  noFormatEnd: 'sql-formatter: on',
  finalNewline: 'preserve',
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

/** SQLinForm-style sub-options reset by every preset, so switching a preset is deterministic. */
const PRESET_STYLE_DEFAULTS: Partial<FormatSettings> = {
  indentStyle: 'standard',
  indentLogicalOperators: false,
  commaStyle: 'trailing',
  commasPerLine: 1,
  commaSpacing: 'after',
  alignAliases: false,
  aliasPosition: 0,
  alignEquals: false,
  alignComments: false,
  alignCommas: false,
  newlineBeforeLineComment: false,
  blankLineAroundSetOperators: false,
  stackGroupByList: true,
  stackOrderByList: true,
  newlineAfterFrom: true,
  newlineAfterWhere: true,
  newlineAfterHaving: true,
  indentWhereLogicalOperators: false,
  indentHavingLogicalOperators: false,
  indentJoinOnLogicalOperators: false,
  newlineBeforeJoinOn: false,
  newlineAfterJoinOn: false,
  alignJoinOnLogicalOperators: false,
  conditionBracketStyle: 'auto',
  caseCompactWidth: 0,
  caseWhenNewlineAfter: false,
  caseThenNewlineBefore: false,
  caseThenNewlineAfter: false,
  caseElseNewlineAfter: false,
  caseKeywordNewline: false,
  insertItemsPerLine: 0,
  singleLineInsert: false,
  expandCreateTable: false,
  overBracketNewlineBefore: false,
  bracketSpacing: 'none',
  emptyLines: 'all',
  smallStatementWidth: 0,
  doubleNewlineAfterSemicolon: false,
  alignOperators: false,
  alignConcat: false,
  newlineBeforeConcat: false,
  newlineAfterConcat: false,
  blockCommentNewline: false,
  convertLineComments: false,
  initialIndent: 0,
  keepFirstLineIndent: false,
  customKeywords: [],
  customFunctions: [],
  noFormatStart: 'sql-formatter: off',
  noFormatEnd: 'sql-formatter: on',
  finalNewline: 'preserve',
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
      ...PRESET_STYLE_DEFAULTS,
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
      ...PRESET_STYLE_DEFAULTS,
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
      ...PRESET_STYLE_DEFAULTS,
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
      ...PRESET_STYLE_DEFAULTS,
    },
  },
  tabular: {
    label: 'Tabular',
    description: 'Keywords aligned in columns (tabularLeft); AS aliases, = operators, commas and comments aligned.',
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
      ...PRESET_STYLE_DEFAULTS,
      indentStyle: 'tabularLeft',
      alignAliases: true,
      alignEquals: true,
      alignComments: true,
      alignCommas: true,
    },
  },
  leadingComma: {
    label: 'Leading Commas',
    description: 'Commas at the start of continuation lines, aligned AS aliases, one item per line.',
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
      ...PRESET_STYLE_DEFAULTS,
      commaStyle: 'leading',
      alignAliases: true,
    },
  },
  aligned: {
    label: 'Aligned',
    description: 'Standard layout with aligned AS aliases, comparison operators, trailing commas and comments.',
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
      ...PRESET_STYLE_DEFAULTS,
      alignAliases: true,
      alignEquals: true,
      alignComments: true,
      alignCommas: true,
    },
  },
};
