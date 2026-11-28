import { SourceConfigSchema } from '@os/shared';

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
