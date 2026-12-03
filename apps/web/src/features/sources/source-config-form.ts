import { SourceConfigSchema, type SourceConfig } from '@os/shared';

// 08-web.md §3.5：配置折叠区。表单字段全是字符串输入，
// 与 SourceConfig 的互转在这里集中处理，便于单元测试。

export interface SourceConfigFormValues {
  readonly listUrlsText: string;
  readonly searchKeywordsText: string;
  readonly maxItemsPerRun: string;
  readonly maxPagesPerRun: string;
  readonly minIntervalMs: string;
  readonly scheduleCron: string;
  readonly headedCollection: boolean;
}

export type ConfigParseResult =
  | { readonly ok: true; readonly config: SourceConfig }
  | { readonly ok: false; readonly message: string };

export function configToFormValues(config: SourceConfig): SourceConfigFormValues {
  return {
    listUrlsText: config.listUrls.join('\n'),
    searchKeywordsText: (config.searchKeywords ?? []).join('\n'),
    maxItemsPerRun: String(config.maxItemsPerRun),
    maxPagesPerRun: String(config.maxPagesPerRun),
    minIntervalMs: String(config.minIntervalMs),
    scheduleCron: config.scheduleCron,
    headedCollection: config.headedCollection,
  };
}

function parsePositiveInt(text: string): number | null {
  if (text.trim() === '') return null;
  const value = Number(text);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function formValuesToConfig(values: SourceConfigFormValues): ConfigParseResult {
  const listUrls = values.listUrlsText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

  const maxItemsPerRun = parsePositiveInt(values.maxItemsPerRun);
  if (values.maxItemsPerRun.trim() !== '' && maxItemsPerRun === null) {
    return { ok: false, message: '每次采集条数须为正整数' };
  }
  const maxPagesPerRun = parsePositiveInt(values.maxPagesPerRun);
  if (values.maxPagesPerRun.trim() !== '' && maxPagesPerRun === null) {
    return { ok: false, message: '每次采集页数须为正整数' };
  }
  const minIntervalMs = parsePositiveInt(values.minIntervalMs);
  if (values.minIntervalMs.trim() !== '' && minIntervalMs === null) {
    return { ok: false, message: '抓取间隔须为正整数毫秒' };
  }

  const searchKeywords = values.searchKeywordsText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

  const parsed = SourceConfigSchema.safeParse({
    listUrls,
    ...(searchKeywords.length > 0 ? { searchKeywords } : {}),
    ...(maxItemsPerRun === null ? {} : { maxItemsPerRun }),
    ...(maxPagesPerRun === null ? {} : { maxPagesPerRun }),
    ...(minIntervalMs === null ? {} : { minIntervalMs }),
    ...(values.scheduleCron.trim() === '' ? {} : { scheduleCron: values.scheduleCron.trim() }),
    headedCollection: values.headedCollection,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.join('.') ?? '';
    return {
      ok: false,
      message: field.includes('listUrls') ? '列表页链接格式不正确' : `配置不合法：${field}`,
    };
  }
  return { ok: true, config: parsed.data };
}
