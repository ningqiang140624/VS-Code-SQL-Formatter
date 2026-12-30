import { describe, expect, it } from 'vitest';
import { normalizeLocale, t } from '../src/core/messages';

describe('locale resolution', () => {
  it('uses Chinese for Chinese and unknown display languages', () => {
    expect(normalizeLocale('zh-cn')).toBe('zh');
    expect(normalizeLocale('zh-tw')).toBe('zh');
    expect(normalizeLocale('fr')).toBe('zh');
    expect(normalizeLocale('de-de')).toBe('zh');
    expect(normalizeLocale('')).toBe('zh');
    expect(normalizeLocale(undefined)).toBe('zh');
  });

  it('uses English only for English display languages', () => {
    expect(normalizeLocale('en')).toBe('en');
    expect(normalizeLocale('en-us')).toBe('en');
    expect(normalizeLocale('EN-GB')).toBe('en');
  });

  it('falls back to Chinese messages and interpolates parameters', () => {
    expect(t(normalizeLocale('fr'), 'lint.dmlWithoutWhere', { kind: 'UPDATE' })).toBe(
      'UPDATE 语句缺少 WHERE 条件（将影响整张表）',
    );
    expect(t(normalizeLocale('en'), 'lint.dmlWithoutWhere', { kind: 'UPDATE' })).toBe(
      'UPDATE statement has no WHERE clause (affects the whole table)',
    );
    expect(t(normalizeLocale('en'), 'lint.longLine', { max: 120 })).toBe('Line is longer than 120 characters');
    expect(t(normalizeLocale('zh-cn'), 'lint.longLine', { max: 120 })).toBe('单行长度超过 120 个字符');
  });
});
