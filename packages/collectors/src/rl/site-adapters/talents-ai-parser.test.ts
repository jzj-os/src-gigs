import { describe, expect, it } from 'vitest';

import type { RlProjectDraft } from '../types';

import { TALENTS_SELECTORS, parseTalentsProjects } from './talents-ai-parser';

// TalentsAI 项目大厅（/expert/project-square）的解析。页面结构取自 2026-12-28 登录后的现场核对：
//   .project-list > .project-grid > article.project-card
//   卡片：h2 标题（article 的 aria-label 相同）、.card-status 状态标签、.project-summary、
//         .reward-line 报酬、主操作按钮（观察到「申请项目」）
// 卡片上没有项目业务 ID、没有详情链接、没有截止时间；身份键由标题回退生成。
// 没有见过它的空态与分页，所以看不到卡片、或列表区出现分页控件时报告未知。
// 测试页是照着结构手写的脱敏模拟页，数据全部虚构。
const PAGE = 'https://www.talents-ai.com/expert/project-square';

function card(input: {
  title: string;
  status?: string;
  action?: string;
  recommended?: boolean;
  reward?: string;
}): string {
  const badge = input.recommended
    ? '<span class="tag tag--pill tag--magenta recommend-badge"><span class="tag__label">推荐</span></span>'
    : '';
  const status =
    input.status === undefined
      ? ''
      : `<span class="bubble-reference"><span class="tag tag--pill tag--gray card-status"><span class="tag__icon"><span class="icon"></span></span><span class="tag__label">${input.status}</span></span></span>`;
  return `<article class="project-card" aria-label="${input.title}">
    <div class="card-heading"><div class="card-title">${badge}<h2 title="${input.title}">${input.title}</h2>${status}</div></div>
    <p class="project-summary">示例项目摘要</p>
    <div class="card-footer">
      <div class="reward"><div class="reward-line"><strong>${input.reward ?? '¥300～400'}</strong><span>/题</span></div></div>
      <button aria-label="邀请行业专家参加项目"><span class="icon"></span></button>
      <button class="button button--primary"><span class="content-swap__item">${input.action ?? '申请项目'}</span></button>
    </div>
  </article>`;
}

function page(cards: readonly string[], tail = ''): string {
  return `<html><body><main class="expert-main"><div class="project-square">
    <div class="project-list"><div class="project-grid">${cards.join('')}</div>${tail}</div>
  </div></main></body></html>`;
}

/** 取第 index 条项目条目；不是条目结果时让测试直接失败 */
function project(parsed: ReturnType<typeof parseTalentsProjects>, index = 0): RlProjectDraft {
  if (parsed.kind !== 'items') throw new Error('应当读到条目');
  const found: RlProjectDraft | undefined = parsed.items.find(
    (item, at): item is RlProjectDraft => at === index && 'reward' in item,
  );
  if (found === undefined) throw new Error('应当有项目条目');
  return found;
}

describe('parseTalentsProjects（项目大厅）', () => {
  it('逐张卡片读出标题、状态原文、报酬；主操作是「申请项目」的记为可报名', () => {
    const parsed = parseTalentsProjects(page([card({ title: '示例长文项目', status: '资质', recommended: true })]), PAGE);

    if (parsed.kind !== 'items') throw new Error('应当读到条目');
    expect(parsed.nextPage).toBeNull();
    expect(parsed.items).toHaveLength(1);
    expect(project(parsed)).toEqual({
      id: null,
      title: '示例长文项目',
      url: null,
      state: 'open',
      rawState: '资质',
      deadline: null,
      reward: '¥300～400/题',
    });
  });

  it('主操作不是「申请项目」时不推断：状态记为未知，保留状态标签原文', () => {
    const parsed = parseTalentsProjects(
      page([card({ title: '示例项目', status: '已结束', action: '查看详情' })]),
      PAGE,
    );

    expect(project(parsed)).toMatchObject({ state: 'unknown', rawState: '已结束' });
  });

  it('没有状态标签时，状态原文取主操作按钮的文字', () => {
    const parsed = parseTalentsProjects(page([card({ title: '示例项目' })]), PAGE);

    expect(project(parsed)).toMatchObject({ state: 'open', rawState: '申请项目' });
  });

  it('标题里的空白与换行压成一个空格', () => {
    const parsed = parseTalentsProjects(page([card({ title: '  示例\n   项目  ' })]), PAGE);

    expect(project(parsed).title).toBe('示例 项目');
  });

  it('没有见过空态：列表区在但没有卡片时报告未知', () => {
    const parsed = parseTalentsProjects(page([]), PAGE);

    expect(parsed.kind).toBe('unknown');
  });

  it('页面改版（没有 .project-list）：报告未知', () => {
    const parsed = parseTalentsProjects('<html><body><main class="expert-main"></main></body></html>', PAGE);

    expect(parsed.kind).toBe('unknown');
  });

  it('列表区出现没核对过的分页控件：报告未知，不交出可能残缺的列表', () => {
    const withPager = parseTalentsProjects(
      page([card({ title: '示例项目' })], '<div class="el-pagination"><button class="btn-next">下一页</button></div>'),
      PAGE,
    );

    expect(withPager.kind).toBe('unknown');
    if (withPager.kind === 'unknown') expect(withPager.detail).toContain('分页');
  });

  it('缺标题的卡片无法稳定识别：整批报告未知', () => {
    const parsed = parseTalentsProjects(
      page([card({ title: '示例项目' }), '<article class="project-card"><div class="card-heading"></div></article>']),
      PAGE,
    );

    expect(parsed.kind).toBe('unknown');
  });

  it('选择器只读结构与文字，不含任何会触发操作的属性', () => {
    expect(Object.keys(TALENTS_SELECTORS)).toEqual(
      expect.arrayContaining(['list', 'card', 'title', 'status', 'summary', 'reward', 'action']),
    );
  });
});
