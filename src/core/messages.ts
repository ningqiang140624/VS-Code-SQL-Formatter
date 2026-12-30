export type Locale = 'en' | 'zh';

type Messages = Record<string, { en: string; zh: string }>;

const MESSAGES: Messages = {
  'lexical.unterminatedString': {
    en: 'Unterminated string literal (started at line {line}, column {col})',
    zh: '字符串未闭合（起始于第 {line} 行第 {col} 列）',
  },
  'lexical.unterminatedIdentifier': {
    en: 'Unterminated quoted identifier (started at line {line}, column {col})',
    zh: '引号标识符未闭合（起始于第 {line} 行第 {col} 列）',
  },
  'lexical.unterminatedComment': {
    en: 'Unterminated block comment (started at line {line}, column {col})',
    zh: '块注释未闭合（起始于第 {line} 行第 {col} 列）',
  },
  'lexical.unterminatedDollarQuote': {
    en: 'Unterminated dollar-quoted string (started at line {line}, column {col})',
    zh: '美元符字符串未闭合（起始于第 {line} 行第 {col} 列）',
  },
  'bracket.unclosed': {
    en: 'Unclosed "{open}"',
    zh: '括号不配对：缺少 "{open}" 对应的闭合符号',
  },
  'bracket.unexpected': {
    en: 'Unexpected "{close}" without a matching opening bracket',
    zh: '括号不配对：出现多余的 "{close}"',
  },
  'parse.errorNear': {
    en: 'SQL syntax error near "{found}"',
    zh: 'SQL 语法错误：在 "{found}" 附近无法解析',
  },
  'parse.errorEof': {
    en: 'SQL syntax error: unexpected end of statement',
    zh: 'SQL 语法错误：语句意外结束',
  },
  'lint.dmlWithoutWhere': {
    en: '{kind} statement has no WHERE clause (affects the whole table)',
    zh: '{kind} 语句缺少 WHERE 条件（将影响整张表）',
  },
  'lint.selectStar': {
    en: 'SELECT * returns all columns; list columns explicitly if possible',
    zh: 'SELECT * 会返回全部列，建议显式列出字段',
  },
  'lint.keywordCase': {
    en: 'Keywords use inconsistent letter case in this statement',
    zh: '同一语句内的关键字大小写不一致',
  },
  'lint.longLine': {
    en: 'Line is longer than {max} characters',
    zh: '单行长度超过 {max} 个字符',
  },
  'lint.trailingWhitespace': {
    en: 'Trailing whitespace',
    zh: '行尾存在多余空白',
  },
  'lint.mixedIndent': {
    en: 'Indentation mixes tabs and spaces',
    zh: '缩进混用了 Tab 与空格',
  },
};

export function normalizeLocale(languageTag: string | undefined): Locale {
  // Chinese is the default UI language; only an English display language switches to English.
  return (languageTag ?? '').toLowerCase().startsWith('en') ? 'en' : 'zh';
}

export function t(locale: Locale, key: string, params: Record<string, string | number> = {}): string {
  const entry = MESSAGES[key];
  let text = entry ? entry[locale] || entry.en : key;
  for (const [name, value] of Object.entries(params)) {
    text = text.replace(new RegExp(`\\{${name}\\}`, 'g'), String(value));
  }
  return text;
}
