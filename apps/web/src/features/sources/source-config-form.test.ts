import { describe, expect, it } from 'vitest';

import { SourceConfigSchema, type SourceConfig } from '@os/shared';

import { configToFormValues, formValuesToConfig } from './source-config-form';

// 08-web.md §3.5：配置折叠区——SourceConfig 各字段与表单字符串互转
describe('configToFormValues', () => {
  it('默认配置转成表单字符串', () => {
    const config = SourceConfigSchema.parse({});
    const values = configToFormValues(config);
    expect(values).toEqual({
      listUrlsText: '',
      maxItemsPerRun: '20',
      maxPagesPerRun: '30',
      minIntervalMs: '8000',
      scheduleCron: '0 9,13,18 * * *',
      searchKeywordsText: '',
      headedCollection: false,
    });
  });

  it('listUrls 用换行拼接', () => {
    const values = configToFormValues({
      ...SourceConfigSchema.parse({}),
      listUrls: ['https://a.com/1', 'https://b.com/2'],
    });
    expect(values.listUrlsText).toBe('https://a.com/1\nhttps://b.com/2');
  });

  it('headedCollection 透传到表单值', () => {
    const values = configToFormValues({ ...SourceConfigSchema.parse({}), headedCollection: true });
    expect(values.headedCollection).toBe(true);
  });
});

describe('formValuesToConfig', () => {
  it('多行文本拆成 URL 数组并过滤空行', () => {
    const result = formValuesToConfig({
      listUrlsText: 'https://a.com/1\n\n  \nhttps://b.com/2\n',
      maxItemsPerRun: '50',
      maxPagesPerRun: '10',
      minIntervalMs: '5000',
      scheduleCron: '0 8 * * *',
      searchKeywordsText: '',
      headedCollection: false,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.config).toEqual({
        listUrls: ['https://a.com/1', 'https://b.com/2'],
        maxItemsPerRun: 50,
        maxPagesPerRun: 10,
        minIntervalMs: 5000,
        scheduleCron: '0 8 * * *',
        headedCollection: false,
      });
    }
  });

  it('headedCollection=true 写入配置', () => {
    const result = formValuesToConfig({
      listUrlsText: '',
      maxItemsPerRun: '20',
      maxPagesPerRun: '30',
      minIntervalMs: '8000',
      scheduleCron: '',
      searchKeywordsText: '',
      headedCollection: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.config.headedCollection).toBe(true);
  });

  it('非法 URL 返回 ok:false 与中文错误信息', () => {
    const result = formValuesToConfig({
      listUrlsText: 'not-a-url',
      maxItemsPerRun: '20',
      maxPagesPerRun: '30',
      minIntervalMs: '8000',
      scheduleCron: '0 9,13,18 * * *',
      searchKeywordsText: '',
      headedCollection: false,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('列表页链接');
  });

  it('数字字段非正整数返回 ok:false', () => {
    const result = formValuesToConfig({
      listUrlsText: '',
      maxItemsPerRun: 'abc',
      maxPagesPerRun: '30',
      minIntervalMs: '8000',
      scheduleCron: '',
      searchKeywordsText: '',
      headedCollection: false,
    });
    expect(result.ok).toBe(false);
  });

  it('minIntervalMs 低于 3000 返回 ok:false', () => {
    const result = formValuesToConfig({
      listUrlsText: '',
      maxItemsPerRun: '20',
      maxPagesPerRun: '30',
      minIntervalMs: '1000',
      scheduleCron: '',
      searchKeywordsText: '',
      headedCollection: false,
    });
    expect(result.ok).toBe(false);
  });

  it('空 cron 用 schema 默认值补全', () => {
    const result = formValuesToConfig({
      listUrlsText: '',
      maxItemsPerRun: '20',
      maxPagesPerRun: '30',
      minIntervalMs: '8000',
      scheduleCron: '',
      searchKeywordsText: '',
      headedCollection: false,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.config.scheduleCron).toBe('0 9,13,18 * * *');
  });
});

// 类型层面确保 configToFormValues 接受 SourceConfig
const _typeCheck: (config: SourceConfig) => unknown = configToFormValues;
void _typeCheck;

describe('searchKeywords 表单互转', () => {
  it('configToFormValues 把关键词数组转成多行文本', () => {
    const values = configToFormValues(
      SourceConfigSchema.parse({
        listUrls: ['https://example.com/list'],
        searchKeywords: ['兼职 Python', '兼职 Agent开发'],
      }),
    );
    expect(values.searchKeywordsText).toBe('兼职 Python\n兼职 Agent开发');
  });

  it('无 searchKeywords 时为空文本', () => {
    const values = configToFormValues(
      SourceConfigSchema.parse({ listUrls: ['https://example.com/list'] }),
    );
    expect(values.searchKeywordsText).toBe('');
  });

  it('formValuesToConfig 把多行文本转回关键词数组（去空行去空白）', () => {
    const values = {
      ...configToFormValues(SourceConfigSchema.parse({ listUrls: ['https://example.com/list'] })),
      searchKeywordsText: '兼职 Python\n\n  兼职 Agent开发  \n',
    };
    const result = formValuesToConfig(values);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.config.searchKeywords).toEqual(['兼职 Python', '兼职 Agent开发']);
  });

  it('关键词全为空行时不产生 searchKeywords 字段', () => {
    const values = {
      ...configToFormValues(SourceConfigSchema.parse({ listUrls: ['https://example.com/list'] })),
      searchKeywordsText: '\n  \n',
    };
    const result = formValuesToConfig(values);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.config.searchKeywords).toBeUndefined();
  });
});
