// 10-rl-monitor.md「平台清单与交付顺序」：站点代码、浏览器归属与站内链接边界。
// 代码即快照与 query_rl 入参里的 site 取值；显示名供 CLI 与测试使用，不进快照契约。

export const RL_SITES = [
  'talents_ai',
  'siriser',
  'yanyun',
  'meetchances',
  'vendetech',
  'corexpertdata',
  'experthub',
  'langhui',
] as const;

export type RlSite = (typeof RL_SITES)[number];

export const RL_SITE_LABELS: Readonly<Record<RlSite, string>> = {
  talents_ai: 'TalentsAI',
  siriser: '晓天睿士',
  yanyun: '焱云',
  meetchances: '一面千识',
  vendetech: '文德数慧',
  corexpertdata: '字节专家平台',
  experthub: 'ExpertHub',
  langhui: '朗慧',
};

export type RlBrowser = 'chrome' | 'edge';

// 设计表「浏览器」列：文德数慧必须用 Edge，其余用 Chrome。
export const RL_SITE_BROWSERS: Readonly<Record<RlSite, RlBrowser>> = {
  talents_ai: 'chrome',
  siriser: 'chrome',
  yanyun: 'chrome',
  meetchances: 'chrome',
  vendetech: 'edge',
  corexpertdata: 'chrome',
  experthub: 'chrome',
  langhui: 'chrome',
};

// 站内链接白名单：取自台账入口的注册域名。条目 url 的主机必须等于该域名
// 或以其为后缀（含端口不影响判定），其余一律回退为空（列表页入口）。
export const RL_SITE_DOMAINS: Readonly<Record<RlSite, string>> = {
  talents_ai: 'talents-ai.com',
  siriser: 'siriser.com',
  yanyun: 'yanyunai.com',
  meetchances: 'meetchances.com',
  vendetech: 'vendetech.com',
  corexpertdata: 'corexpertdata.com',
  experthub: 'tencent.com',
  langhui: 'langhuiai.com',
};

const KNOWN_SITES: ReadonlySet<string> = new Set(RL_SITES);

export function isRlSite(value: string): value is RlSite {
  return KNOWN_SITES.has(value);
}

/**
 * 站内链接的规范化输出：只保留 协议 + 主机 + 端口 + 路径，其余情况返回 null。
 * 凭据（user:password@）不输出——那是账号信息；查询串与锚点不输出——平台常把签名、
 * 令牌放在查询参数里。没有任何站点经过现场核对，所以 v1 不保留任何查询参数；
 * 日后某站点确需查询参数里的业务 ID，再按站点加白名单。
 */
export function toSafeRlUrl(site: RlSite, url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') return null;
  const domain = RL_SITE_DOMAINS[site];
  const host = parsed.hostname.toLowerCase();
  if (host !== domain && !host.endsWith(`.${domain}`)) return null;
  return `${parsed.origin}${parsed.pathname}`;
}

/** 链接是否为该站点的站内 https 地址（且不带凭据） */
export function isSafeRlUrl(site: RlSite, url: string): boolean {
  return toSafeRlUrl(site, url) !== null;
}

// 10-rl-monitor.md「每轮流程」：阶段与建议检查间隔（均可按实际站点规则及用户偏好调整）。
// 阶段 1 每 15 分钟，阶段 2 每小时，阶段 3 每日一次；默认上海时间 08:00–23:00。
export const RL_SITE_PHASE: Readonly<Record<RlSite, 1 | 2 | 3>> = {
  talents_ai: 1,
  siriser: 1,
  yanyun: 2,
  meetchances: 2,
  vendetech: 3,
  corexpertdata: 2,
  experthub: 2,
  langhui: 3,
};

const INTERVAL_MINUTES_BY_PHASE: Readonly<Record<1 | 2 | 3, number>> = {
  1: 15,
  2: 60,
  3: 24 * 60,
};

export const RL_SITE_INTERVAL_MINUTES: Readonly<Record<RlSite, number>> = {
  talents_ai: INTERVAL_MINUTES_BY_PHASE[RL_SITE_PHASE.talents_ai],
  siriser: INTERVAL_MINUTES_BY_PHASE[RL_SITE_PHASE.siriser],
  yanyun: INTERVAL_MINUTES_BY_PHASE[RL_SITE_PHASE.yanyun],
  meetchances: INTERVAL_MINUTES_BY_PHASE[RL_SITE_PHASE.meetchances],
  vendetech: INTERVAL_MINUTES_BY_PHASE[RL_SITE_PHASE.vendetech],
  corexpertdata: INTERVAL_MINUTES_BY_PHASE[RL_SITE_PHASE.corexpertdata],
  experthub: INTERVAL_MINUTES_BY_PHASE[RL_SITE_PHASE.experthub],
  langhui: INTERVAL_MINUTES_BY_PHASE[RL_SITE_PHASE.langhui],
};

export const RL_WINDOW_START_HOUR = 8;
export const RL_WINDOW_END_HOUR = 23;
