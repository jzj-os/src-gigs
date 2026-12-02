import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { AppError } from '@os/core';

import { createProgrammerInnAdapter } from './adapter';

// T-13：以 fixtures/programmer_inn/sample-*.html（真实页面脱敏裁剪样例）为输入。
const FIXTURE_DIR = path.resolve(import.meta.dirname, '../../../../fixtures/programmer_inn');

function readFixture(name: string): string {
  return readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
}

const LIST_HTML = readFixture('sample-list.html');
const LIST_PAGE2_HTML = readFixture('sample-list-page2.html');
const DETAIL_HTML = readFixture('sample-detail-open.html');
const DETAIL_CLOSED_HTML = readFixture('sample-detail-closed.html');
const LIST_URL = 'https://job.proginn.com/job/';
const DETAIL_URL = 'https://job.proginn.com/d/5af3107aa273';
const NOW = new Date('2026-11-28T04:00:00.000Z');

const adapter = createProgrammerInnAdapter();

describe('ProgrammerInnAdapter', () => {
  it('元信息：来源码、白名单、登录与验证页配置', () => {
    expect(adapter.sourceCode).toBe('programmer_inn');
    expect(adapter.allowedHosts).toEqual(['job.proginn.com', 'www.proginn.com']);
    expect(adapter.loginUrl).toBe('https://www.proginn.com/user/register');
    expect(adapter.loginUrlPattern.test('https://www.proginn.com/user/register')).toBe(true);
    expect(adapter.loginUrlPattern.test('https://www.proginn.com/user/login?next=/job/')).toBe(
      true,
    );
    expect(adapter.loginUrlPattern.test('https://www.proginn.com/user/profile')).toBe(false);
    expect(adapter.sessionCheckUrl).toBe('https://job.proginn.com/job/');
    expect(adapter.challengeSelectors).toEqual([]);
  });

  describe('isLoggedIn', () => {
    it('列表页含职位卡片时返回 true（公开浏览即会话正常）', () => {
      expect(adapter.isLoggedIn(LIST_HTML)).toBe(true);
    });

    it('页面无职位卡片时返回 false（被拦截或结构变化）', () => {
      expect(adapter.isLoggedIn('<html><body><div class="main"></div></body></html>')).toBe(false);
    });
  });

  describe('parseExternalId', () => {
    it.each([
      ['https://job.proginn.com/d/5af3107aa273', '5af3107aa273'],
      ['https://job.proginn.com/d/5af3107aa273?from=list', '5af3107aa273'],
      ['https://job.proginn.com/job/detail/5af3107aa273', '5af3107aa273'],
    ])('职位 URL %s 提取外部 ID', (url, expected) => {
      expect(adapter.parseExternalId(url)).toBe(expected);
    });

    it.each([
      'https://job.proginn.com/job/',
      'https://job.proginn.com/company/10000',
      'https://www.proginn.com/d/5af3107aa273',
      'https://example.com/d/5af3107aa273',
      'not-a-url',
    ])('非职位 URL %s 返回 null', (url) => {
      expect(adapter.parseExternalId(url)).toBeNull();
    });
  });

  describe('parseList', () => {
    it('解析第 1 页列表项的外部 ID、链接、标题与预算文本', () => {
      const items = adapter.parseList(LIST_HTML, LIST_URL);

      expect(items).toHaveLength(3);
      // cleanText 做 NFKC 规范化，全角￥输出为半角 ¥
      expect(items[0]).toEqual({
        externalId: '5af3107aa27b',
        url: 'https://job.proginn.com/d/5af3107aa27b',
        title: '运维',
        budgetText: '¥6-12K/月',
        publishedText: '11月28日',
        tags: ['MySQL', 'SQLServer', 'Python', '5-10年经验', '1个月', '驻场', '昆明'],
      });
      expect(items[2]?.externalId).toBe('5af3107aa273');
      expect(items[2]?.title).toBe('人工智能');
      expect(items[2]?.budgetText).toBe('¥1-6K/月');
      expect(items[2]?.publishedText).toBe('11月27日');
    });

    it('解析第 2 页列表项，卡片顺序与页面一致', () => {
      const items = adapter.parseList(LIST_PAGE2_HTML, 'https://job.proginn.com/job/?page=2');

      expect(items.map((item) => item.externalId)).toEqual([
        '5af3107aa26e',
        '5af3107aa26c',
        '5af3107aa268',
      ]);
      expect(items[0]?.title).toBe('产品经理');
      expect(items[0]?.budgetText).toBe('¥12-18K/月');
      expect(items[0]?.publishedText).toBe('11月26日');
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
      <html><body><div class="main">
        <a class="cell"><span class="topArea"><span class="left">无链接卡片</span></span></a>
        <a class="cell"><span class="topArea"><span class="left">另一张无链接卡片</span></span></a>
        <a href="/d/5af3107aa27b" class="cell"><span class="topArea"><span class="left">正常卡片</span></span></a>
      </div></body></html>`;
      expect(() => adapter.parseList(broken, LIST_URL)).toThrowError(AppError);
    });
  });

  describe('parseDetail', () => {
    it('解析开放中职位详情页的 DOM 字段与 inline script 状态', () => {
      const detail = adapter.parseDetail(DETAIL_HTML, DETAIL_URL);

      expect(detail.externalId).toBe('5af3107aa273');
      expect(detail.url).toBe(DETAIL_URL);
      expect(detail.title).toBe('人工智能-远程-1个月');
      expect(detail.descriptionText).toContain('AI 编程 agent 的能力评测');
      // cleanText 做 NFKC 规范化，全角标点输出为半角
      expect(detail.descriptionText).toContain('按小时或按任务结算,具体面议');
      expect(detail.contentText).toContain('人工智能-远程-1个月');
      expect(detail.contentText).toContain('公司信息');
      expect(detail.budgetText).toBe('¥1-6K/月');
      expect(detail.publishedText).toBe('2026-11-27 14:59');
      expect(detail.tags).toEqual(['远程', '5-10年经验']);
      expect(detail.statusText).toBe('开放中');
      expect(detail.sourceClosed).toBe(false);
    });

    it('inline script 缺失时容忍：状态未知、非关闭，标签回退到 DOM', () => {
      const noScript = DETAIL_HTML.replace(/<script>[\s\S]*<\/script>/, '');
      const detail = adapter.parseDetail(noScript, DETAIL_URL);

      expect(detail.statusText).toBeUndefined();
      expect(detail.sourceClosed).toBe(false);
      expect(detail.tags).toEqual(['5-10年经验']);
    });

    it('详情页缺失标题时抛 PAGE_STRUCTURE_CHANGED', () => {
      const noTitle = '<html><body><div class="contentArea"><div>正文</div></div></body></html>';
      expect(() => adapter.parseDetail(noTitle, DETAIL_URL)).toThrowError(AppError);
    });

    it('statusName 为已结束时 sourceClosed 为 true', () => {
      const detail = adapter.parseDetail(DETAIL_CLOSED_HTML, DETAIL_URL);

      expect(detail.statusText).toBe('已结束');
      expect(detail.sourceClosed).toBe(true);
    });

    it('script 缺失且 DOM 含已结束标记时 sourceClosed 为 true', () => {
      const noScript = DETAIL_CLOSED_HTML.replace(/<script>[\s\S]*<\/script>/, '');
      const withMarker = noScript.replace(
        '<div class="jobTitleArea">',
        '<div class="jobTitleArea"><span>已结束</span>',
      );
      const detail = adapter.parseDetail(withMarker, DETAIL_URL);

      expect(detail.statusText).toBeUndefined();
      expect(detail.sourceClosed).toBe(true);
    });
  });

  describe('normalize', () => {
    it('详情页字段解析为结构化字段：预算、发布时间、描述', () => {
      const detail = adapter.parseDetail(DETAIL_HTML, DETAIL_URL);
      const normalized = adapter.normalize(null, detail, NOW);

      expect(normalized.externalId).toBe('5af3107aa273');
      expect(normalized.sourceUrl).toBe(DETAIL_URL);
      expect(normalized.title).toBe('人工智能-远程-1个月');
      expect(normalized.description).toContain('AI 编程 agent 的能力评测');
      expect(normalized.detailText).toContain('公司信息');
      // ￥1-6K/月 为月薪区间（兼职职位），存入 budgetMin/MaxCents
      expect(normalized.budgetMinCents).toBe(100000);
      expect(normalized.budgetMaxCents).toBe(600000);
      expect(normalized.budgetText).toBe('¥1-6K/月');
      expect(normalized.durationDays).toBeNull();
      expect(normalized.publishedAt).toEqual(new Date('2026-11-27T06:59:00.000Z'));
      expect(normalized.deadlineAt).toBeNull();
      expect(normalized.tags).toEqual(['远程', '5-10年经验']);
      expect(normalized.sourceClosed).toBe(false);
    });

    it('详情缺字段时以列表项兜底：发布时间与工期标签', () => {
      const detail = adapter.parseDetail(
        DETAIL_HTML.replace(/<div class="publishTime"><span>[^<]*<\/span><\/div>/, ''),
        DETAIL_URL,
      );
      const listItem = adapter.parseList(LIST_HTML, LIST_URL)[0];
      const normalized = adapter.normalize(listItem ?? null, detail, NOW);

      // 列表发布时间"11月28日"无年份，按 now（上海时区）补当前年份
      expect(normalized.publishedAt).toEqual(new Date('2026-11-27T16:00:00.000Z'));
      expect(normalized.durationDays).toBe(30);
    });

    it('标签合并列表与详情并标准化（小写、去重）', () => {
      const listItem = adapter.parseList(LIST_HTML, LIST_URL)[0];
      const detail = adapter.parseDetail(DETAIL_HTML, DETAIL_URL);
      const normalized = adapter.normalize(listItem ?? null, detail, NOW);

      expect(normalized.tags).toEqual([
        'mysql',
        'sqlserver',
        'python',
        '5-10年经验',
        '1个月',
        '驻场',
        '昆明',
        '远程',
      ]);
    });

    it('预算面议或缺失时 min/max 为 null，预算文本保留', () => {
      const detail = adapter.parseDetail(
        DETAIL_HTML.replace(/<div class="jobPrice">[^<]*<\/div>/, ''),
        DETAIL_URL,
      );
      const normalized = adapter.normalize(null, detail, NOW);

      expect(normalized.budgetMinCents).toBeNull();
      expect(normalized.budgetMaxCents).toBeNull();
      expect(normalized.budgetText).toBeNull();
    });

    it('已结束职位 normalize 后 sourceClosed 为 true', () => {
      const detail = adapter.parseDetail(DETAIL_CLOSED_HTML, DETAIL_URL);
      const normalized = adapter.normalize(null, detail, NOW);

      expect(normalized.sourceClosed).toBe(true);
    });
  });
});

describe('parseNextPageUrl（增量采集翻页）', () => {
  const adapter = createProgrammerInnAdapter();
  const listHtml = readFileSync(
    path.resolve(import.meta.dirname, '../../../../fixtures/programmer_inn/sample-list.html'),
    'utf8',
  );
  // 采样页可能不含分页器；分页行为用最小片段锁定
  const withNext = '<div class="el-pagination"><button type="button" class="btn-next"></button></div>';
  const exhausted =
    '<div class="el-pagination"><button type="button" class="btn-next" disabled></button></div>';

  it('有下一页时 page 参数 +1', () => {
    expect(adapter.parseNextPageUrl?.(withNext, 'https://job.proginn.com/job/?page=1')).toBe(
      'https://job.proginn.com/job/?page=2',
    );
  });

  it('到最后一页返回 null', () => {
    expect(adapter.parseNextPageUrl?.(exhausted, 'https://job.proginn.com/job/?page=9')).toBeNull();
  });

  it('真实列表采样页能安全解析（无分页器则 null，不抛错）', () => {
    expect(() => adapter.parseNextPageUrl?.(listHtml, 'https://job.proginn.com/job/')).not.toThrow();
  });
});
