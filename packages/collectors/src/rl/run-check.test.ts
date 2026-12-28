import { AppError, identityDigest } from '@os/core';
import type { RlBatch } from '@os/shared';
import { describe, expect, it, vi } from 'vitest';

import type { SafeContext } from '../browser/safe-context';
import { runRlCheck, type RlCheckDeps } from './run-check';
import type { RlListParser, RlSiteAdapter } from './types';

// 10-rl-monitor.md「每轮流程和人工登录」「数据与变化判定」：
// 入口判断登录状态 → 比对页面稳定身份标识的本地摘要 → 通知与项目分别读取、各自成批。
// 身份不符或无法确认时不采集；临时网络错误延迟 60 秒重试一次；入口或选择器待验时不采集。
const AT = '2026-12-26T14:30:00+08:00';
const NOW = () => new Date(AT);
const ENTRY = 'https://rl.test/expert/dashboard';
const IDENTITY_URL = 'https://rl.test/expert/account';
const NOTICES = 'https://rl.test/expert/notices';
const HALL = 'https://rl.test/expert/projects';
const EXPERT = 'expert-1001';
const IDENTIFIED = `<span data-user="${EXPERT}">专家</span>`;
const NO_SLEEP = async () => undefined;

const tokenParser =
  (channel: 'projects' | 'notices', tokens: Record<string, 'ok' | 'empty'>): RlListParser =>
  (html) => {
    const kind = tokens[html];
    if (kind === undefined) return { kind: 'unknown', detail: `未识别的页面：${html}` };
    if (kind === 'empty') return { kind: 'empty' };
    return {
      kind: 'items',
      items:
        channel === 'projects'
          ? [
              {
                id: html,
                title: `项目 ${html}`,
                url: null,
                state: 'open',
                rawState: '可报名',
                deadline: null,
              },
            ]
          : [{ id: html, title: `通知 ${html}`, url: null, unread: true }],
      nextPage: null,
    };
  };

function adapter(overrides: Partial<RlSiteAdapter> = {}): RlSiteAdapter {
  return {
    site: 'talents_ai',
    allowedHosts: ['rl.test'],
    loginUrlPattern: /\/login/,
    challengeSelectors: [],
    entryUrl: ENTRY,
    identity: { url: IDENTITY_URL, read: (html) => /data-user="([^"]+)"/.exec(html)?.[1] ?? null },
    notices: {
      url: NOTICES,
      parse: tokenParser('notices', { 'notices-1': 'ok', 'notices-empty': 'empty' }),
    },
    projects: {
      url: HALL,
      parse: tokenParser('projects', { 'hall-1': 'ok', 'hall-2': 'ok', 'hall-empty': 'empty' }),
    },
    ...overrides,
  };
}

type Reply = { url: string; html: string } | Error;

function fakeContext(replies: readonly Reply[], settledUrl?: string) {
  const fetchHtml = vi.fn(async (url: string) => {
    const reply = replies[fetchHtml.mock.calls.length - 1];
    if (reply === undefined) throw new Error(`测试多导航了一次：${url}`);
    if (reply instanceof Error) throw reply;
    return reply;
  });
  const awaitSettled = vi.fn(async () => ({ url: settledUrl ?? ENTRY, html: IDENTIFIED }));
  return { fetchHtml, awaitSettled } as unknown as SafeContext;
}

const appError = (code: string) =>
  new AppError(code, code, { retryable: code === 'SOURCE_UNAVAILABLE' });

function deps(overrides: Partial<RlCheckDeps> = {}): RlCheckDeps {
  return {
    adapter: adapter(),
    account: 'main',
    runId: 'run-1',
    now: NOW,
    boundIdentity: identityDigestOf(EXPERT),
    sleep: vi.fn(NO_SLEEP),
    retryDelayMs: 60_000,
    ...overrides,
  };
}

const identityDigestOf = identityDigest;

const statuses = (channels: readonly RlBatch[]): string[] =>
  channels.map((channel) => `${channel.channel}:${channel.status}`);

describe('runRlCheck（单账号一轮检查）', () => {
  it('入口就跳到登录页：两个栏目都是 login_required，不再读身份与列表', async () => {
    const ctx = fakeContext([appError('SESSION_EXPIRED')]);

    const result = await runRlCheck(ctx, deps());

    expect(result.identity).toBe('unknown');
    expect(statuses(result.channels)).toEqual([
      'notices:login_required',
      'projects:login_required',
    ]);
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(1);
  });

  it('入口加载后才由前端路由守卫跳到登录页（如 TalentsAI）：等跳转结束后判为未登录', async () => {
    const ctx = fakeContext([{ url: ENTRY, html: IDENTIFIED }], 'https://rl.test/login?redirect=/expert/dashboard');

    const result = await runRlCheck(ctx, deps());

    expect(statuses(result.channels)).toEqual(['notices:login_required', 'projects:login_required']);
    expect(result.channels[0]?.detail).toContain('rl:login');
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(1);
  });

  it('地址不变但页面仍是登录表单（如焱云）：按页面内容判为未登录', async () => {
    const ctx = fakeContext([{ url: ENTRY, html: IDENTIFIED }]);

    const result = await runRlCheck(ctx, deps({ adapter: adapter({ loginHtmlPattern: /data-user=/ }) }));

    expect(statuses(result.channels)).toEqual(['notices:login_required', 'projects:login_required']);
  });

  it('公开读取的站点（项目列表不依赖登录）：不核对账号身份，直接读列表', async () => {
    const ctx = fakeContext([
      { url: ENTRY, html: IDENTIFIED },
      { url: NOTICES, html: 'notices-empty' },
      { url: HALL, html: 'hall-1' },
    ]);

    const result = await runRlCheck(ctx, deps({ adapter: adapter({ publicReads: true }), boundIdentity: null }));

    expect(result.identity).toBe('anonymous');
    expect(statuses(result.channels)).toEqual(['notices:ok', 'projects:ok']);
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(3);
  });

  it('身份页就是入口页（如 TalentsAI、晓天睿士）：复用已加载的入口页面，不重复导航', async () => {
    const ctx = fakeContext([
      { url: ENTRY, html: IDENTIFIED },
      { url: NOTICES, html: 'notices-empty' },
      { url: HALL, html: 'hall-1' },
    ]);

    const result = await runRlCheck(
      ctx,
      deps({ adapter: adapter({ identity: { url: ENTRY, read: () => EXPERT } }) }),
    );

    expect(result.identity).toBe('match');
    expect(statuses(result.channels)).toEqual(['notices:ok', 'projects:ok']);
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(3);
    expect(vi.mocked(ctx.fetchHtml).mock.calls.map(([url]) => url)).toEqual([ENTRY, NOTICES, HALL]);
  });

  it('入口出现挑战页：立即停该账号，两个栏目都是 blocked', async () => {
    const ctx = fakeContext([appError('CHALLENGE_DETECTED')]);

    const result = await runRlCheck(ctx, deps());

    expect(statuses(result.channels)).toEqual(['notices:blocked', 'projects:blocked']);
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(1);
  });

  it('账号识别点尚未现场核对：identity_unknown，不读列表', async () => {
    const ctx = fakeContext([{ url: ENTRY, html: IDENTIFIED }]);

    const result = await runRlCheck(ctx, deps({ adapter: adapter({ identity: null }) }));

    expect(result.identity).toBe('unknown');
    expect(statuses(result.channels)).toEqual([
      'notices:identity_unknown',
      'projects:identity_unknown',
    ]);
    expect(result.channels[0]?.detail).toContain('待');
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(1);
  });

  it('身份尚未绑定：identity_unknown，提示去绑定，不读列表', async () => {
    const ctx = fakeContext([{ url: ENTRY, html: IDENTIFIED }]);

    const result = await runRlCheck(ctx, deps({ boundIdentity: null }));

    expect(result.identity).toBe('unbound');
    expect(result.channels.every((channel) => channel.status === 'identity_unknown')).toBe(true);
    expect(result.channels[0]?.detail).toContain('绑定');
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(1);
  });

  it('页面身份与绑定的不一致（切了账号）：identity_unknown，不采集、提示重新绑定', async () => {
    const ctx = fakeContext([
      { url: ENTRY, html: IDENTIFIED },
      { url: IDENTITY_URL, html: '<span data-user="someone-else">别人</span>' },
    ]);

    const result = await runRlCheck(ctx, deps());

    expect(result.identity).toBe('mismatch');
    expect(statuses(result.channels)).toEqual([
      'notices:identity_unknown',
      'projects:identity_unknown',
    ]);
    expect(result.channels[0]?.detail).toContain('重新绑定');
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(2);
  });

  it('页面读不到身份标识：identity_unknown，不采集', async () => {
    const ctx = fakeContext([
      { url: ENTRY, html: IDENTIFIED },
      { url: IDENTITY_URL, html: '<div>没有身份信息的页面</div>' },
    ]);

    const result = await runRlCheck(ctx, deps());

    expect(result.identity).toBe('unknown');
    expect(result.channels.every((channel) => channel.status === 'identity_unknown')).toBe(true);
  });

  it('身份一致：通知与项目分别读取、各自成批，批次通过契约校验', async () => {
    const ctx = fakeContext([
      { url: ENTRY, html: IDENTIFIED },
      { url: IDENTITY_URL, html: IDENTIFIED },
      { url: NOTICES, html: 'notices-1' },
      { url: HALL, html: 'hall-1' },
    ]);

    const result = await runRlCheck(ctx, deps());

    expect(result.identity).toBe('match');
    expect(result.channels).toHaveLength(2);
    for (const channel of result.channels) {
      expect(channel).toMatchObject({
        runId: 'run-1',
        site: 'talents_ai',
        account: 'main',
        scope: 'all-v1',
        checkedAt: AT,
        status: 'ok',
        coverage: 'complete',
        pages: 1,
      });
      expect(channel.items).toHaveLength(1);
    }
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(4);
  });

  it('项目第 2 页网络失败、通知正常：通知照常成批，项目记 network_error 且不带条目', async () => {
    const hallParser: RlListParser = (html) =>
      html === 'hall-1'
        ? {
            kind: 'items',
            items: [
              { id: 'A', title: 'A', url: null, state: 'open', rawState: null, deadline: null },
            ],
            nextPage: `${HALL}?page=2`,
          }
        : { kind: 'unknown', detail: 'x' };
    const failing = [
      { url: ENTRY, html: IDENTIFIED },
      { url: IDENTITY_URL, html: IDENTIFIED },
      { url: NOTICES, html: 'notices-1' },
      { url: HALL, html: 'hall-1' },
      appError('SOURCE_UNAVAILABLE'),
      { url: HALL, html: 'hall-1' },
      appError('SOURCE_UNAVAILABLE'),
    ];
    const sleep = vi.fn(NO_SLEEP);
    const ctx = fakeContext(failing);

    const result = await runRlCheck(
      ctx,
      deps({ adapter: adapter({ projects: { url: HALL, parse: hallParser } }), sleep }),
    );

    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(60_000);
    expect(statuses(result.channels)).toEqual(['notices:ok', 'projects:network_error']);
    expect(result.channels[0]?.items).toHaveLength(1);
    expect(result.channels[1]?.items).toEqual([]);
  });

  it('临时网络错误重试一次后成功：记为 ok', async () => {
    const ctx = fakeContext([
      { url: ENTRY, html: IDENTIFIED },
      { url: IDENTITY_URL, html: IDENTIFIED },
      appError('SOURCE_UNAVAILABLE'),
      { url: NOTICES, html: 'notices-1' },
      { url: HALL, html: 'hall-empty' },
    ]);

    const result = await runRlCheck(ctx, deps());

    expect(statuses(result.channels)).toEqual(['notices:ok', 'projects:ok']);
    expect(result.channels[1]?.items).toEqual([]);
  });

  it('非网络类失败不重试', async () => {
    const ctx = fakeContext([
      { url: ENTRY, html: IDENTIFIED },
      { url: IDENTITY_URL, html: IDENTIFIED },
      appError('ACCESS_RESTRICTED'),
      { url: HALL, html: 'hall-empty' },
    ]);
    const sleep = vi.fn(NO_SLEEP);

    const result = await runRlCheck(ctx, deps({ sleep }));

    expect(sleep).not.toHaveBeenCalled();
    expect(result.channels[0]?.status).toBe('blocked');
  });

  it('条目字段不符合契约：记 layout_changed，不带条目', async () => {
    const broken: RlListParser = () => ({
      kind: 'items',
      items: [
        { id: 'x', title: '标题', url: null, state: 'open', rawState: null, deadline: '明天' },
      ],
      nextPage: null,
    });
    const ctx = fakeContext([
      { url: ENTRY, html: IDENTIFIED },
      { url: IDENTITY_URL, html: IDENTIFIED },
      { url: NOTICES, html: 'n' },
      { url: HALL, html: 'p' },
    ]);

    const result = await runRlCheck(
      ctx,
      deps({
        adapter: adapter({
          notices: { url: NOTICES, parse: broken },
          projects: { url: HALL, parse: broken },
        }),
      }),
    );

    expect(statuses(result.channels)).toEqual([
      'notices:layout_changed',
      'projects:layout_changed',
    ]);
    expect(result.channels.every((channel) => channel.items.length === 0)).toBe(true);
  });

  it('栏目入口与选择器待验：记 layout_changed 并说明原因；另一栏目照常读取', async () => {
    const ctx = fakeContext([
      { url: ENTRY, html: IDENTIFIED },
      { url: IDENTITY_URL, html: IDENTIFIED },
      { url: NOTICES, html: 'notices-empty' },
    ]);

    const result = await runRlCheck(ctx, deps({ adapter: adapter({ projects: null }) }));

    expect(result.channels[1]).toMatchObject({
      channel: 'projects',
      status: 'layout_changed',
      coverage: 'none',
      pages: 0,
    });
    expect(result.channels[1]?.detail).toContain('待');
    expect(ctx.fetchHtml).toHaveBeenCalledTimes(3);
  });
});
