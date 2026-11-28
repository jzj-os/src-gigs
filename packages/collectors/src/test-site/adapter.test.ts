import { describe, expect, it } from 'vitest';

import { AppError } from '@os/core';

import { createTestSiteAdapter } from './adapter';

// 06 §9：TestSiteAdapter 与模拟站点页面结构配套。
// 页面 HTML 与 server.ts 的路由输出保持一致（内联 Fixture）。
const BASE = 'http://127.0.0.1:9000';
const adapter = createTestSiteAdapter(BASE);

const LIST_HTML = `
<html><body>
  <ul data-test="list">
    <li data-test="item">
      <a data-test="item-link" href="${BASE}/items/9001">进入详情</a>
      <span data-test="item-title">客户管理系统开发</span>
      <span data-test="item-budget">预算 5000-10000 元</span>
    </li>
    <li data-test="item">
      <a data-test="item-link" href="${BASE}/items/9002">进入详情</a>
      <span data-test="item-title">办公自动化脚本</span>
    </li>
  </ul>
</body></html>`;

const DETAIL_HTML = `
<html><body>
  <h1 data-test="title">客户管理系统开发</h1>
  <div data-test="description">需要一套客户管理系统，包含客户录入与跟进记录。</div>
  <div data-test="budget">5000-10000</div>
  <div data-test="duration">30天</div>
  <div data-test="published">2026-11-20</div>
  <div data-test="content">功能需求：客户录入、跟进记录、报表导出。</div>
</body></html>`;

const NOW = new Date('2026-11-28T04:00:00.000Z');

describe('TestSiteAdapter', () => {
  it('元信息：来源码、白名单、登录与验证页配置', () => {
    expect(adapter.sourceCode).toBe('test_site');
    expect(adapter.allowedHosts).toEqual(['127.0.0.1']);
    expect(adapter.loginUrl).toBe(`${BASE}/login`);
    expect(adapter.sessionCheckUrl).toBe(`${BASE}/session`);
    expect(adapter.loginUrlPattern.test(`${BASE}/login`)).toBe(true);
    expect(adapter.challengeSelectors.length).toBeGreaterThan(0);
  });

  describe('parseList', () => {
    it('解析出列表项的外部 ID、链接与标题', () => {
      const items = adapter.parseList(LIST_HTML, `${BASE}/list`);

      expect(items).toHaveLength(2);
      expect(items[0]?.externalId).toBe('9001');
      expect(items[0]?.url).toBe(`${BASE}/items/9001`);
      expect(items[0]?.title).toBe('客户管理系统开发');
      expect(items[0]?.budgetText).toBe('预算 5000-10000 元');
    });

    it('列表为空时抛 PAGE_STRUCTURE_CHANGED（不可重试）', () => {
      const empty = '<html><body><ul data-test="list"></ul></body></html>';
      try {
        adapter.parseList(empty, `${BASE}/empty-list`);
        throw new Error('应当抛错');
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect((error as AppError).code).toBe('PAGE_STRUCTURE_CHANGED');
        expect((error as AppError).retryable).toBe(false);
      }
    });

    it('超过一半的项缺少 externalId 或标题时抛 PAGE_STRUCTURE_CHANGED', () => {
      const broken = `
      <html><body><ul data-test="list">
        <li data-test="item"><span data-test="item-title">无链接的项</span></li>
        <li data-test="item"><a data-test="item-link" href="${BASE}/other">非订单链接</a></li>
        <li data-test="item"><a data-test="item-link" href="${BASE}/items/9003">进入详情</a><span data-test="item-title">正常项</span></li>
      </ul></body></html>`;
      expect(() => adapter.parseList(broken, `${BASE}/list`)).toThrowError(AppError);
    });
  });

  describe('parseDetail', () => {
    it('解析详情页字段', () => {
      const detail = adapter.parseDetail(DETAIL_HTML, `${BASE}/items/9001`);

      expect(detail.externalId).toBe('9001');
      expect(detail.title).toBe('客户管理系统开发');
      expect(detail.descriptionText).toContain('客户录入与跟进记录');
      expect(detail.contentText).toContain('报表导出');
      expect(detail.budgetText).toBe('5000-10000');
      expect(detail.durationText).toBe('30天');
      expect(detail.publishedText).toBe('2026-11-20');
      expect(detail.sourceClosed).toBe(false);
    });

    it('页面带已结束标记时 sourceClosed 为 true', () => {
      const closed = DETAIL_HTML.replace(
        '</body>',
        '  <span data-test="closed">项目已结束</span>\n</body>',
      );
      expect(adapter.parseDetail(closed, `${BASE}/items/9001`).sourceClosed).toBe(true);
    });

    it('详情页缺失标题时抛 PAGE_STRUCTURE_CHANGED', () => {
      const noTitle = '<html><body><div data-test="content">只有正文</div></body></html>';
      expect(() => adapter.parseDetail(noTitle, `${BASE}/items/9001`)).toThrowError(AppError);
    });
  });

  describe('normalize', () => {
    it('预算、工期、发布时间解析为结构化字段', () => {
      const detail = adapter.parseDetail(DETAIL_HTML, `${BASE}/items/9001`);
      const normalized = adapter.normalize(null, detail, NOW);

      expect(normalized.externalId).toBe('9001');
      expect(normalized.sourceUrl).toBe(`${BASE}/items/9001`);
      expect(normalized.title).toBe('客户管理系统开发');
      expect(normalized.description).toContain('客户录入与跟进记录');
      expect(normalized.budgetMinCents).toBe(500000);
      expect(normalized.budgetMaxCents).toBe(1000000);
      expect(normalized.durationDays).toBe(30);
      expect(normalized.publishedAt).toEqual(new Date('2026-11-19T16:00:00.000Z'));
      expect(normalized.sourceClosed).toBe(false);
    });

    it('无法解析的预算保留原文，min/max 为 null', () => {
      const detail = {
        ...adapter.parseDetail(DETAIL_HTML, `${BASE}/items/9001`),
        budgetText: '价格好商量',
      };
      const normalized = adapter.normalize(null, detail, NOW);
      expect(normalized.budgetMinCents).toBeNull();
      expect(normalized.budgetMaxCents).toBeNull();
      expect(normalized.budgetText).toBe('价格好商量');
    });
  });

  describe('parseExternalId', () => {
    it.each([
      [`${BASE}/items/9001`, '9001'],
      [`${BASE}/items/9001?from=list`, '9001'],
    ])('订单 URL %s 提取外部 ID', (url, expected) => {
      expect(adapter.parseExternalId(url)).toBe(expected);
    });

    it.each([`${BASE}/list`, `${BASE}/login`, 'https://example.com/items/1'])(
      '非订单 URL %s 返回 null',
      (url) => {
        expect(adapter.parseExternalId(url)).toBeNull();
      },
    );
  });

  describe('isLoggedIn', () => {
    it('会话页含已登录标记时返回 true', () => {
      expect(adapter.isLoggedIn('<div data-session="ok">已登录</div>')).toBe(true);
    });

    it('会话页无标记或含未登录标记时返回 false', () => {
      expect(adapter.isLoggedIn('<div data-session="none">未登录</div>')).toBe(false);
      expect(adapter.isLoggedIn('<html><body></body></html>')).toBe(false);
    });
  });
});
