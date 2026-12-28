import { describe, expect, it } from 'vitest';

import { RlBatchSchema } from './batch';

// 10-rl-monitor.md「数据与变化判定」：每次上报一个账号的一个栏目，通知和项目各自提交。
// 仅 ok 且 complete 的批次可以带条目（替换基线）；失败或部分覆盖不得夹带条目。
const SAMPLE = {
  runId: 'demo-001',
  site: 'talents_ai',
  account: 'main',
  channel: 'projects',
  scope: 'all-v1',
  checkedAt: '2026-12-26T14:30:00+08:00',
  status: 'ok',
  coverage: 'complete',
  pages: 1,
  items: [
    {
      id: 'demo-a',
      title: '示例项目 A',
      state: 'open',
      rawState: '可报名',
      deadline: null,
      url: null,
    },
  ],
};

type Json = Record<string, unknown>;
type Batch = Json & { items: Json[] };

function projectBatch(overrides: Json = {}): Json {
  return { ...structuredClone(SAMPLE), ...overrides };
}

describe('RlBatchSchema（采集批次契约）', () => {
  it('设计文档的接口样例通过校验', () => {
    expect(RlBatchSchema.safeParse(structuredClone(SAMPLE)).success).toBe(true);
  });

  it('项目批次可带方向、门槛、名额、报酬与截止时间，缺失留空', () => {
    const parsed = RlBatchSchema.parse(
      projectBatch({
        items: [
          {
            id: 'p1',
            title: '示例项目',
            url: 'https://www.talents-ai.com/project/1',
            state: 'full',
            rawState: '已满',
            deadline: '2026-12-31T18:00:00+08:00',
            direction: '计算机',
            requirement: '需通过平台考试',
            quota: '0/10',
            reward: '500 元',
          },
        ],
      }),
    );

    expect(parsed.channel).toBe('projects');
    if (parsed.channel !== 'projects') throw new Error('应当是项目批次');
    expect(parsed.items[0]).toMatchObject({ direction: '计算机', quota: '0/10', state: 'full' });
  });

  it('通知批次：摘要、发布时间、未读状态', () => {
    const parsed = RlBatchSchema.parse({
      ...structuredClone(SAMPLE),
      channel: 'notices',
      items: [
        {
          id: 'n1',
          title: '示例招募通知',
          url: null,
          summary: '有一批新题开放报名',
          publishedAt: '2026-12-26T10:00:00+08:00',
          unread: true,
        },
      ],
    });

    expect(parsed.channel).toBe('notices');
    if (parsed.channel !== 'notices') throw new Error('应当是通知批次');
    expect(parsed.items[0]).toMatchObject({ unread: true, summary: '有一批新题开放报名' });
  });

  it('失败批次不带条目，可带脱敏说明', () => {
    const parsed = RlBatchSchema.safeParse(
      projectBatch({
        status: 'login_required',
        coverage: 'none',
        pages: 0,
        items: [],
        detail: '跳转到登录页',
      }),
    );

    expect(parsed.success).toBe(true);
  });

  it('通知栏目里混入项目条目被拒绝', () => {
    const parsed = RlBatchSchema.safeParse(projectBatch({ channel: 'notices' }));

    expect(parsed.success).toBe(false);
  });

  it.each<[string, Json]>([
    ['失败批次携带条目', { status: 'network_error', coverage: 'partial' }],
    ['部分覆盖批次携带条目', { status: 'partial', coverage: 'partial' }],
    ['status=ok 但 coverage 不是 complete', { coverage: 'partial' }],
    ['非 ok 但 coverage=complete', { status: 'blocked', items: [] }],
    ['未知字段', { cookie: 'session=abc' }],
    ['页数为负', { pages: -1 }],
    ['账号别名含路径字符', { account: '../x' }],
    ['说明过长', { detail: 'x'.repeat(301) }],
  ])('无效批次被拒绝：%s', (_label, overrides) => {
    const batch: Batch = projectBatch(overrides) as Batch;

    expect(RlBatchSchema.safeParse(batch).success).toBe(false);
  });
});
