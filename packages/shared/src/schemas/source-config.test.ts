import { describe, expect, it } from 'vitest';

import { SourceConfigSchema } from './source-config';

describe('SourceConfigSchema 的 cdpEndpoint 字段', () => {
  it('不传时为 undefined（现有来源配置不受影响）', () => {
    const config = SourceConfigSchema.parse({});
    expect(config.cdpEndpoint).toBeUndefined();
  });

  it('接受合法的 http URL（CDP 调试端点）', () => {
    const config = SourceConfigSchema.parse({ cdpEndpoint: 'http://127.0.0.1:9222' });
    expect(config.cdpEndpoint).toBe('http://127.0.0.1:9222');
  });

  it.each(['not-a-url', 42])('非法值 %s 时解析失败', (value) => {
    expect(() => SourceConfigSchema.parse({ cdpEndpoint: value })).toThrow();
  });
});

describe('SourceConfigSchema 的 searchKeywords 字段', () => {
  it('未提供时不出现在解析结果（可选字段）', () => {
    const config = SourceConfigSchema.parse({ listUrls: ['https://example.com/list'] });
    expect(config.searchKeywords).toBeUndefined();
  });

  it('提供时保留关键词数组', () => {
    const config = SourceConfigSchema.parse({
      listUrls: ['https://example.com/list'],
      searchKeywords: ['兼职 Python', '兼职 Agent开发'],
    });
    expect(config.searchKeywords).toEqual(['兼职 Python', '兼职 Agent开发']);
  });
});
