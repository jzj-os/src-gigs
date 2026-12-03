import { describe, expect, it } from 'vitest';

import { SourceConfigSchema } from '@os/shared';
import type { SourceAdapter } from '@os/collectors';

import { effectiveListUrls } from './list-urls';

const BASE_CONFIG = SourceConfigSchema.parse({ listUrls: ['https://example.com/list'] });

describe('effectiveListUrls', () => {
  it('无 searchKeywords 时返回 listUrls 原样', () => {
    const adapter = {} as SourceAdapter;
    expect(effectiveListUrls(adapter, BASE_CONFIG)).toEqual(['https://example.com/list']);
  });

  it('Adapter 未实现 buildSearchUrls 时忽略 searchKeywords', () => {
    const adapter = {} as SourceAdapter;
    const config = SourceConfigSchema.parse({
      listUrls: ['https://example.com/list'],
      searchKeywords: ['兼职 Python'],
    });
    expect(effectiveListUrls(adapter, config)).toEqual(['https://example.com/list']);
  });

  it('实现 buildSearchUrls 时关键词入口追加在 listUrls 之后', () => {
    const adapter = {
      buildSearchUrls: (keywords: readonly string[]) =>
        keywords.map((keyword) => `https://example.com/search?q=${encodeURIComponent(keyword)}`),
    } as unknown as SourceAdapter;
    const config = SourceConfigSchema.parse({
      listUrls: ['https://example.com/list'],
      searchKeywords: ['兼职 Python', '兼职 Agent开发'],
    });
    expect(effectiveListUrls(adapter, config)).toEqual([
      'https://example.com/list',
      'https://example.com/search?q=%E5%85%BC%E8%81%8C%20Python',
      'https://example.com/search?q=%E5%85%BC%E8%81%8C%20Agent%E5%BC%80%E5%8F%91',
    ]);
  });

  it('与 listUrls 重复的搜索入口去重', () => {
    const adapter = {
      buildSearchUrls: (keywords: readonly string[]) => keywords.map((keyword) => `https://example.com/list?key=${keyword}`),
    } as unknown as SourceAdapter;
    const config = SourceConfigSchema.parse({
      listUrls: ['https://example.com/list'],
      searchKeywords: ['Python'],
    });
    const urls = effectiveListUrls(adapter, config);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).toEqual(['https://example.com/list', 'https://example.com/list?key=Python']);
  });
});
