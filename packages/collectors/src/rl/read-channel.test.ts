import { AppError } from '@os/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SafeContext } from '../browser/safe-context';
import { readRlList } from './read-channel';
import type { RlItemDraft, RlListParser } from './types';

// 10-rl-monitor.md「每轮流程」「回归测试」：按已核对的分页走到末页；重复页、超过 20 页、
// 超时记为部分覆盖；明确空态可提交空集，空白骨架屏报告未知；未登录 / 挑战页 / 未知跳转各归其位。
const HALL = 'https://rl.test/hall';
const page = (url: string, html: string) => ({ url, html });
const item = (id: string): RlItemDraft => ({
  id,
  title: `项目 ${id}`,
  url: null,
  state: 'open',
  rawState: '可报名',
  deadline: null,
});

function parser(
  pages: Record<string, { items: RlItemDraft[]; next: string | null; empty?: boolean }>,
): RlListParser {
  return (html) => {
    const current = pages[html];
    if (current === undefined) return { kind: 'unknown', detail: '既没有条目也没有空态' };
    if (current.empty === true) return { kind: 'empty' };
    return { kind: 'items', items: current.items, nextPage: current.next };
  };
}

function fakeContext(sequence: readonly (ReturnType<typeof page> | Error)[]) {
  const fetchHtml = vi.fn(async () => {
    const next = sequence[fetchHtml.mock.calls.length - 1];
    if (next === undefined) throw new Error('超出预设的页面数：测试多导航了一次');
    if (next instanceof Error) throw next;
    return next;
  });
  const lastPage = () => {
    const last = sequence[fetchHtml.mock.calls.length - 1];
    return last instanceof Error ? { url: HALL, html: '' } : last;
  };
  // 假时钟：等待上限靠 Date.now 推进来判断，这里跟着 waitForTimeout 往前拨
  const waitForTimeout = vi.fn(async (ms: number) => {
    vi.advanceTimersByTime(ms);
  });
  return {
    fetchHtml,
    readContent: vi.fn(async () => lastPage()),
    waitForTimeout,
  } as unknown as SafeContext;
}

describe('readRlList（栏目列表读取）', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });
  it('只有一页：ok 且完整覆盖，条目原样返回', async () => {
    const result = await readRlList(
      fakeContext([page(HALL, 'p1')]),
      HALL,
      parser({ p1: { items: [item('A')], next: null } }),
    );

    expect(result).toMatchObject({ status: 'ok', coverage: 'complete', pages: 1 });
    expect(result.items.map((row) => row.id)).toEqual(['A']);
  });

  it('跟随已核对的分页走到末页，条目合并', async () => {
    const ctx = fakeContext([page(HALL, 'p1'), page(`${HALL}?page=2`, 'p2')]);

    const result = await readRlList(
      ctx,
      HALL,
      parser({
        p1: { items: [item('A')], next: `${HALL}?page=2` },
        p2: { items: [item('B')], next: null },
      }),
    );

    expect(result).toMatchObject({ status: 'ok', coverage: 'complete', pages: 2 });
    expect(result.items.map((row) => row.id)).toEqual(['A', 'B']);
  });

  it('明确的空态：ok 且完整，提交空集', async () => {
    const result = await readRlList(
      fakeContext([page(HALL, 'p1')]),
      HALL,
      parser({ p1: { items: [], next: null, empty: true } }),
    );

    expect(result).toMatchObject({ status: 'ok', coverage: 'complete', pages: 1, items: [] });
  });

  it('空白骨架屏（既无条目也无空态）：报告未知，不算空列表', async () => {
    const result = await readRlList(fakeContext([page(HALL, 'skeleton')]), HALL, parser({}));

    expect(result).toMatchObject({
      status: 'layout_changed',
      coverage: 'none',
      pages: 1,
      items: [],
    });
    expect(result.detail).toContain('既没有条目也没有空态');
  });

  it('第 2 页与第 1 页相同（分页不推进）：部分覆盖，不带条目', async () => {
    const ctx = fakeContext([page(HALL, 'p1'), page(`${HALL}?page=2`, 'p1-again')]);

    const result = await readRlList(
      ctx,
      HALL,
      parser({
        p1: { items: [item('A')], next: `${HALL}?page=2` },
        'p1-again': { items: [item('A')], next: `${HALL}?page=3` },
      }),
    );

    expect(result).toMatchObject({ status: 'partial', coverage: 'partial', items: [] });
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(2);
  });

  it('超过 20 页仍未到末页：部分覆盖并停止', async () => {
    const many = Array.from({ length: 25 }, (_, index) =>
      page(`${HALL}?page=${index + 1}`, `p${index + 1}`),
    );
    const pages = Object.fromEntries(
      many.map((_, index) => [
        `p${index + 1}`,
        { items: [item(`I${index}`)], next: `${HALL}?page=${index + 2}` },
      ]),
    );

    const result = await readRlList(fakeContext(many), HALL, parser(pages));

    expect(result).toMatchObject({ status: 'partial', coverage: 'partial', pages: 20, items: [] });
  });

  it.each<[string, string, string]>([
    ['未登录跳转', 'SESSION_EXPIRED', 'login_required'],
    ['挑战页', 'CHALLENGE_DETECTED', 'blocked'],
    ['访问受限', 'ACCESS_RESTRICTED', 'blocked'],
    ['未知跳转', 'UNEXPECTED_REDIRECT', 'blocked'],
    ['临时网络错误', 'SOURCE_UNAVAILABLE', 'network_error'],
    ['导航上限', 'PAGE_LIMIT_REACHED', 'partial'],
  ])('%s → %s 映射为 %s，不带条目，且不自行重试', async (_label, code, status) => {
    const ctx = fakeContext([new AppError(code, 'x')]);

    const result = await readRlList(ctx, HALL, parser({}));

    expect(result.status).toBe(status);
    expect(result.items).toEqual([]);
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(1);
  });

  it('已读到条目后登录过期：login_required，已读条目不外带', async () => {
    const ctx = fakeContext([page(HALL, 'p1'), new AppError('SESSION_EXPIRED', '登录已失效')]);

    const result = await readRlList(
      ctx,
      HALL,
      parser({ p1: { items: [item('A')], next: `${HALL}?page=2` } }),
    );

    expect(result).toMatchObject({ status: 'login_required', items: [] });
  });

  it('列表在页面加载后才由前端渲染：不重新导航，等页面内容再读几次直到列表出现', async () => {
    const catalog = (cards: string) => `<section data-rl="catalog"><ul data-rl="list">${cards}</ul></section>`;
    const render = () => catalog('<li data-rl="row" data-id="A"><span data-rl="title">项目 A</span></li>');
    const itemA: RlItemDraft = { id: 'A', title: '项目 A', url: null, state: 'open', rawState: '可报名', deadline: null };
    const parse: RlListParser = (html) =>
      html.includes('data-rl="row"') ? { kind: 'items', items: [itemA], nextPage: null } : { kind: 'unknown', detail: '还没有列表行' };
    const fetchHtml = vi.fn(async () => ({ url: HALL, html: catalog('') }));
    // 第 1、2 次读内容时还没渲染，第 3 次才有
    const readContent = vi
      .fn()
      .mockResolvedValueOnce({ url: HALL, html: catalog('') })
      .mockResolvedValueOnce({ url: HALL, html: catalog('') })
      .mockResolvedValue({ url: HALL, html: render() });
    const waitForTimeout = vi.fn(async () => undefined);
    const ctx = { fetchHtml, readContent, waitForTimeout } as unknown as SafeContext;

    const result = await readRlList(ctx, HALL, parse);

    expect(result).toMatchObject({ status: 'ok', coverage: 'complete', pages: 1 });
    expect(result.items.map((row) => row.id)).toEqual(['A']);
    expect(fetchHtml).toHaveBeenCalledTimes(1);
    expect(readContent).toHaveBeenCalledTimes(3);
  });

  it('等到上限列表仍未出现：按最后一次的未知结果报告，只导航一次', async () => {
    const catalog = '<section data-rl="catalog"><ul data-rl="list"></ul></section>';
    const parse: RlListParser = () => ({ kind: 'unknown', detail: '还没有列表行' });
    const fetchHtml = vi.fn(async () => ({ url: HALL, html: catalog }));
    const readContent = vi.fn(async () => ({ url: HALL, html: catalog }));
    const waits: number[] = [];
    const ctx = {
      fetchHtml,
      readContent,
      waitForTimeout: vi.fn(async (ms: number) => {
        waits.push(ms);
        vi.advanceTimersByTime(ms);
      }),
    } as unknown as SafeContext;

    const result = await readRlList(ctx, HALL, parse);

    expect(result).toMatchObject({ status: 'layout_changed', coverage: 'none', pages: 1, items: [] });
    expect(result.detail).toBe('还没有列表行');
    expect(fetchHtml).toHaveBeenCalledTimes(1);
    expect(readContent.mock.calls.length).toBeGreaterThan(1);
  });

  it('无法归类的异常原样抛出，交给上层记为该轮失败', async () => {
    const ctx = fakeContext([new Error('磁盘已满')]);

    await expect(readRlList(ctx, HALL, parser({}))).rejects.toThrow('磁盘已满');
  });
});
