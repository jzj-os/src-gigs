import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { AppError } from '@os/core';

import { createZbjJianzhiAdapter } from './adapter';

// 八戒兼职 Adapter：以 fixtures/zbj_jianzhi/sample-*.html（真实页面脱敏裁剪样例）为输入。
const FIXTURE_DIR = path.resolve(import.meta.dirname, '../../../../fixtures/zbj_jianzhi');

function readFixture(name: string): string {
  return readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
}

const LIST_HTML = readFixture('sample-list.html');
const DETAIL_OPEN_HTML = readFixture('sample-detail-open.html');
const DETAIL_HOURLY_HTML = readFixture('sample-detail-hourly.html');
const LIST_URL = 'https://jianzhi.zbj.com/search.html?keyword=AI';
const DETAIL_URL = 'https://jianzhi.zbj.com/gangwei/105065.html';
const NOW = new Date('2026-11-30T04:00:00.000Z');

const adapter = createZbjJianzhiAdapter();

describe('ZbjJianzhiAdapter', () => {
  it('元信息：来源码、白名单、登录与验证页配置', () => {
    expect(adapter.sourceCode).toBe('zbj_jianzhi');
    expect(adapter.allowedHosts).toEqual(['jianzhi.zbj.com']);
    expect(adapter.loginUrl).toBe('https://jianzhi.zbj.com/');
    expect(adapter.loginUrlPattern.test('https://jianzhi.zbj.com/login')).toBe(true);
    expect(adapter.loginUrlPattern.test('https://jianzhi.zbj.com/register?next=/')).toBe(true);
    expect(adapter.loginUrlPattern.test('https://jianzhi.zbj.com/search.html?keyword=AI')).toBe(
      false,
    );
    expect(adapter.sessionCheckUrl).toBe('https://jianzhi.zbj.com/search.html?keyword=AI');
    expect(adapter.challengeSelectors).toEqual([]);
  });

  describe('isLoggedIn', () => {
    it('列表页含职位卡片时返回 true（匿名浏览即会话正常）', () => {
      expect(adapter.isLoggedIn(LIST_HTML)).toBe(true);
    });

    it('页面无职位卡片时返回 false（被拦截或结构变化）', () => {
      expect(adapter.isLoggedIn('<html><body><div class="main"></div></body></html>')).toBe(false);
    });
  });

  describe('parseExternalId', () => {
    it.each([
      ['https://jianzhi.zbj.com/gangwei/105065.html', '105065'],
      ['https://jianzhi.zbj.com/gangwei/105065.html?from=list', '105065'],
      ['http://jianzhi.zbj.com/gangwei/97593.html', '97593'],
    ])('岗位 URL %s 提取外部 ID', (url, expected) => {
      expect(adapter.parseExternalId(url)).toBe(expected);
    });

    it.each([
      'https://jianzhi.zbj.com/search.html?keyword=AI',
      'https://jianzhi.zbj.com/gangwei/abc.html',
      'https://www.zbj.com/gangwei/105065.html',
      'https://example.com/gangwei/105065.html',
      'not-a-url',
    ])('非岗位 URL %s 返回 null', (url) => {
      expect(adapter.parseExternalId(url)).toBeNull();
    });
  });

  describe('parseList', () => {
    it('解析列表卡片的外部 ID、链接、标题、薪资原文与标签，顺序与页面一致', () => {
      const items = adapter.parseList(LIST_HTML, LIST_URL);

      expect(items).toHaveLength(4);
      expect(items[0]).toEqual({
        externalId: '105065',
        url: 'https://jianzhi.zbj.com/gangwei/105065.html',
        title: 'AI编程零基础可做/需成年/有电脑',
        budgetText: '800元/天',
        tags: ['时间自由', '无需经验', '日结兼职', '新手必做'],
      });
      expect(items[1]?.externalId).toBe('103509');
      expect(items[1]?.title).toBe('Ai一键生成图片/视频/0基础在家可做');
      expect(items[1]?.budgetText).toBe('200-500元/天');
      expect(items[1]?.tags).toEqual(['IT', '高大上']);
      expect(items[3]?.externalId).toBe('105004');
      expect(items[3]?.budgetText).toBe('800-2800元/其他');
      expect(items[3]?.tags).toEqual(['在家学视频制作', '无要求', '设计创作']);
    });

    it('列表无卡片时抛 PAGE_STRUCTURE_CHANGED（不可重试）', () => {
      const empty = '<html><body><div class="main"></div></body></html>';
      try {
        adapter.parseList(empty, LIST_URL);
        throw new Error('应当抛错');
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect((error as AppError).code).toBe('PAGE_STRUCTURE_CHANGED');
        expect((error as AppError).retryable).toBe(false);
      }
    });

    it('超过一半的卡片缺少标题或外部 ID 时抛 PAGE_STRUCTURE_CHANGED', () => {
      const broken = `
      <html><body><div class="job-search-result">
        <div class="job-card"><div class="job-title-wrap"><span class="job-title">无链接卡片</span></div><div class="job-salary">100元<span class="unit">/天</span></div></div>
        <div class="job-card"><div class="job-title-wrap"><span class="job-title">另一张无链接卡片</span></div><div class="job-salary">100元<span class="unit">/天</span></div></div>
        <div class="job-card"><div class="job-title-wrap"><a class="job-title" href="https://jianzhi.zbj.com/gangwei/105065.html">正常卡片</a></div><div class="job-salary">800元<span class="unit">/天</span></div></div>
      </div></body></html>`;
      expect(() => adapter.parseList(broken, LIST_URL)).toThrowError(AppError);
    });
  });

  describe('parseDetail', () => {
    it('解析详情页的标题、描述、正文、薪资与标签', () => {
      const detail = adapter.parseDetail(DETAIL_OPEN_HTML, DETAIL_URL);

      expect(detail.externalId).toBe('105065');
      expect(detail.url).toBe(DETAIL_URL);
      expect(detail.title).toBe('AI编程零基础可做/需成年/有电脑');
      expect(detail.descriptionText).toContain('【报名须知】');
      expect(detail.descriptionText).toContain('AI编程外包项目爆单');
      expect(detail.contentText).toContain(detail.title);
      expect(detail.contentText).toContain('工作日期');
      expect(detail.contentText).toContain('招聘者信息');
      expect(detail.contentText).toContain('阜阳凌昕网络技术有限公司');
      expect(detail.budgetText).toBe('800元/天');
      expect(detail.tags).toEqual(['时间自由', '无需经验', '日结兼职', '新手必做', "工作日期:任意日期", "工作时段:不限工作时段", "工作地点:在线", "其他要求:性别不限|身高不限|限18岁以上40岁以下"]);
      expect(detail.sourceClosed).toBe(false);
    });

    it('解析时薪（/其他 单位）详情页的薪资与标签', () => {
      const detail = adapter.parseDetail(
        DETAIL_HOURLY_HTML,
        'https://jianzhi.zbj.com/gangwei/105004.html',
      );

      expect(detail.externalId).toBe('105004');
      // cleanText 做 NFKC 规范化，全角逗号输出为半角
      expect(detail.title).toBe('兼职漫剧/技能变现赚收益,需电脑,必须成年');
      expect(detail.budgetText).toBe('800-2800元/其他');
      expect(detail.tags).toEqual(['在家学视频制作', '无要求', '设计创作', "工作日期:不限", "工作时段:不限", "工作地点:不限工作地点", "其他要求:性别不限|身高不限|限18岁以上38岁以下"]);
    });

    it('详情页缺失标题时抛 PAGE_STRUCTURE_CHANGED', () => {
      const noTitle =
        '<html><body><div class="main-content"><div class="price-section"><span class="price">100元</span></div></div></body></html>';
      try {
        adapter.parseDetail(noTitle, DETAIL_URL);
        throw new Error('应当抛错');
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect((error as AppError).code).toBe('PAGE_STRUCTURE_CHANGED');
        expect((error as AppError).retryable).toBe(false);
      }
    });

    it('DOM 含已结束/已关闭标记时 sourceClosed 为 true', () => {
      const closedHtml = DETAIL_OPEN_HTML.replace(
        '<h1 data-v-5c343364="" class="position-title">',
        '<h1 data-v-5c343364="" class="position-title"><span>已结束</span>',
      );
      const detail = adapter.parseDetail(closedHtml, DETAIL_URL);

      expect(detail.sourceClosed).toBe(true);
    });
  });

  describe('normalize', () => {
    it('详情字段解析为结构化字段：日薪预算、描述与标签', () => {
      const detail = adapter.parseDetail(DETAIL_OPEN_HTML, DETAIL_URL);
      const normalized = adapter.normalize(null, detail, NOW);

      expect(normalized.externalId).toBe('105065');
      expect(normalized.sourceUrl).toBe(DETAIL_URL);
      expect(normalized.title).toBe('AI编程零基础可做/需成年/有电脑');
      expect(normalized.description).toContain('【报名须知】');
      expect(normalized.detailText).toContain('招聘者信息');
      // 800元/天 为固定日薪：min = max
      expect(normalized.budgetMinCents).toBe(80000);
      expect(normalized.budgetMaxCents).toBe(80000);
      expect(normalized.budgetText).toBe('800元/天');
      // 站点不暴露发布时间/工期/截止时间
      expect(normalized.publishedAt).toBeNull();
      expect(normalized.deadlineAt).toBeNull();
      expect(normalized.durationDays).toBeNull();
      expect(normalized.tags).toEqual(['时间自由', '无需经验', '日结兼职', '新手必做', "工作日期:任意日期", "工作时段:不限工作时段", "工作地点:在线", "其他要求:性别不限|身高不限|限18岁以上40岁以下"]);
      expect(normalized.sourceClosed).toBe(false);
    });

    it('区间薪资解析 min/max（800-2800元/其他）', () => {
      const detail = adapter.parseDetail(
        DETAIL_HOURLY_HTML,
        'https://jianzhi.zbj.com/gangwei/105004.html',
      );
      const normalized = adapter.normalize(null, detail, NOW);

      expect(normalized.budgetMinCents).toBe(80000);
      expect(normalized.budgetMaxCents).toBe(280000);
      expect(normalized.budgetText).toBe('800-2800元/其他');
    });

    it('详情缺预算时以列表项兜底', () => {
      const detail = adapter.parseDetail(
        DETAIL_OPEN_HTML.replace(/<div data-v-5c343364="" class="price-section">.*?<\/div>/, ''),
        DETAIL_URL,
      );
      const listItem = adapter.parseList(LIST_HTML, LIST_URL)[0];
      const normalized = adapter.normalize(listItem ?? null, detail, NOW);

      expect(normalized.budgetMinCents).toBe(80000);
      expect(normalized.budgetMaxCents).toBe(80000);
      expect(normalized.budgetText).toBe('800元/天');
    });

    it('标签合并列表与详情并标准化（小写、去重、去空）', () => {
      const listItem = adapter.parseList(LIST_HTML, LIST_URL)[1];
      const detail = adapter.parseDetail(DETAIL_OPEN_HTML, DETAIL_URL);
      const normalized = adapter.normalize(listItem ?? null, detail, NOW);

      // 列表标签在前、详情标签在后，normalizeTags 小写化（IT → it）
      expect(normalized.tags).toEqual([
        'it',
        '高大上',
        '时间自由',
        '无需经验',
        '日结兼职',
        '新手必做',
        '工作日期:任意日期',
        '工作时段:不限工作时段',
        '工作地点:在线',
        '其他要求:性别不限|身高不限|限18岁以上40岁以下',
      ]);
    });

    it('薪资为面议时 min/max 为 null，预算原文保留', () => {
      const negotiableList = `
      <html><body><div class="job-search-result">
        <div class="job-card"><div class="job-title-wrap"><a class="job-title" href="https://jianzhi.zbj.com/gangwei/105065.html">面议岗位</a></div><div class="job-salary">面议</div></div>
      </div></body></html>`;
      const listItem = adapter.parseList(negotiableList, LIST_URL)[0];
      const detail = adapter.parseDetail(
        DETAIL_OPEN_HTML.replace(/<span data-v-5c343364="" class="price">.*?<\/span>/, ''),
        DETAIL_URL,
      );
      const normalized = adapter.normalize(listItem ?? null, detail, NOW);

      expect(normalized.budgetMinCents).toBeNull();
      expect(normalized.budgetMaxCents).toBeNull();
      expect(normalized.budgetText).toBe('面议');
    });

    it('已结束职位 normalize 后 sourceClosed 为 true', () => {
      const closedHtml = DETAIL_OPEN_HTML.replace(
        '<h1 data-v-5c343364="" class="position-title">',
        '<h1 data-v-5c343364="" class="position-title"><span>已结束</span>',
      );
      const detail = adapter.parseDetail(closedHtml, DETAIL_URL);
      const normalized = adapter.normalize(null, detail, NOW);

      expect(normalized.sourceClosed).toBe(true);
    });

    it('解析结果不混入筛选器、计数等其他区域的文本', () => {
      const items = adapter.parseList(LIST_HTML, LIST_URL);

      for (const item of items) {
        expect(item.title).not.toContain('共找到');
        expect(item.budgetText?.startsWith('共找到')).toBe(false);
        expect(item.tags?.every((tag) => tag !== '')).toBe(true);
      }
    });
  });
});

describe('parseNextPageUrl（增量采集翻页）', () => {
  const adapter = createZbjJianzhiAdapter();
  const withNext = '<div class="el-pagination"><button type="button" class="btn-next"></button></div>';
  const exhausted =
    '<div class="el-pagination"><button type="button" class="btn-next" disabled></button></div>';

  it('有下一页时 page 参数 +1', () => {
    expect(adapter.parseNextPageUrl?.(withNext, 'https://jianzhi.zbj.com/search.html?keyword=AI&page=1')).toBe(
      'https://jianzhi.zbj.com/search.html?keyword=AI&page=2',
    );
  });

  it('到最后一页返回 null', () => {
    expect(adapter.parseNextPageUrl?.(exhausted, 'https://jianzhi.zbj.com/search.html?keyword=AI&page=7')).toBeNull();
  });
});

describe('parseDetail 提取职位要求键值对（工作日期等）', () => {
  const adapter = createZbjJianzhiAdapter();
  const detailHtml = readFileSync(
    path.resolve(import.meta.dirname, '../../../../fixtures/zbj_jianzhi/sample-detail-open.html'),
    'utf8',
  );
  const DETAIL_URL = 'https://jianzhi.zbj.com/gangwei/105065.html';

  it('职位要求键值对进入 tags（"工作日期:任意日期"形态）', () => {
    const detail = adapter.parseDetail(detailHtml, DETAIL_URL);
    expect(detail.tags?.some((tag) => tag.startsWith('工作日期:'))).toBe(true);
    expect(detail.tags?.some((tag) => tag.startsWith('工作地点:'))).toBe(true);
  });

  it('无职位要求区块时不产生要求类标签（不抛错）', () => {
    const detail = adapter.parseDetail(
      '<html><body><div class="main-content"><h1 class="position-title">只有标题</h1><div class="price-section"><div class="price">800元/天</div></div><div class="section-content">描述</div></div></body></html>',
      DETAIL_URL,
    );
    expect(detail.tags?.some((tag) => tag.startsWith('工作日期:')) ?? false).toBe(false);
  });
});
