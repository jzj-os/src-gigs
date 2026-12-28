import type { RlSite } from '@os/shared';

import type { RlSiteAdapter } from './types';

import { createCorexpertdataAdapter } from './site-adapters/corexpertdata';
import { createExperthubAdapter } from './site-adapters/experthub';
import { createLanghuiAdapter } from './site-adapters/langhui';
import { createMeetchancesAdapter } from './site-adapters/meetchances';
import { createSiriserAdapter } from './site-adapters/siriser';
import { createTalentsAiAdapter } from './site-adapters/talents-ai';
import { createVendetechAdapter } from './site-adapters/vendetech';
import { createYanyunAdapter } from './site-adapters/yanyun';

// RL 站点适配器注册表（10-rl-monitor.md「平台清单与交付顺序」）。
// 八个站点都已登记「未登录一侧」的实证事实（入口、登录跳转、允许的主机）；
// 登录后的部分（项目大厅、通知、账号识别点）仍为待验，见各适配器注释。
// 清单之外的站点返回 null，采集时如实报告「站点适配器待现场核对」。

const ADAPTERS: Readonly<Partial<Record<RlSite, () => RlSiteAdapter>>> = {
  talents_ai: createTalentsAiAdapter,
  siriser: createSiriserAdapter,
  yanyun: createYanyunAdapter,
  meetchances: createMeetchancesAdapter,
  vendetech: createVendetechAdapter,
  corexpertdata: createCorexpertdataAdapter,
  experthub: createExperthubAdapter,
  langhui: createLanghuiAdapter,
};

export function getRlSiteAdapter(site: string): RlSiteAdapter | null {
  const factory = ADAPTERS[site as RlSite];
  return factory === undefined ? null : factory();
}
