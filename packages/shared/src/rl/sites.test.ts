import { describe, expect, it } from 'vitest';

import {
  isSafeRlUrl,
  toSafeRlUrl,
  RL_SITE_BROWSERS,
  RL_SITE_DOMAINS,
  RL_SITE_LABELS,
  RL_SITE_INTERVAL_MINUTES,
  RL_SITE_PHASE,
  RL_WINDOW_END_HOUR,
  RL_WINDOW_START_HOUR,
  RL_SITES,
  type RlSite,
} from './sites';

// 10-rl-monitor.md「平台清单与交付顺序」：八个站点、浏览器归属与站内链接边界。
describe('RL 站点注册表', () => {
  it('清单恰好是设计表里的八个站点', () => {
    expect([...RL_SITES]).toEqual([
      'talents_ai',
      'siriser',
      'yanyun',
      'meetchances',
      'vendetech',
      'corexpertdata',
      'experthub',
      'langhui',
    ]);
  });

  it('每个站点都有显示名、浏览器与站内域名', () => {
    for (const site of RL_SITES) {
      expect(RL_SITE_LABELS[site]).not.toBeUndefined();
      expect(RL_SITE_LABELS[site]).not.toBe('');
      expect(['chrome', 'edge']).toContain(RL_SITE_BROWSERS[site]);
      expect(RL_SITE_DOMAINS[site]).toMatch(/^\.?[a-z0-9-]+(\.[a-z0-9-]+)+$/);
    }
  });

  it('只有文德数慧使用 Edge，其余使用 Chrome', () => {
    const byBrowser = Object.fromEntries(
      RL_SITES.map((site) => [site, RL_SITE_BROWSERS[site] as string]),
    );
    const edgeSites = Object.entries(byBrowser)
      .filter(([, b]) => b === 'edge')
      .map(([s]) => s);

    expect(edgeSites).toEqual(['vendetech']);
  });
});

describe('isSafeRlUrl', () => {
  it.each<[string, RlSite, string, boolean]>([
    ['同域 https 链接', 'talents_ai', 'https://www.talents-ai.com/project/1', true],
    ['子域 https 链接', 'yanyun', 'https://expert-platform.yanyunai.com/task/2', true],
    ['保留端口的站内链接', 'vendetech', 'https://app-prod.vendetech.com:9443/apply', true],
    ['他站域名', 'talents_ai', 'https://www.siriser.com/project/1', false],
    ['后缀冒充（eviltalents-ai.com）', 'talents_ai', 'https://eviltalents-ai.com/x', false],
    ['http 明文', 'talents_ai', 'http://www.talents-ai.com/project/1', false],
    [
      '带凭据（user:password@）',
      'talents_ai',
      'https://user:password@www.talents-ai.com/project/1',
      false,
    ],
    ['javascript 伪协议', 'talents_ai', 'javascript:alert(1)', false],
    ['非 URL 文本', 'siriser', '不是链接', false],
  ])('%s → %s', (_label, site, url, expected) => {
    expect(isSafeRlUrl(site, url)).toBe(expected);
  });
});

// 10-rl-monitor.md「数据边界」：原站链接只保留站内地址与必要业务 ID，其余回退。
// 没有任何站点经过现场核对，所以只保留 协议 + 主机 + 端口 + 路径：凭据、查询串（常带签名或令牌）、
// 锚点一律不输出。日后某站点确需查询参数里的业务 ID，再按站点加白名单。
describe('toSafeRlUrl（站内链接的规范化输出）', () => {
  it.each<[string, RlSite, string, string | null]>([
    [
      '去掉查询参数与锚点',
      'talents_ai',
      'https://www.talents-ai.com/project/1?token=SECRET&utm_source=x#top',
      'https://www.talents-ai.com/project/1',
    ],
    [
      '保留端口与路径',
      'vendetech',
      'https://app-prod.vendetech.com:9443/apply?id=5',
      'https://app-prod.vendetech.com:9443/apply',
    ],
    [
      '只有域名时保留 origin',
      'siriser',
      'https://www.siriser.com/?a=1',
      'https://www.siriser.com/',
    ],
    ['带凭据的不输出', 'talents_ai', 'https://user:password@www.talents-ai.com/project/1', null],
    ['他站域名不输出', 'talents_ai', 'https://eviltalents-ai.com/x', null],
    ['http 明文不输出', 'talents_ai', 'http://www.talents-ai.com/project/1', null],
    ['不是链接不输出', 'siriser', '不是链接', null],
  ])('%s', (_label, site, url, expected) => {
    expect(toSafeRlUrl(site, url)).toBe(expected);
  });
});

// 10-rl-monitor.md「每轮流程」：建议第一阶段每 15 分钟、第二阶段每小时、第三阶段每日一次，
// 默认上海时间 08:00–23:00。阶段取自设计表「平台清单与交付顺序」。
describe('RL 站点阶段与检查间隔', () => {
  it('阶段与设计表一致', () => {
    expect(RL_SITES.map((site) => [site, RL_SITE_PHASE[site]])).toEqual([
      ['talents_ai', 1],
      ['siriser', 1],
      ['yanyun', 2],
      ['meetchances', 2],
      ['vendetech', 3],
      ['corexpertdata', 2],
      ['experthub', 2],
      ['langhui', 3],
    ]);
  });

  it('检查间隔：阶段 1 每 15 分钟，阶段 2 每小时，阶段 3 每日', () => {
    for (const site of RL_SITES) {
      const expected = RL_SITE_PHASE[site] === 1 ? 15 : RL_SITE_PHASE[site] === 2 ? 60 : 1440;
      expect(RL_SITE_INTERVAL_MINUTES[site]).toBe(expected);
    }
  });

  it('默认检查时段是上海时间 08:00–23:00', () => {
    expect([RL_WINDOW_START_HOUR, RL_WINDOW_END_HOUR]).toEqual([8, 23]);
  });
});
