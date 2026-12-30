import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(path.join(root, file), 'utf-8')) as T;
}

function collectPlaceholders(node: unknown, out: string[]): void {
  if (typeof node === 'string') {
    if (node.length > 2 && node.startsWith('%') && node.endsWith('%')) {
      out.push(node.slice(1, -1));
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectPlaceholders(item, out);
    }
    return;
  }
  if (node && typeof node === 'object') {
    for (const value of Object.values(node as Record<string, unknown>)) {
      collectPlaceholders(value, out);
    }
  }
}

describe('manifest localization', () => {
  const pkg = readJson<Record<string, unknown>>('package.json');
  const zh = readJson<Record<string, string>>('package.nls.json');
  const en = readJson<Record<string, string>>('package.nls.en.json');

  it('keeps the same key set in both nls files', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    expect(Object.keys(zh).length).toBeGreaterThan(50);
  });

  it('resolves every %key% placeholder used in package.json', () => {
    const used: string[] = [];
    collectPlaceholders(pkg, used);
    expect(used.length).toBeGreaterThan(50);
    const usedUnique = [...new Set(used)].sort();
    expect(usedUnique).toEqual(Object.keys(zh).sort());
    expect(usedUnique).toEqual(Object.keys(en).sort());
  });

  it('translates the placeholders into Chinese by default and keeps English values', () => {
    for (const [key, value] of Object.entries(zh)) {
      expect(typeof value, key).toBe('string');
      expect(value.length, key).toBeGreaterThan(0);
    }
    expect(zh['config.title']).toContain('格式化');
    expect(zh['cfg.format.keywordCase.description']).toContain('关键字');
    expect(zh['cmd.formatStatement.title']).toBe('格式化当前语句');
    expect(en['config.title']).toBe('SQL Formatter & Validator');
    expect(en['cmd.formatStatement.title']).toBe('Format Current Statement');
  });

  it('uses Chinese literal metadata as the default', () => {
    expect(String(pkg.displayName)).toContain('SQL');
    expect(String(pkg.displayName)).not.toMatch(/^%.+%$/);
    expect(String(pkg.description)).toContain('方言');
    expect(String(pkg.description)).not.toMatch(/^%.+%$/);
  });
});
