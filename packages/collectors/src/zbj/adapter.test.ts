import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { AppError } from '@os/core';

import { zbjAdapter } from './adapter';

// 06 §3：zbj Adapter 用脱敏采样 Fixture 离线测试（真实页面裁剪，手机号/邮箱已替换为 ***）。
const FIXTURES_DIR = path.resolve(import.meta.dirname, '../../../../fixtures/zbj');
const readFixture = (name: string): string => readFileSync(path.join(FIXTURES_DIR, name), 'utf8');

describe('ZbjAdapter 元信息', () => {
  it('来源码、白名单、登录页与会话检查配置', () => {
    expect(zbjAdapter.sourceCode).toBe('zbj');
    expect(zbjAdapter.allowedHosts).toEqual(['www.zbj.com']);
    expect(zbjAdapter.loginUrl).toBe('https://account.zbj.com/login');
    expect(zbjAdapter.sessionCheckUrl).toBe('https://www.zbj.com/xq/wzkf/');
    expect(zbjAdapter.challengeSelectors).toEqual([]);
  });

  it('loginUrlPattern 匹配登录页及其带参数的形式', () => {
    expect(zbjAdapter.loginUrlPattern.test('https://account.zbj.com/login')).toBe(true);
    expect(zbjAdapter.loginUrlPattern.test('https://account.zbj.com/login?service=xq')).toBe(true);
    expect(zbjAdapter.loginUrlPattern.test('https://account.zbj.com/login/')).toBe(true);
  });

  it('loginUrlPattern 不误伤其他 zbj 页面（verify.zbj.com 验证页由 guards 关键词覆盖）', () => {
    expect(zbjAdapter.loginUrlPattern.test('https://verify.zbj.com/captcha')).toBe(false);
    expect(zbjAdapter.loginUrlPattern.test('https://www.zbj.com/xq/wzkf/')).toBe(false);
  });
});

describe('ZbjAdapter.parseExternalId', () => {
  it.each([
    ['https://www.zbj.com/xq/cnnKaPYQ9IiMJVFp.html', 'cnnKaPYQ9IiMJVFp'],
    ['https://www.zbj.com/xq/1ZyVFWMUvjp2geuT.html?from=list', '1ZyVFWMUvjp2geuT'],
    ['https://trade.zbj.com/xq/Ab12Cd34Ef.html', 'Ab12Cd34Ef'],
  ])('需求详情 URL %s 提取外部 ID', (url, expected) => {
    expect(zbjAdapter.parseExternalId(url)).toBe(expected);
  });

  it.each([
    'https://www.zbj.com/xq/wzkf/',
    'https://www.zbj.com/xq/cnnKaPYQ9IiMJVFp',
    'https://www.zbj.com/task/cnnKaPYQ9IiMJVFp.html',
    'https://example.com/xq/cnnKaPYQ9IiMJVFp.html',
    '不是链接',
  ])('非本站需求 URL %s 返回 null', (url) => {
    expect(zbjAdapter.parseExternalId(url)).toBeNull();
  });
});

describe('ZbjAdapter.isLoggedIn', () => {
  it('需求大厅页面含需求卡片时返回 true（匿名可浏览）', () => {
    expect(zbjAdapter.isLoggedIn(readFixture('sample-list.html'))).toBe(true);
  });

  it('页面无需求卡片（被风控拦截或结构变化）时返回 false', () => {
    expect(
      zbjAdapter.isLoggedIn('<html><body><div class="error-page">访问异常</div></body></html>'),
    ).toBe(false);
    expect(zbjAdapter.isLoggedIn('<html><body></body></html>')).toBe(false);
  });
});

const LIST_URL = 'https://www.zbj.com/xq/wzkf/?page=1';

describe('ZbjAdapter.parseList', () => {
  const items = () => zbjAdapter.parseList(readFixture('sample-list.html'), LIST_URL);

  it('解析出全部需求卡片的 ID、链接与标题', () => {
    expect(items()).toHaveLength(6);
    expect(items()[0]).toEqual({
      externalId: 'cnnKaPYQ9IiMJVFp',
      url: 'https://www.zbj.com/xq/cnnKaPYQ9IiMJVFp.html',
      title: '需要搭建一个公司网站',
      budgetText: '800元',
      publishedText: '2023-11-13发布',
      statusText: '进行中',
      tags: ['招标-按时间付费'],
    });
  });

  it('预算保留原文（固定价、区间价与"待服务商报价"）', () => {
    const budgets = items().map((item) => item.budgetText);
    expect(budgets).toEqual([
      '800元',
      '待服务商报价',
      '3000元',
      '10080元',
      '100000-200000元',
      '16800元',
    ]);
  });

  it('付费方式与卡片标签合并进 tags（付费方式在前）', () => {
    const tags = items().map((item) => item.tags);
    expect(tags[1]).toEqual(['招标-按项目付费', '网站整站开发', '其他', 'PC网站']);
    expect(tags[2]).toEqual([
      '招标-按项目付费',
      '网站整站开发',
      '企业网站',
      '展示型网站',
      'PC+手机网站',
      '中文网站',
      '不限',
      '不限',
    ]);
  });

  it('状态文本含进行中与已完结两种', () => {
    const statuses = items().map((item) => item.statusText);
    expect(statuses).toEqual(['进行中', '进行中', '进行中', '已完结', '已完结', '进行中']);
  });

  it('页面无卡片时抛 PAGE_STRUCTURE_CHANGED（不可重试）', () => {
    try {
      zbjAdapter.parseList('<html><body></body></html>', LIST_URL);
      throw new Error('应当抛错');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('PAGE_STRUCTURE_CHANGED');
      expect((error as AppError).retryable).toBe(false);
    }
  });

  it('超过一半的卡片缺 externalId 或标题时抛 PAGE_STRUCTURE_CHANGED', () => {
    const broken = `
    <html><body>
      <div class="card-item-single"><span class="task-names">无链接的卡片</span></div>
      <div class="card-item-single"><a href="https://www.zbj.com/xq/other.html">非需求链接</a></div>
      <div class="card-item-single">
        <a href="https://www.zbj.com/xq/vthtaJmwfDc3wW2L.html"><span class="task-names">正常卡片</span></a>
      </div>
    </body></html>`;
    expect(() => zbjAdapter.parseList(broken, LIST_URL)).toThrowError(AppError);
  });
});

const DETAIL_URL = 'https://www.zbj.com/xq/cnnKaPYQ9IiMJVFp.html';

describe('ZbjAdapter.parseDetail（招募金额布局）', () => {
  // detail-1 对应的列表卡片：需要搭建一个公司网站（wzkf）
  const detail = () => zbjAdapter.parseDetail(readFixture('sample-detail-zhaomu.html'), DETAIL_URL);

  it('解析标题、描述、正文与外部 ID', () => {
    expect(detail().externalId).toBe('cnnKaPYQ9IiMJVFp');
    expect(detail().url).toBe(DETAIL_URL);
    expect(detail().title).toBe('需要搭建一个公司网站');
    expect(detail().descriptionText).toBe('简单模块方便平时更换图片和内容。');
    expect(detail().contentText).toContain('简单模块方便平时更换图片和内容。');
  });

  it('解析招募金额、发布时间、招募截止日期与雇用时长', () => {
    // 页面原文为全角"￥800元"，cleanText 的 NFKC 规范化为半角"¥800元"，语义不变
    expect(detail().budgetText).toBe('¥800元');
    expect(detail().publishedText).toBe('2023-11-13发布');
    expect(detail().deadlineText).toBe('2023-11-30 00:00');
    expect(detail().durationText).toBe('暂不确定');
  });

  it('付费方式与职位技能（逗号分隔）进 tags', () => {
    expect(detail().tags).toEqual([
      '招标-按时间付费',
      '企业网站',
      '内贸网站',
      '展示型网站',
      'PC+手机网站',
      '中文网站',
      '极简风格',
      '不限',
    ]);
  });

  it('状态标签为"进行中"时 statusText 为进行中且 sourceClosed 为 false', () => {
    expect(detail().statusText).toBe('进行中');
    expect(detail().sourceClosed).toBe(false);
  });
});

describe('ZbjAdapter.parseDetail（预算金额/需人才报价布局）', () => {
  // detail-rjkf-2 对应的卡片：TMS、CRM企业管理系统模版开发（rjkf）
  const BAOJIA_URL = 'https://www.zbj.com/xq/hMdEEhat9M8OePeB.html';
  const detail = () => zbjAdapter.parseDetail(readFixture('sample-detail-baojia.html'), BAOJIA_URL);

  it('预算行取"预算金额"（需人才报价），无招募截止日期', () => {
    expect(detail().title).toBe('TMS、CRM企业管理系统模版开发');
    expect(detail().budgetText).toBe('需人才报价');
    expect(detail().deadlineText).toBeUndefined();
    expect(detail().publishedText).toBe('2026-09-22发布');
    expect(detail().durationText).toBeUndefined();
  });

  it('无职位技能时 tags 只有付费方式', () => {
    expect(detail().tags).toEqual(['招标-按项目付费']);
  });
});

describe('ZbjAdapter.parseDetail（关闭态与结构异常）', () => {
  it('状态标签为"已选标"时 sourceClosed 为 true', () => {
    const detail = zbjAdapter.parseDetail(
      readFixture('sample-detail-closed.html'),
      'https://www.zbj.com/xq/cnnKaPYQ9IiMJVFp.html',
    );
    expect(detail.statusText).toBe('已选标');
    expect(detail.sourceClosed).toBe(true);
  });

  it('详情页缺失标题时抛 PAGE_STRUCTURE_CHANGED（不可重试）', () => {
    try {
      zbjAdapter.parseDetail(
        '<html><body><div class="content-main">只有正文</div></body></html>',
        DETAIL_URL,
      );
      throw new Error('应当抛错');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('PAGE_STRUCTURE_CHANGED');
      expect((error as AppError).retryable).toBe(false);
    }
  });

  it('详情页缺失状态标签时抛 PAGE_STRUCTURE_CHANGED（避免静默标为已关闭）', () => {
    const noStatus = `
    <html><body>
      <div class="content-main">
        <div class="up-name"><div class="really-title">只有标题</div></div>
      </div>
    </body></html>`;
    expect(() => zbjAdapter.parseDetail(noStatus, DETAIL_URL)).toThrowError(AppError);
  });

  it('平台"需求已关闭"占位页抛 DETAIL_CLOSED（可跳过，非结构变化）', () => {
    try {
      zbjAdapter.parseDetail(
        readFixture('sample-detail-closedpage.html'),
        'https://www.zbj.com/xq/3IG3F9Viyp8PNGax.html',
      );
      throw new Error('应当抛错');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('DETAIL_CLOSED');
      expect((error as AppError).retryable).toBe(false);
    }
  });
});

const NOW = new Date('2026-11-28T04:00:00.000Z');

describe('ZbjAdapter.normalize', () => {
  // 详情优先：招募金额布局详情 + 对应列表卡片
  const zhaomuDetail = () =>
    zbjAdapter.parseDetail(readFixture('sample-detail-zhaomu.html'), DETAIL_URL);
  const listFirst = () =>
    zbjAdapter.parseList(readFixture('sample-list.html'), LIST_URL)[0] ?? null;

  it('预算、发布时间、截止日期解析为结构化字段（详情优先）', () => {
    const normalized = zbjAdapter.normalize(listFirst(), zhaomuDetail(), NOW);

    expect(normalized.externalId).toBe('cnnKaPYQ9IiMJVFp');
    expect(normalized.sourceUrl).toBe(DETAIL_URL);
    expect(normalized.title).toBe('需要搭建一个公司网站');
    expect(normalized.description).toBe('简单模块方便平时更换图片和内容。');
    expect(normalized.budgetMinCents).toBe(80000);
    expect(normalized.budgetMaxCents).toBe(80000);
    expect(normalized.budgetText).toBe('¥800元');
    expect(normalized.publishedAt).toEqual(new Date('2023-11-12T16:00:00.000Z'));
    expect(normalized.deadlineAt).toEqual(new Date('2023-11-29T16:00:00.000Z'));
    expect(normalized.sourceClosed).toBe(false);
  });

  it('tags 合并列表与详情并去重（付费方式两处写法统一）', () => {
    const normalized = zbjAdapter.normalize(listFirst(), zhaomuDetail(), NOW);

    expect(normalized.tags).toEqual([
      '招标-按时间付费',
      '企业网站',
      '内贸网站',
      '展示型网站',
      'pc+手机网站',
      '中文网站',
      '极简风格',
      '不限',
    ]);
  });

  it('详情页缺预算与发布时间时回退到列表卡片字段', () => {
    const detail = zhaomuDetail();
    const fallback = {
      ...detail,
      budgetText: undefined,
      publishedText: undefined,
      deadlineText: undefined,
    };
    const normalized = zbjAdapter.normalize(listFirst(), fallback, NOW);

    // 回退后仍走预算解析："800元" → 80000 分
    expect(normalized.budgetMinCents).toBe(80000);
    expect(normalized.budgetMaxCents).toBe(80000);
    expect(normalized.budgetText).toBe('800元');
    expect(normalized.publishedAt).toEqual(new Date('2023-11-12T16:00:00.000Z'));
    expect(normalized.deadlineAt).toBeNull();
  });

  it('"待服务商报价"的预算 min/max 为 null 且保留原文', () => {
    const detail = zhaomuDetail();
    const normalized = zbjAdapter.normalize(null, { ...detail, budgetText: '待服务商报价' }, NOW);

    expect(normalized.budgetMinCents).toBeNull();
    expect(normalized.budgetMaxCents).toBeNull();
    expect(normalized.budgetText).toBe('待服务商报价');
  });

  it('list 为 null 时也能标准化（手动录入链接场景）', () => {
    const normalized = zbjAdapter.normalize(null, zhaomuDetail(), NOW);

    expect(normalized.externalId).toBe('cnnKaPYQ9IiMJVFp');
    expect(normalized.tags.length).toBeGreaterThan(0);
  });
});
