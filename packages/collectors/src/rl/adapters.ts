import type { RlSite } from '@os/shared';

import { createSiriserAdapter } from './site-adapters/siriser';
import { createTalentsAiAdapter } from './site-adapters/talents-ai';
import type { RlSiteAdapter } from './types';

// RL 站点适配器注册表（10-rl-monitor.md「平台清单与交付顺序」）。
// 只登记至少完成过一次现场核对的站点；其余站点返回 null，
// 采集时如实报告「站点适配器待现场核对」，而不是用猜测的选择器去读真实平台。
// T-24 首批：TalentsAI、晓天睿士（均只核实了未登录一侧，登录后的部分见各适配器注释）。

const ADAPTERS: Readonly<Partial<Record<RlSite, () => RlSiteAdapter>>> = {
  talents_ai: createTalentsAiAdapter,
  siriser: createSiriserAdapter,
};

export function getRlSiteAdapter(site: string): RlSiteAdapter | null {
  const factory = ADAPTERS[site as RlSite];
  return factory === undefined ? null : factory();
}
