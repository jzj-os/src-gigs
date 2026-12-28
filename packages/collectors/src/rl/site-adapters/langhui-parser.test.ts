import { describe, expect, it } from 'vitest';

import { parseLanghuiProjects } from './langhui-parser';
import type { RlProjectDraft } from '../types';

/** 取第一条项目条目；不是条目结果时让测试直接失败 */
function firstProject(parsed: ReturnType<typeof parseLanghuiProjects>): RlProjectDraft {
  if (parsed.kind !== 'items') throw new Error('应当读到条目');
  const first: RlProjectDraft | undefined = parsed.items.find(
    (item): item is RlProjectDraft => 'deadline' in item,
  );
  if (first === undefined) throw new Error('应当有项目条目');
  return first;
}

// 朗慧公开项目列表的解析（页面结构取自 2026-12-28 的现场核对：服务端渲染的 article.pp-card）。
// 测试页是照着结构手写的脱敏模拟页，数据全部虚构。
// 没有看到过它的空态，所以看不到卡片时报告未知，而不是「没有项目」。
const PAGE = 'https://w.langhuiai.com/expert-login';

function card(input: {
  id: string;
  badge: string;
  badgeClass?: string;
  domain: string;
  title: string;
  summary?: string;
  date?: string;
}): string {
  return `<article class="pp-card">
    <div class="pp-card-top"><span class="pp-card-number">${input.id}</span><span class="pp-badge ${input.badgeClass ?? ''}">${input.badge}</span></div>
    <div class="pp-domain">${input.domain}</div>
    <h3><a href="/projects/${input.id}">${input.title}</a></h3>
    <p class="pp-summary">${input.summary ?? '示例项目摘要'}</p>
    <div class="pp-card-date"><span>项目截止日期</span><strong>${input.date ?? '待确认'}</strong></div>
    <div class="pp-card-actions"><a class="pp-button pp-secondary" href="/projects/${input.id}">查看项目</a><button type="button" class="pp-button pp-primary">报名参与</button></div>
  </article>`;
}

function page(cards: readonly string[], resultCount: number | null): string {
  const counter = resultCount === null ? '' : `<div class="pp-results" role="status">筛选结果 · ${resultCount}</div>`;
  return `<html><body><section class="pp-catalog">
    ${counter}
    <div class="pp-grid">${cards.join('')}</div>
  </section></body></html>`;
}

const OPEN = { badge: '开放报名', badgeClass: 'is-open' };
const CLOSED = { badge: '报名已截止' };

describe('parseLanghuiProjects（朗慧公开项目列表）', () => {
  it('逐张卡片读出编号、标题、站内链接、状态原文、方向与截止日期', () => {
    const parsed = parseLanghuiProjects(
      page(
        [
          card({ id: 'T20990001', ...OPEN, domain: '医疗健康 / 数据咨询', title: '示例工作坊讲者', date: '2027年1月19日' }),
          card({ id: 'T20990002', ...CLOSED, domain: '信息技术 / 数据标注', title: '示例标注项目', date: '2026年12月31日' }),
        ],
        2,
      ),
      PAGE,
    );

    expect(parsed.kind).toBe('items');
    if (parsed.kind !== 'items') throw new Error('应当读到条目');
    expect(parsed.nextPage).toBeNull();
    expect(parsed.items).toEqual([
      {
        id: 'T20990001',
        title: '示例工作坊讲者',
        url: 'https://w.langhuiai.com/projects/T20990001',
        state: 'open',
        rawState: '开放报名',
        deadline: '2027-01-19T23:59:59+08:00',
        direction: '医疗健康 / 数据咨询',
      },
      {
        id: 'T20990002',
        title: '示例标注项目',
        url: 'https://w.langhuiai.com/projects/T20990002',
        state: 'closed',
        rawState: '报名已截止',
        deadline: '2026-12-31T23:59:59+08:00',
        direction: '信息技术 / 数据标注',
      },
    ]);
  });

  it('只有日期没有时刻的截止日期按当日最后一秒（上海时间）；「待确认」等非日期留空', () => {
    const parsed = parseLanghuiProjects(
      page([card({ id: 'T20990003', ...OPEN, domain: 'd', title: 't', date: '待确认' })], 1),
      PAGE,
    );

    expect(firstProject(parsed).deadline).toBeNull();
  });

  it('没见过的状态徽标不推断，记为状态未知并保留原文', () => {
    const parsed = parseLanghuiProjects(
      page([card({ id: 'T20990004', badge: '项目进行中', domain: 'd', title: 't' })], 1),
      PAGE,
    );

    expect(firstProject(parsed)).toMatchObject({ state: 'unknown', rawState: '项目进行中' });
  });

  it('卡片数与页面的结果计数不一致（可能有未核对的分页）：报告未知，不交出残缺列表', () => {
    const parsed = parseLanghuiProjects(page([card({ id: 'T20990005', ...OPEN, domain: 'd', title: 't' })], 12), PAGE);

    expect(parsed.kind).toBe('unknown');
    if (parsed.kind === 'unknown') expect(parsed.detail).toContain('不一致');
  });

  it('没有卡片也没有见过空态：报告未知，不说「没有项目」', () => {
    const parsed = parseLanghuiProjects(page([], 0), PAGE);

    expect(parsed.kind).toBe('unknown');
  });

  it('页面改版（既没有卡片也没有目录区）：报告未知', () => {
    const parsed = parseLanghuiProjects('<html><body><div class="skeleton"></div></body></html>', PAGE);

    expect(parsed.kind).toBe('unknown');
  });

  it('缺编号或标题的卡片不丢弃整批：有问题的卡片被跳过并计入不一致', () => {
    const broken = '<article class="pp-card"><span class="pp-card-number"></span><h3><a href="/projects/x"></a></h3></article>';
    const parsed = parseLanghuiProjects(page([card({ id: 'T20990006', ...OPEN, domain: 'd', title: 't' }), broken], 2), PAGE);

    expect(parsed.kind).toBe('unknown');
  });

});
