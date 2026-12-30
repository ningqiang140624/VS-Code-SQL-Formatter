import type { Locale } from '../core/messages';

type Entry = { en: string; zh: string };

const UI: Record<string, Entry> = {
  'err.formatFailed': { en: 'Failed to format SQL: {message}', zh: 'SQL 格式化失败：{message}' },
  'btn.showOutput': { en: 'Show Output', zh: '查看输出' },
  'btn.viewProblems': { en: 'View Problems', zh: '查看问题' },
  'btn.formatAnyway': { en: 'Format Anyway', zh: '仍然格式化' },
  'btn.cancel': { en: 'Cancel', zh: '取消' },
  'info.nothingToFormat': {
    en: 'Nothing to format in the current statement.',
    zh: '当前语句没有可格式化的内容。',
  },
  'info.noSelection': {
    en: 'Select the SQL you want to format first, or use "SQL: Format Current Statement".',
    zh: '请先选择要格式化的 SQL，或使用"SQL: 格式化光标所在语句"。',
  },
  'info.notSql': { en: 'The active editor is not a SQL document.', zh: '当前编辑器不是 SQL 文档。' },
  'info.formatDisabled': {
    en: 'SQL formatting is disabled (sqlkit.format.enable = false).',
    zh: 'SQL 格式化已禁用（sqlkit.format.enable = false）。',
  },
  'info.formatOnSaveSkipped': {
    en: 'Skipped formatting on save: the file exceeds sqlkit.format.maxFileSizeKB.',
    zh: '保存时已跳过格式化：文件超过 sqlkit.format.maxFileSizeKB 限制。',
  },
  'warn.tooLarge.format': {
    en: 'This file is {size} KB, above the {limit} KB limit (sqlkit.format.maxFileSizeKB). Formatting may take a while.',
    zh: '当前文件 {size} KB，超过 {limit} KB 限制（sqlkit.format.maxFileSizeKB），格式化可能较慢，是否继续？',
  },
  'info.presetApplied': {
    en: 'Applied formatting preset "{name}" to {target} settings.',
    zh: '已将格式化预设“{name}”应用到{target}设置。',
  },
  'info.dialectSet': {
    en: 'SQL dialect set to {dialect} in {target} settings.',
    zh: '已将 SQL 方言设为 {dialect}（{target}设置）。',
  },
  'target.workspace': { en: 'workspace', zh: '工作区' },
  'target.global': { en: 'user', zh: '用户' },
  'validate.summaryOk': { en: 'SQL validation passed ({dialect}).', zh: 'SQL 校验通过（{dialect}）。' },
  'validate.summaryIssues': {
    en: 'SQL check: {errors} error(s), {warnings} warning(s), {infos} info.',
    zh: 'SQL 校验结果：{errors} 个错误、{warnings} 个警告、{infos} 条提示。',
  },
  'validate.summaryTruncated': {
    en: ' Showing only the first {count}.',
    zh: '（仅显示前 {count} 条）',
  },
  'validate.skipped.disabled': {
    en: 'SQL validation is disabled (sqlkit.lint.enable = false).',
    zh: 'SQL 校验已禁用（sqlkit.lint.enable = false）。',
  },
  'validate.skipped.tooLarge': {
    en: 'File is larger than the validation limit ({limit} KB, sqlkit.lint.maxFileSizeKB).',
    zh: '文件超过校验大小上限（{limit} KB，sqlkit.lint.maxFileSizeKB）。',
  },
  'validate.skipped.template': {
    en: 'Template syntax detected ({{, {% or ${); validation skipped (sqlkit.lint.skipTemplates).',
    zh: '检测到模板语法（{{、{% 或 ${），已跳过校验（sqlkit.lint.skipTemplates）。',
  },
  'validate.skipped.delimiter': {
    en: 'Scripts using DELIMITER are not validated.',
    zh: '包含 DELIMITER 的脚本暂不校验。',
  },
  'status.menu.placeholder': { en: 'SQL Formatter & Validator', zh: 'SQL 格式化与校验' },
  'status.menu.revalidate': { en: 'Revalidate', zh: '重新校验' },
  'status.menu.dialect': { en: 'Change dialect (current: {dialect})', zh: '切换方言（当前：{dialect}）' },
  'status.menu.problems': { en: 'View Problems', zh: '查看问题' },
  'status.menu.settings': { en: 'Open Settings', zh: '打开设置' },
  'status.menu.output': { en: 'Show Output Log', zh: '显示输出日志' },
  'status.notValidated': { en: 'not validated yet', zh: '尚未校验' },
  'dialect.autoLabel': { en: 'Auto (detect)', zh: '自动识别' },
  'dialect.autoDescription': {
    en: 'Detect from language mode, file name and content hints',
    zh: '根据语言模式、文件名与内容特征自动识别',
  },
  'dialect.pickPlaceholder': { en: 'Select the SQL dialect to use', zh: '选择要使用的 SQL 方言' },
  'dialect.picked': { en: 'Auto (detect)', zh: '自动识别' },
  'preset.pickPlaceholder': { en: 'Select a formatting preset to apply to settings', zh: '选择要应用到设置的格式化预设' },
  'preset.applied': { en: 'Preset applied', zh: '预设已应用' },
  'warn.unsupportedDialect': {
    en: '{dialect} has no parser; only lexical checks and lint rules run for this file.',
    zh: '{dialect} 暂无语法解析器，本文件仅执行词法检查与 lint 规则。',
  },
  'tier.full': { en: 'Parser validation (full)', zh: '语法解析（完整）' },
  'tier.partial': { en: 'Parser validation (errors capped at warning)', zh: '语法解析（错误降级为警告）' },
  'tier.lexical': { en: 'Lexical checks + lint only', zh: '仅词法检查 + lint' },
  'tier.off': { en: 'Validation disabled', zh: '校验已关闭' },
  'status.via': { en: 'detected via {source}', zh: '识别依据：{source}' },
  'info.noWorkspace': { en: 'No workspace folder; settings written to user settings.', zh: '未打开工作区，已写入用户设置。' },
  'output.notSqlDocument': { en: 'Not a SQL document', zh: '不是 SQL 文档' },
  'status.stats': {
    en: '{statements} statement(s) · {errors} error(s) · {warnings} warning(s) · {infos} info · {time} ms',
    zh: '{statements} 条语句 · {errors} 个错误 · {warnings} 个警告 · {infos} 条提示 · {time} ms',
  },
  'status.truncated': { en: 'Diagnostics were truncated at sqlkit.lint.maxDiagnostics.', zh: '诊断数量已在 sqlkit.lint.maxDiagnostics 处截断。' },
  'status.checking': { en: 'Validating…', zh: '校验中…' },
  'status.clickHint': { en: 'Click for actions (revalidate / change dialect / settings).', zh: '点击可重新校验、切换方言或打开设置。' },
  'status.skipped.disabled': { en: 'Validation disabled (sqlkit.lint.enable = false).', zh: '校验已关闭（sqlkit.lint.enable = false）。' },
  'status.skipped.too-large': { en: 'Skipped: file exceeds sqlkit.lint.maxFileSizeKB.', zh: '已跳过：文件超过 sqlkit.lint.maxFileSizeKB。' },
  'status.skipped.template': { en: 'Skipped: template syntax detected.', zh: '已跳过：检测到模板语法。' },
  'status.skipped.delimiter': { en: 'Skipped: script uses DELIMITER.', zh: '已跳过：脚本包含 DELIMITER。' },
  'info.manualStarted': { en: 'Validating SQL…', zh: '正在校验 SQL…' },
  'completion.keyword': { en: 'Keyword', zh: '关键字' },
  'completion.function': { en: 'Function', zh: '函数' },
  'completion.dataType': { en: 'Data type', zh: '数据类型' },
  'completion.snippet': { en: 'Snippet', zh: '代码片段' },
  'completion.table': { en: 'Table', zh: '表' },
  'completion.view': { en: 'View', zh: '视图' },
  'completion.cte': { en: 'CTE', zh: 'CTE' },
  'completion.column': { en: 'Column', zh: '列' },
  'completion.alias': { en: 'Alias', zh: '别名' },
};

export function ui(locale: Locale, key: string, params: Record<string, string | number> = {}): string {
  const entry = UI[key];
  let text = entry ? entry[locale] || entry.en : key;
  for (const [name, value] of Object.entries(params)) {
    text = text.replace(new RegExp(`\\{${name}\\}`, 'g'), String(value));
  }
  return text;
}
