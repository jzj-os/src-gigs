import {
  SourceConfigSchema,
  shanghaiIso,
  type RlBatch,
  type RlBatchNoticeItem,
  type RlBatchProjectItem,
  type RlChannelName,
  type RlCheckStatus,
  type RlCoverage,
  type RlNoticesBatch,
  type RlProjectsBatch,
} from '@os/shared';

import type { SessionStatus } from '../generated/enums';

// AGENTS.md §2.3：测试数据用工厂生成，只覆盖与当前测试有关的字段。

let sourceSeq = 0;

export function makeSourceInput(
  overrides: Partial<{
    code: string;
    name: string;
    enabled: boolean;
    sessionStatus: SessionStatus;
  }> = {},
) {
  sourceSeq += 1;
  return {
    code: overrides.code ?? `source_${sourceSeq}`,
    name: overrides.name ?? `测试来源 ${sourceSeq}`,
    enabled: overrides.enabled ?? false,
    sessionStatus: overrides.sessionStatus ?? ('unknown' as SessionStatus),
    config: SourceConfigSchema.parse({}),
  };
}

let opportunitySeq = 0;

export function makeOpportunityInput(
  sourceId: string,
  overrides: Partial<{
    title: string;
    description: string;
    fingerprint: string;
    contentHash: string;
  }> = {},
) {
  opportunitySeq += 1;
  const seq = String(opportunitySeq).padStart(4, '0');
  return {
    sourceId,
    sourceExternalId: `ext-${seq}`,
    fingerprint: overrides.fingerprint ?? `fp-${seq}`,
    contentHash: overrides.contentHash ?? `hash-${seq}`,
    title: overrides.title ?? `测试商机 ${seq}`,
    description: overrides.description ?? `这是第 ${seq} 条测试商机描述`,
  };
}

// ---------- RL 监测（10-rl-monitor.md）----------
// 采集批次测试数据：默认是 talents_ai / main 的项目栏目，完整成功、空列表。

const RL_DEFAULT_CHECKED_AT = new Date('2026-12-26T06:30:00.000Z'); // 上海 14:30

let rlSeq = 0;
const nextRlSeq = (): number => {
  rlSeq += 1;
  return rlSeq;
};

export function makeRlProjectItem(overrides: Partial<RlBatchProjectItem> = {}): RlBatchProjectItem {
  const seq = nextRlSeq();
  return {
    id: `p${seq}`,
    title: `示例项目 ${seq}`,
    url: null,
    state: 'open',
    rawState: '可报名',
    deadline: null,
    direction: null,
    requirement: null,
    quota: null,
    reward: null,
    ...overrides,
  };
}

export function makeRlNoticeItem(overrides: Partial<RlBatchNoticeItem> = {}): RlBatchNoticeItem {
  const seq = nextRlSeq();
  return {
    id: `n${seq}`,
    title: `示例通知 ${seq}`,
    url: null,
    summary: null,
    publishedAt: null,
    unread: true,
    ...overrides,
  };
}

interface RlBatchOverrides {
  readonly runId?: string;
  readonly site?: RlBatch['site'];
  readonly account?: string;
  readonly checkedAt?: string;
  readonly status?: RlCheckStatus;
  readonly coverage?: RlCoverage;
  readonly detail?: string;
  readonly pages?: number;
}

function rlBatchBase(overrides: RlBatchOverrides) {
  return {
    runId: overrides.runId ?? `run-${nextRlSeq()}`,
    site: overrides.site ?? ('talents_ai' as const),
    account: overrides.account ?? 'main',
    scope: 'all-v1' as const,
    checkedAt: overrides.checkedAt ?? shanghaiIso(RL_DEFAULT_CHECKED_AT),
    status: overrides.status ?? ('ok' as const),
    coverage: overrides.coverage ?? ('complete' as const),
    pages: overrides.pages ?? 1,
    ...(overrides.detail === undefined ? {} : { detail: overrides.detail }),
  };
}

export function makeRlProjectsBatch(
  overrides: RlBatchOverrides & { readonly items?: RlBatchProjectItem[] } = {},
): RlProjectsBatch {
  return { ...rlBatchBase(overrides), channel: 'projects', items: overrides.items ?? [] };
}

export function makeRlNoticesBatch(
  overrides: RlBatchOverrides & { readonly items?: RlBatchNoticeItem[] } = {},
): RlNoticesBatch {
  return { ...rlBatchBase(overrides), channel: 'notices', items: overrides.items ?? [] };
}

/** 失败批次：不带条目；coverage 默认 none，页数默认 0 */
export function makeRlFailedBatch(
  channel: RlChannelName,
  status: Exclude<RlCheckStatus, 'ok'>,
  overrides: RlBatchOverrides = {},
): RlBatch {
  const base = rlBatchBase({
    ...overrides,
    status,
    coverage: overrides.coverage ?? (status === 'partial' ? 'partial' : 'none'),
    pages: overrides.pages ?? 0,
  });
  return channel === 'projects'
    ? { ...base, channel: 'projects', items: [] }
    : { ...base, channel: 'notices', items: [] };
}
