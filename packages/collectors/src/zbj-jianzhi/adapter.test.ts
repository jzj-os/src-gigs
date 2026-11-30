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
const LIST_URL = 'https://jianzhi.zbj.com/search.html?keyword=AI';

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
