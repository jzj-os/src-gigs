import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { QUERY_RL_INPUT_JSON_SCHEMA, QUERY_RL_TOOL_NAME, QueryRlInputSchema } from './query';
import { RlQueryResultSchema } from './query';
import { RL_SITES } from './sites';

// 10-rl-monitor.md「只读 MCP 契约 v1」：query_rl 的入参与出参。
// 入参与输出均用 Zod 校验，拒绝未知参数；失败不得伪装成成功的空结果。
const EXAMPLE_URL = new URL('../../../../docs/design/rl-v1.example.json', import.meta.url);
const SINCE = '2026-12-26T00:00:00+08:00';
const VIEWS = ['overview', 'projects', 'notices', 'changes', 'health'] as const;
const FAILURE_STATUSES = ['unavailable', 'unsupported_version', 'invalid_snapshot'] as const;

type Json = Record<string, unknown>;
type Example = Json & { channels: Json[]; events: Json[] };

function loadExample(): Example {
  return JSON.parse(fs.readFileSync(EXAMPLE_URL, 'utf8')) as Example;
}

/** 以样例为底构造一个成功结果；不修改样例原对象 */
function okResult(overrides: Json = {}): Json {
  const example = loadExample();
  return {
    status: 'ok',
    view: 'overview',
    site: null,
    since: SINCE,
    schemaVersion: example.schemaVersion,
    generatedAt: example.generatedAt,
    historyFrom: example.historyFrom,
    channels: example.channels.map((channel) => ({ ...channel, itemsHistorical: false })),
    events: example.events,
    warnings: [],
    ...overrides,
  };
}

describe('QueryRlInputSchema（query_rl 入参契约）', () => {
  it('工具名固定为 query_rl', () => {
    expect(QUERY_RL_TOOL_NAME).toBe('query_rl');
  });

  it('空输入默认 view=overview，site 与 since 省略', () => {
    expect(QueryRlInputSchema.parse({})).toEqual({ view: 'overview' });
  });

  it.each(VIEWS)('view=%s 是合法视图', (view) => {
    expect(QueryRlInputSchema.safeParse({ view }).success).toBe(true);
  });

  it('合法的完整入参：changes + 单站 + 含时区的 since', () => {
    expect(QueryRlInputSchema.parse({ view: 'changes', site: 'talents_ai', since: SINCE })).toEqual(
      { view: 'changes', site: 'talents_ai', since: SINCE },
    );
  });

  it.each<[string, unknown]>([
    ['未知参数', { foo: 'bar' }],
    ['view 不在枚举内', { view: 'all' }],
    ['site 不在平台清单内', { site: 'linkedin' }],
    ['since 不含时区', { view: 'changes', since: '2026-12-26T00:00:00' }],
    ['since 不是时间', { view: 'changes', since: 'yesterday' }],
    ['view 不是字符串', { view: 1 }],
    ['site 为空字符串', { site: '' }],
  ])('拒绝非法入参：%s', (_label, input) => {
    expect(QueryRlInputSchema.safeParse(input).success).toBe(false);
  });

  it.each(VIEWS.filter((view) => view !== 'changes'))(
    'since 只用于 changes：view=%s 携带 since 被拒绝',
    (view) => {
      expect(QueryRlInputSchema.safeParse({ view, since: SINCE }).success).toBe(false);
    },
  );
});

describe('QUERY_RL_INPUT_JSON_SCHEMA（对外公布的入参 schema）', () => {
  const properties = QUERY_RL_INPUT_JSON_SCHEMA.properties as Record<string, Json>;

  it('属性与 Zod 契约一致，全部可选，且不接受未知参数', () => {
    expect(Object.keys(properties).sort()).toEqual(['since', 'site', 'view']);
    expect(QUERY_RL_INPUT_JSON_SCHEMA).not.toHaveProperty('required');
    expect(QUERY_RL_INPUT_JSON_SCHEMA.additionalProperties).toBe(false);
  });

  it('枚举取值与 Zod 契约同源', () => {
    expect(properties.view?.enum).toEqual([...VIEWS]);
    expect(properties.view?.default).toBe('overview');
    expect(properties.site?.enum).toEqual([...RL_SITES]);
  });
});

describe('RlQueryResultSchema（query_rl 输出契约）', () => {
  it('成功结果：与样例同结构，栏目带 itemsHistorical，另有 warnings', () => {
    const parsed = RlQueryResultSchema.safeParse(okResult());

    expect(parsed.success).toBe(true);
  });

  it('成功结果可以带 warnings（history_truncated / stale）', () => {
    const result = okResult({
      warnings: [
        { code: 'history_truncated', message: 'a' },
        { code: 'stale', message: 'b' },
      ],
    });

    expect(RlQueryResultSchema.safeParse(result).success).toBe(true);
  });

  it.each(FAILURE_STATUSES)('失败结果 status=%s 合法', (status) => {
    const result = { status, message: '原因', warnings: [] };

    expect(RlQueryResultSchema.safeParse(result).success).toBe(true);
  });

  it.each<[string, () => unknown]>([
    ['栏目缺少 itemsHistorical', () => okResult({ channels: loadExample().channels })],
    ['成功结果缺少 warnings', () => omit(okResult(), 'warnings')],
    ['未知警告码', () => okResult({ warnings: [{ code: 'oops', message: 'x' }] })],
    ['未知状态', () => okResult({ status: 'empty' })],
    ['失败结果缺少原因', () => ({ status: 'unavailable', warnings: [] })],
    ['失败结果夹带栏目数据', () => okResult({ status: 'unavailable', message: 'x' })],
  ])('拒绝非法输出：%s', (_label, build) => {
    expect(RlQueryResultSchema.safeParse(build()).success).toBe(false);
  });
});

function omit(value: Json, key: string): Json {
  return Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));
}
