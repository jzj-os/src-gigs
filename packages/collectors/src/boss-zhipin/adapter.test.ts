import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { AppError } from '@os/core';

import { createBossZhipinAdapter } from './adapter';
import { isKeywordSearchUrl } from './selectors';
import type { SafeContext } from '../browser/safe-context';

// Boss直聘 Adapter：以 fixtures/boss_zhipin/*（2026-12 真实兼职页面快照，
// 已脱敏）为输入。列表页薪资是 kanzhun-mix 自定义字体 PUA 混淆，禁止解码，
// 预算一律以详情 salaryDesc 明文为准。
const FIXTURE_DIR = path.resolve(import.meta.dirname, '../../../../fixtures/boss_zhipin');

function readFixture(name: string): string {
  return readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
}

const LIST_HTML = readFixture('list-jianzhi.html');
const JOB_INFO_JSON = readFixture('detail-jobinfo.json');
const LIST_URL = 'https://www.zhipin.com/web/geek/jobs';
const DETAIL_URL = 'https://www.zhipin.com/job_detail/86c9ddaae013d5770nJ93d28FVVQ.html';
const NOW = new Date('2026-12-03T04:00:00.000Z');

const adapter = createBossZhipinAdapter();

describe('BossZhipinAdapter', () => {
  it('元信息：来源码、白名单、登录与验证页配置', () => {
    expect(adapter.sourceCode).toBe('boss_zhipin');
    expect(adapter.allowedHosts).toEqual(['www.zhipin.com', 'zhipin.com']);
    expect(adapter.loginUrlPattern.test('https://www.zhipin.com/web/user/?ka=header-login')).toBe(
      true,
    );
    expect(adapter.loginUrlPattern.test(LIST_URL)).toBe(false);
    // 会话检查用关键词搜索页（裸 URL 已不采集，2026-12-03 用户决定只用关键词搜索）
    expect(adapter.sessionCheckUrl).toBe(`${LIST_URL}?query=${encodeURIComponent('兼职 Python')}`);
    expect(adapter.challengeSelectors).toEqual([]);
  });

  describe('isLoggedIn', () => {
    it('页面含职位卡片时返回 true（列表可见即会话正常）', () => {
      expect(adapter.isLoggedIn(LIST_HTML)).toBe(true);
    });

    it('页面无职位卡片时返回 false（被拦截或结构变化）', () => {
      expect(adapter.isLoggedIn('<html><body><div class="page"></div></body></html>')).toBe(false);
    });
  });

  describe('parseExternalId', () => {
    it.each([
      [
        'https://www.zhipin.com/job_detail/86c9ddaae013d5770nJ93d28FVVQ.html',
        '86c9ddaae013d5770nJ93d28FVVQ',
      ],
      ['https://www.zhipin.com/job_detail/abc123.html?from=list', 'abc123'],
      ['http://zhipin.com/job_detail/abcd1234.html', 'abcd1234'],
    ])('职位 URL %s 提取外部 ID', (url, expected) => {
      expect(adapter.parseExternalId(url)).toBe(expected);
    });

    it.each([
      'https://www.zhipin.com/web/geek/jobs?city=101020100&query=whatever',
      'https://www.zhipin.com/job_detail/abc123', // 缺 .html
      'https://www.zhipin.com/job_detail/.html', // 空 ID
      'https://example.com/job_detail/abc123.html',
      'not-a-url',
    ])('非职位 URL %s 返回 null', (url) => {
      expect(adapter.parseExternalId(url)).toBeNull();
    });
  });

  describe('parseList', () => {
    it('解析全部 15 张卡片，顺序与页面一致，含标题、标签、公司与区域', () => {
      const items = adapter.parseList(LIST_HTML, LIST_URL);

      expect(items).toHaveLength(15);
      expect(items[0]).toEqual({
        externalId: '86c9ddaae013d5770nJ93d28FVVQ',
        url: 'https://www.zhipin.com/job_detail/86c9ddaae013d5770nJ93d28FVVQ.html',
        title: '招一个下班后可以来兼职的店员',
        tags: ['经验不限', '学历不限', '公司:天津瑞乐瑞乐餐饮', '位置:上海·徐汇区·漕河泾'],
      });
      expect(items[1]?.externalId).toBe('ddc70787bf6f61c903J92dW9F1ZU');
      // cleanText 会把全角 ～ 归一化为半角 ~（平台通用文本清洗行为）
      expect(items[1]?.title).toBe('周结2次~居家~不露脸~可兼职');
      expect(items[1]?.tags).toEqual([
        '经验不限',
        '学历不限',
        '公司:海南集驰文化科技',
        '位置:上海·宝山区·共康',
      ]);
      // 列表页薪资是 PUA 混淆字体，禁止解码：不得输出 budgetText
      expect(items[0]?.budgetText).toBeUndefined();
      expect(items[14]?.externalId).toBe('2d28cd38db05b87003xz2Nu_ElJX');
      expect(items[14]?.title).toBe('扫描录入兼职');
    });

    it('列表无卡片时抛 PAGE_STRUCTURE_CHANGED（不可重试）', () => {
      try {
        adapter.parseList('<html><body><div class="page"></div></body></html>', LIST_URL);
        throw new Error('应当抛错');
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect((error as AppError).code).toBe('PAGE_STRUCTURE_CHANGED');
        expect((error as AppError).retryable).toBe(false);
      }
    });

    it('超过一半的卡片缺少标题或外部 ID 时抛 PAGE_STRUCTURE_CHANGED', () => {
      const broken = `
      <html><body>
        <li class="job-card-box"><span class="job-name">无链接卡片</span></li>
        <li class="job-card-box"><span class="job-name">另一张无链接卡片</span></li>
        <li class="job-card-box"><a class="job-name" href="/job_detail/abc123.html">正常卡片</a></li>
      </body></html>`;
      expect(() => adapter.parseList(broken, LIST_URL)).toThrowError(AppError);
    });
  });

  describe('parseDetail（输入为页面交互采集到的 window._jobInfo JSON）', () => {
    it('解析 jobInfo：标题、描述、薪资、状态与键值标签', () => {
      const detail = adapter.parseDetail(JOB_INFO_JSON, DETAIL_URL);

      expect(detail.externalId).toBe('86c9ddaae013d5770nJ93d28FVVQ');
      expect(detail.url).toBe(DETAIL_URL);
      expect(detail.title).toBe('招一个下班后可以来兼职的店员');
      expect(detail.budgetText).toBe('7000-8000元/月');
      expect(detail.descriptionText).toContain('店员，工作轻松');
      expect(detail.contentText).toBe(detail.descriptionText);
      expect(detail.tags).toEqual([
        '经验:经验不限',
        '学历:学历不限',
        '地点:上海',
        '状态:最新',
        '地址:上海宜山路2016号新合川',
        '不需要晚班/夜班',
        '不需要倒班',
        '接受无店员经验',
        '无销售性质',
      ]);
      expect(detail.sourceClosed).toBe(false);
    });

    it('输入不是 JSON（详情被弹回列表页拿到 HTML）时抛 PAGE_STRUCTURE_CHANGED', () => {
      expect(() =>
        adapter.parseDetail('<html><body>列表页</body></html>', DETAIL_URL),
      ).toThrowError(AppError);
    });

    it('JSON 缺少 jobName 等必需字段时抛 PAGE_STRUCTURE_CHANGED', () => {
      expect(() => adapter.parseDetail('{"salaryDesc":"100元/天"}', DETAIL_URL)).toThrowError(
        AppError,
      );
    });

    it.each([
      ['已下线', true],
      ['已关闭', true],
      ['最新', false],
      ['', false],
    ])('jobStatusDesc=%s 时 sourceClosed=%s', (status, closed) => {
      const raw = JSON.stringify({ jobName: 'x', salaryDesc: '100元/天', jobStatusDesc: status });
      expect(adapter.parseDetail(raw, DETAIL_URL).sourceClosed).toBe(closed);
    });
  });

  describe('normalize', () => {
    it('预算从详情 salaryDesc 解析（"7000-8000元/月" → 7000~8000 元）', () => {
      const detail = adapter.parseDetail(JOB_INFO_JSON, DETAIL_URL);
      const normalized = adapter.normalize(null, detail, NOW);

      expect(normalized.budgetMinCents).toBe(700_000);
      expect(normalized.budgetMaxCents).toBe(800_000);
      expect(normalized.budgetText).toBe('7000-8000元/月');
      expect(normalized.tags).toEqual(detail.tags);
      expect(normalized.publishedAt).toBeNull();
      expect(normalized.sourceClosed).toBe(false);
    });

    it('合并列表与详情标签并去重', () => {
      const list: Parameters<typeof adapter.normalize>[0] = {
        externalId: '86c9ddaae013d5770nJ93d28FVVQ',
        url: DETAIL_URL,
        title: '招一个下班后可以来兼职的店员',
        tags: ['经验不限', '公司:天津瑞乐瑞乐餐饮'],
      };
      const detail = adapter.parseDetail(JOB_INFO_JSON, DETAIL_URL);
      const normalized = adapter.normalize(list, detail, NOW);

      const tags = normalized.tags;
      expect(tags).toContain('经验不限');
      expect(tags).toContain('公司:天津瑞乐瑞乐餐饮');
      expect(tags.filter((tag) => tag === '经验不限')).toHaveLength(1);
    });

    it.each([
      ['50-80K', 5_000_000, 8_000_000],
      ['200元/天', 20_000, 20_000],
    ])('薪资原文 %s 解析为 %s~%s 分', (text, min, max) => {
      const raw = JSON.stringify({ jobName: 'x', salaryDesc: text });
      const normalized = adapter.normalize(null, adapter.parseDetail(raw, DETAIL_URL), NOW);
      expect(normalized.budgetMinCents).toBe(min);
      expect(normalized.budgetMaxCents).toBe(max);
    });
  });

  describe('collectDetail（交互式详情采集）', () => {
    it('点击 a.job-name → 按条目等待 _jobInfo → 返回 JSON 字符串', async () => {
      const clicks: string[] = [];
      const waits: Array<{ arg: unknown }> = [];
      const jobInfo = JSON.parse(JOB_INFO_JSON) as Record<string, unknown>;
      const ctx = {
        clickInPage: async (selector: string) => {
          clicks.push(selector);
        },
        waitForTimeout: async () => undefined,
        evalInPage: async () => ({ href: 'https://www.zhipin.com/web/geek/jobs', text: '' }),
        waitForPageState: async (check: (arg: unknown) => unknown, arg: unknown) => {
          waits.push({ arg });
          // check 在页面上下文执行：模拟页面全局 window._jobInfo 已就位
          (globalThis as { window?: unknown }).window = { _jobInfo: jobInfo };
          try {
            const result = check(arg);
            if (result === null) throw new Error('check 未命中');
            return result;
          } finally {
            delete (globalThis as { window?: unknown }).window;
          }
        },
      };
      const item = {
        externalId: '86c9ddaae013d5770nJ93d28FVVQ',
        url: DETAIL_URL,
        title: 'x',
      };

      // 单元测试只关注 collectDetail 用到的两个交互方法
      const raw = await adapter.collectDetail?.(ctx as unknown as SafeContext, item);

      expect(clicks).toEqual([`a.job-name[href*="86c9ddaae013d5770nJ93d28FVVQ"]`]);
      expect(waits[0]?.arg).toBe('86c9ddaae013d5770nJ93d28FVVQ');
      expect(JSON.parse(raw ?? '')).toMatchObject({
        encryptId: '86c9ddaae013d5770nJ93d28FVVQ',
        jobName: '招一个下班后可以来兼职的店员',
      });
    });
  });
});

// 关键词搜索页（?query=…）：搜索本身已过滤到技术岗，不再点击"兼职"
// 期望 tab（tab 是期望切换，会清掉关键词状态）
describe('isKeywordSearchUrl', () => {
  it.each([
    ['https://www.zhipin.com/web/geek/jobs?query=%E5%85%BC%E8%81%8C%20Python', true],
    ['https://www.zhipin.com/web/geek/jobs?city=101020100&query=%E5%85%BC%E8%81%8C', true],
  ])('%s → true', (url) => {
    expect(isKeywordSearchUrl(url)).toBe(true);
  });

  it.each([
    ['https://www.zhipin.com/web/geek/jobs', false],
    ['https://www.zhipin.com/web/geek/jobs?city=101020100', false],
    ['https://www.zhipin.com/web/geek/jobs?query=', false],
    ['https://www.zhipin.com/job_detail/86c9ddaae013d5770nJ93d28FVVQ.html', false],
  ])('%s → false', (url) => {
    expect(isKeywordSearchUrl(url)).toBe(false);
  });
});

describe('buildSearchUrls', () => {
  const adapter2 = createBossZhipinAdapter();

  it('关键词构建为 ?query= 搜索 URL（encodeURIComponent）', () => {
    expect(adapter2.buildSearchUrls?.(['兼职 Python', '兼职 Agent开发'])).toEqual([
      `https://www.zhipin.com/web/geek/jobs?query=${encodeURIComponent('兼职 Python')}`,
      `https://www.zhipin.com/web/geek/jobs?query=${encodeURIComponent('兼职 Agent开发')}`,
    ]);
  });

  it('空数组返回空（不产生裸 URL 之外的入口）', () => {
    expect(adapter2.buildSearchUrls?.([])).toEqual([]);
  });
});
