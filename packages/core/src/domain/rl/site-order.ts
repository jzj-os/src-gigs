import { RL_SITES, type RlChannelName } from '@os/shared';

// 10-rl-monitor.md「平台清单与交付顺序」：报告与导出里的排序。
// 平台按设计表的交付顺序（首批在前），同一平台内按账号别名；栏目先项目后通知。

export const RL_CHANNEL_ORDER: Readonly<Record<RlChannelName, number>> = {
  projects: 0,
  notices: 1,
};

const UNKNOWN_SITE_ORDER = Number.MAX_SAFE_INTEGER;
const SITE_ORDER: ReadonlyMap<string, number> = new Map(
  RL_SITES.map((site, index) => [site as string, index] as const),
);

/** 比较两个平台代码；不在清单里的排最后 */
export function compareRlSites(a: string, b: string): number {
  return (SITE_ORDER.get(a) ?? UNKNOWN_SITE_ORDER) - (SITE_ORDER.get(b) ?? UNKNOWN_SITE_ORDER);
}

export function compareRlChannels(a: RlChannelName, b: RlChannelName): number {
  return RL_CHANNEL_ORDER[a] - RL_CHANNEL_ORDER[b];
}
