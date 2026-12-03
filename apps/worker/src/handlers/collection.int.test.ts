import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { CollectionPayload } from '@os/core';
import { createLogger, parseBudget } from '@os/core';
import {
  createBrowserManager,
  registerAdapter,
  startTestSite,
  type BrowserManager,
  type SourceAdapter,
  type TestSite,
} from '@os/collectors';
import { createDomainHarness, type DomainHarness } from '@os/core/testing';
import { SourceConfigSchema } from '@os/shared';

import { createCollectionHandler, type CollectionHandlerDeps } from './collection';

function payload(overrides: Partial<CollectionPayload> = {}): CollectionPayload {
  return { sourceCode: 'test_site', trigger: 'manual', ...overrides };
}

describe('collection handler（集成）', () => {
  let harness: DomainHarness;
  let site: TestSite;
  let profileDir: string;
  let manager: BrowserManager;
  let deps: CollectionHandlerDeps;
  let handle: (p: CollectionPayload) => Promise<void>;

  beforeAll(async () => {
    harness = await createDomainHarness();
    site = await startTestSite();
    registerAdapter(site.adapter);
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-collection-'));
    manager = createBrowserManager({
      profileDir,
      random: () => 0,
      sleep: async () => undefined,
    });
    deps = {
      db: harness.db,
      boss: harness.boss,
      log: createTestLogger(),
      browserManager: manager,
    };
    handle = createCollectionHandler(deps);
  });

  beforeEach(async () => {
    await harness.reset();
    await seedTestSource();
    resetSiteState();
  });

  afterAll(async () => {
    await site.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
    await harness.close();
  });

  function createTestLogger() {
    return createLogger('worker-test', { level: 'silent' });
  }

  async function seedTestSource(configOverrides: Record<string, unknown> = {}): Promise<void> {
    await harness.db.source.create({
      data: {
        code: 'test_site',
        name: '测试来源',
        enabled: true,
        config: SourceConfigSchema.parse({
          listUrls: [`${site.url}/list`],
          minIntervalMs: 3000,
          maxPagesPerRun: 30,
          ...configOverrides,
        }),
      },
    });
  }

  function resetSiteState(): void {
    site.state.sessionOk = true;
    site.state.forbiddenIds = [];
    site.state.serverErrorIds = [];
    site.state.challengeOnSession = false;
    site.state.listRedirectTo = null;
  }

  async function latestTask() {
    return harness.db.collectionTask.findFirstOrThrow({ orderBy: { startedAt: 'desc' } });
  }

  it('正常采集：列表 + 详情入库，任务 succeeded', { timeout: 60_000 }, async () => {
    await handle(payload());

    const task = await latestTask();
    expect(task.status).toBe('succeeded');
    expect(task.itemsFound).toBe(2);
    expect(task.itemsCreated).toBe(2);
    expect(task.detailFailed).toBe(0);
    const opportunities = await harness.db.opportunity.findMany();
    expect(opportunities).toHaveLength(2);
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'test_site' } });
    expect(source.sessionStatus).toBe('logged_in');
    expect(source.lastCollectedAt).not.toBeNull();
    expect(source.consecutiveFailures).toBe(0);
  });

  it(
    '详情 500（可重试）：detailFailed 计数，任务 partial，不暂停',
    { timeout: 60_000 },
    async () => {
      site.state.serverErrorIds = ['9001'];

      await handle(payload());

      const task = await latestTask();
      expect(task.status).toBe('partial');
      expect(task.detailFailed).toBe(1);
      expect(task.itemsCreated).toBe(1);
      const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'test_site' } });
      expect(source.pausedReason).toBeNull();
    },
  );

  it(
    '详情 403（不可重试）：中止运行，任务 failed，来源暂停并写事件',
    { timeout: 60_000 },
    async () => {
      site.state.forbiddenIds = ['9001'];

      await expect(handle(payload())).rejects.toSatisfy(
        (error: { retryable?: boolean }) => error.retryable === false,
      );

      const task = await latestTask();
      expect(task.status).toBe('failed');
      expect(task.errorCode).toBe('ACCESS_RESTRICTED');
      const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'test_site' } });
      expect(source.pausedReason).toBe('访问受限（HTTP 403）');
      const event = await harness.db.outboxEvent.findFirstOrThrow({
        where: { eventType: 'collector.failed' },
      });
      expect(event.payload).toMatchObject({ data: { errorCode: 'ACCESS_RESTRICTED' } });
    },
  );

  it('会话检查未登录：SESSION_EXPIRED，暂停 logged_out 并写事件', { timeout: 60_000 }, async () => {
    site.state.sessionOk = false;

    await expect(handle(payload())).rejects.toSatisfy(
      (error: { code?: string }) => error.code === 'SESSION_EXPIRED',
    );

    const task = await latestTask();
    expect(task.status).toBe('failed');
    expect(task.errorCode).toBe('SESSION_EXPIRED');
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'test_site' } });
    expect(source.pausedReason).toBe('登录已失效');
    expect(source.sessionStatus).toBe('logged_out');
    const event = await harness.db.outboxEvent.findFirstOrThrow({
      where: { eventType: 'collector.failed' },
    });
    expect(event.payload).toMatchObject({ data: { errorCode: 'SESSION_EXPIRED' } });
  });

  it('列表页 302 到登录页：SESSION_EXPIRED 暂停', { timeout: 60_000 }, async () => {
    site.state.listRedirectTo = '/login';

    await expect(handle(payload())).rejects.toSatisfy(
      (error: { code?: string }) => error.code === 'SESSION_EXPIRED',
    );

    const task = await latestTask();
    expect(task.status).toBe('failed');
    expect(task.errorCode).toBe('SESSION_EXPIRED');
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'test_site' } });
    expect(source.pausedReason).toBe('登录已失效');
  });

  it(
    '会话页出现验证码：CHALLENGE_DETECTED，暂停 challenge 并写事件',
    { timeout: 60_000 },
    async () => {
      site.state.challengeOnSession = true;

      await expect(handle(payload())).rejects.toSatisfy(
        (error: { code?: string }) => error.code === 'CHALLENGE_DETECTED',
      );

      const task = await latestTask();
      expect(task.status).toBe('failed');
      expect(task.errorCode).toBe('CHALLENGE_DETECTED');
      const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'test_site' } });
      expect(source.pausedReason).toBe('出现验证页面');
      expect(source.sessionStatus).toBe('challenge');
    },
  );

  it('空列表：PAGE_STRUCTURE_CHANGED 暂停', { timeout: 60_000 }, async () => {
    await harness.db.source.update({
      where: { code: 'test_site' },
      data: { config: SourceConfigSchema.parse({ listUrls: [`${site.url}/empty-list`] }) },
    });

    await expect(handle(payload())).rejects.toSatisfy(
      (error: { code?: string }) => error.code === 'PAGE_STRUCTURE_CHANGED',
    );

    const task = await latestTask();
    expect(task.status).toBe('failed');
    expect(task.errorCode).toBe('PAGE_STRUCTURE_CHANGED');
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'test_site' } });
    expect(source.pausedReason).toBe('页面结构变化，需更新解析器');
  });

  it('列表跳外部域名：UNEXPECTED_REDIRECT 暂停', { timeout: 60_000 }, async () => {
    await harness.db.source.update({
      where: { code: 'test_site' },
      data: { config: SourceConfigSchema.parse({ listUrls: [`${site.url}/away`] }) },
    });

    await expect(handle(payload())).rejects.toSatisfy(
      (error: { code?: string }) => error.code === 'UNEXPECTED_REDIRECT',
    );

    const task = await latestTask();
    expect(task.status).toBe('failed');
    expect(task.errorCode).toBe('UNEXPECTED_REDIRECT');
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'test_site' } });
    expect(source.pausedReason).toBe('跳转到非预期域名');
  });

  it('可重试失败连续 3 次后暂停（连续失败 3 次）', { timeout: 90_000 }, async () => {
    await harness.db.source.update({
      where: { code: 'test_site' },
      data: { config: SourceConfigSchema.parse({ listUrls: [`${site.url}/server-error`] }) },
    });

    for (let i = 0; i < 3; i += 1) {
      await expect(handle(payload())).rejects.toSatisfy(
        (error: { retryable?: boolean }) => error.retryable === true,
      );
    }

    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'test_site' } });
    expect(source.pausedReason).toBe('连续失败 3 次');
    const event = await harness.db.outboxEvent.findFirstOrThrow({
      where: { eventType: 'collector.failed' },
    });
    expect(event.payload).toMatchObject({ data: { errorCode: 'SOURCE_UNAVAILABLE' } });
  });

  it('手动 URL 采集：解析详情并入库', { timeout: 60_000 }, async () => {
    await handle(payload({ trigger: 'url', url: `${site.url}/items/9001` }));

    const task = await latestTask();
    expect(task.status).toBe('succeeded');
    expect(task.itemsFound).toBe(1);
    expect(task.itemsCreated).toBe(1);
    const opportunities = await harness.db.opportunity.findMany();
    expect(opportunities).toHaveLength(1);
    expect(opportunities[0]?.sourceExternalId).toBe('9001');
  });

  it('已存在且 24 小时内见过：跳过详情抓取，只更新 lastSeenAt', { timeout: 60_000 }, async () => {
    await handle(payload());
    const created = await harness.db.opportunity.findMany();
    expect(created).toHaveLength(2);

    await handle(payload());
    const task = await latestTask();
    expect(task.status).toBe('succeeded');
    expect(task.itemsSkipped).toBe(2);
    expect(task.itemsCreated).toBe(0);
    expect(task.pagesVisited).toBe(2); // 会话页 + 列表页，无详情导航
  });

  it('trigger=schedule 且来源未启用或已暂停时直接结束，不建任务', async () => {
    await harness.db.source.update({ where: { code: 'test_site' }, data: { enabled: false } });
    await handle(payload({ trigger: 'schedule' }));

    const tasks = await harness.db.collectionTask.findMany();
    expect(tasks).toHaveLength(0);

    await harness.db.source.update({
      where: { code: 'test_site' },
      data: { enabled: true, pausedReason: '出现验证页面' },
    });
    await handle(payload({ trigger: 'schedule' }));
    expect(await harness.db.collectionTask.findMany()).toHaveLength(0);
  });

  it(
    'headedCollection=true 时以有头模式打开浏览器，默认仍为无头',
    { timeout: 60_000 },
    async () => {
      // 设计扩展（T-17 验证结论）：猪八戒风控对 headless 指纹必拦，允许按来源配置有头采集。
      // 两次运行各用独立 profile 目录：同一目录背靠背启动时上一个 Chromium
      // 尚未完全退出会抛 SOURCE_IN_USE（CI 慢机器上必现）。
      const setConfig = (config: Record<string, unknown>): Promise<unknown> =>
        harness.db.source.update({
          where: { code: 'test_site' },
          data: { config: SourceConfigSchema.parse(config) },
        });

      const runWithProfile = async (): Promise<boolean> => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-headed-'));
        const scoped = createBrowserManager({
          profileDir: dir,
          random: () => 0,
          sleep: async () => undefined,
        });
        const calls: Array<Record<string, unknown>> = [];
        const spyManager: BrowserManager = {
          ...scoped,
          withContext: (code, options, fn) => {
            // 只验证配置到 withContext 参数的传递；捕获后强制无头启动
            // （CI 无显示环境，真有头启动会失败且报错文案恰好被
            // isProfileInUseError 误判为锁冲突——真实有头采集已在生产验证）
            calls.push({ headed: options.headed });
            return scoped.withContext(code, { ...options, headed: false }, fn);
          },
        };
        try {
          const spyHandle = createCollectionHandler({ ...deps, browserManager: spyManager });
          await spyHandle(payload());
          return calls[calls.length - 1]?.['headed'] === true;
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      };

      await setConfig({
        listUrls: [`${site.url}/list`],
        minIntervalMs: 3000,
        maxPagesPerRun: 30,
        headedCollection: true,
      });
      expect(await runWithProfile()).toBe(true);

      await setConfig({ listUrls: [`${site.url}/list`], minIntervalMs: 3000, maxPagesPerRun: 30 });
      expect(await runWithProfile()).toBe(false);
    },
  );

  it(
    '来源 config 的 cdpEndpoint 传递给 withContext（CDP 搭车模式）',
    { timeout: 60_000 },
    async () => {
      const calls: Array<{ cdpEndpoint?: string }> = [];
      const spyManager: BrowserManager = {
        ...manager,
        withContext: (code, options, fn) => {
          calls.push({ cdpEndpoint: options.cdpEndpoint });
          // 只验证端点透传：剥掉 cdpEndpoint 后走普通有头路径访问本地模拟站点，
          // 避免 CI 环境没有真实调试浏览器导致失败
          const { cdpEndpoint: _ignored, ...rest } = options;
          void _ignored;
          return manager.withContext(code, rest, fn);
        },
      };
      await harness.db.source.update({
        where: { code: 'test_site' },
        data: {
          config: SourceConfigSchema.parse({
            listUrls: [`${site.url}/list`],
            minIntervalMs: 3000,
            cdpEndpoint: 'http://127.0.0.1:9222',
          }),
        },
      });
      const spyHandle = createCollectionHandler({ ...deps, browserManager: spyManager });
      await spyHandle(payload());
      expect(calls[calls.length - 1]?.cdpEndpoint).toBe('http://127.0.0.1:9222');
    },
  );

  it(
    '实现 collectDetail 的 Adapter 走交互式详情采集，不做详情导航',
    { timeout: 60_000 },
    async () => {
      registerAdapter(createInteractiveAdapter());
      await harness.db.source.create({
        data: {
          code: 'interactive_site',
          name: '交互采集样例来源',
          enabled: true,
          config: SourceConfigSchema.parse({
            listUrls: [`${site.url}/interact-list`],
            minIntervalMs: 3000,
            maxItemsPerRun: 50,
          }),
        },
      });

      await handle(payload({ sourceCode: 'interactive_site' }));

      const task = await latestTask();
      expect(task.status).toBe('succeeded');
      expect(task.itemsCreated).toBe(2);
      expect(task.detailFailed).toBe(0);
      // 会话页 + 列表页 + 两条交互式详情（clickInPage 计入访问数），无 fetchHtml 详情导航
      expect(task.pagesVisited).toBe(4);
      const interactiveSource = await harness.db.source.findUniqueOrThrow({
        where: { code: 'interactive_site' },
      });
      const opportunities = await harness.db.opportunity.findMany({
        where: { sourceId: interactiveSource.id },
      });
      const titles = opportunities.map((row) => row.title).sort();
      expect(titles).toEqual(['模拟岗位8001', '模拟岗位8002']);
    },
  );

  function createInteractiveAdapter(): SourceAdapter {
    const parseExternalId = (url: string): string | null =>
      /\/jobs\/(\d+)\.html/.exec(url)?.[1] ?? null;
    return {
      sourceCode: 'interactive_site',
      allowedHosts: ['127.0.0.1'],
      loginUrl: `${site.url}/login`,
      loginUrlPattern: /\/login(?:\/?#]|$)/,
      challengeSelectors: [],
      sessionCheckUrl: `${site.url}/session`,
      isLoggedIn: () => true,
      parseList: (html: string, pageUrl: string) => {
        const items = [
          ...html.matchAll(/<a data-test="job-link-(\d+)" href="(\/jobs\/\d+\.html)"/g),
        ]
          .map((match) => ({
            externalId: match[1] ?? '',
            url: new URL(match[2] ?? '', pageUrl).toString(),
            title: `Interactive ${match[1] ?? ''}`,
          }))
          .filter((item) => item.externalId !== '');
        if (items.length === 0) {
          throw new Error('交互采集样例列表为空');
        }
        return items;
      },
      parseDetail: (raw: string, pageUrl: string) => {
        const info = JSON.parse(raw) as {
          jobName: string;
          salaryDesc: string;
          postDescription: string;
        };
        return {
          externalId: parseExternalId(pageUrl) ?? '',
          url: pageUrl,
          title: info.jobName,
          descriptionText: info.postDescription,
          contentText: info.postDescription,
          budgetText: info.salaryDesc,
          sourceClosed: false,
        };
      },
      collectDetail: async (ctx, item) => {
        await ctx.clickInPage(`[data-test="job-link-${item.externalId}"]`);
        // 面板可能残留上一条的数据，必须按条目匹配页面状态（encryptId 模式）；
        // check 在页面上下文执行，目标值通过 arg 序列化传入
        const info = await ctx.waitForPageState((target) => {
          const state = (window as unknown as { __jobInfo?: { jobName?: string } | undefined })
            .__jobInfo;
          return state?.jobName === target ? state : null;
        }, `模拟岗位${item.externalId}`);
        return JSON.stringify(info);
      },
      normalize: (list, detail) => {
        const budget = parseBudget(detail.budgetText ?? '');
        return {
          externalId: detail.externalId,
          sourceUrl: detail.url,
          title: detail.title,
          description: detail.descriptionText,
          detailText: detail.contentText,
          budgetMinCents: budget.minCents,
          budgetMaxCents: budget.maxCents,
          budgetText: budget.text,
          durationDays: null,
          publishedAt: null,
          deadlineAt: null,
          tags: [],
          sourceClosed: detail.sourceClosed,
        };
      },
      parseExternalId,
    };
  }

  it('翻页早停：深页为空列表时同样计入连续无新增页', { timeout: 60_000 }, async () => {
    // 修复：空页不应重置早停计数（此前空页把计数清零导致烧光页数预算）
    const emptyTailAdapter = createPagedAdapter();
    const inner = emptyTailAdapter.parseList;
    emptyTailAdapter.parseList = (html, pageUrl) => {
      const page = Number(new URL(pageUrl).searchParams.get('page') ?? '1');
      return page >= 2 ? [] : inner(html, pageUrl);
    };
    registerAdapter(emptyTailAdapter);
    await harness.db.source.create({
      data: {
        code: 'paged_site',
        name: '翻页样例来源',
        enabled: true,
        config: SourceConfigSchema.parse({
          listUrls: [`${site.url}/paged?page=1`],
          minIntervalMs: 3000,
          maxItemsPerRun: 50,
          maxPagesPerRun: 30,
        }),
      },
    });
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'paged_site' } });
    for (const suffix of ['a', 'b']) {
      const id = `p1-${suffix}`;
      await harness.db.opportunity.create({
        data: {
          sourceId: source.id,
          sourceExternalId: id,
          sourceUrl: `${site.url}/items/${id}`,
          title: `旧条目 ${id}`,
          description: '旧描述',
          fingerprint: `fp-${id}`,
          contentHash: `hash-${id}`,
          lastSeenAt: new Date(),
        },
      });
    }

    await handle(payload({ sourceCode: 'paged_site' }));

    const task = await latestTask();
    expect(task.status).toBe('succeeded');
    // 会话页 + p1(已知) + p2/p3(空) = 4 次导航后早停；p4 未访问
    expect(task.pagesVisited).toBe(4);
    expect(task.itemsCreated).toBe(0);
  });

  it('列表翻页耗尽页数预算后，详情抓取仍有独立配额', { timeout: 60_000 }, async () => {
    // 修复前：限速器把列表页与详情页合并计数，长翻页链烧光预算后
    // 第一条详情就被 PAGE_LIMIT_REACHED 掐断（created=0 的饥饿死循环）
    registerAdapter(createPagedAdapter());
    await harness.db.source.create({
      data: {
        code: 'paged_site',
        name: '翻页样例来源',
        enabled: true,
        config: SourceConfigSchema.parse({
          listUrls: [`${site.url}/paged?page=1`],
          minIntervalMs: 3000,
          maxItemsPerRun: 50,
          maxPagesPerRun: 2, // 只够翻 2 页列表
        }),
      },
    });

    await handle(payload({ sourceCode: 'paged_site' }));

    const task = await latestTask();
    expect(task.status).toBe('succeeded');
    // p1/p2 两页列表（预算内），4 条新条目的详情页不受列表预算影响
    expect(task.itemsCreated).toBe(4);
  });

  function createPagedAdapter(): SourceAdapter {
    // 页面 p1..p4，每页两条：p{N}-a / p{N}-b；p4 无下一页
    const pageItems = (page: number) =>
      ['a', 'b'].map((suffix) => {
        const id = `p${page}-${suffix}`;
        return {
          externalId: id,
          url: `${site.url}/items/${id}`,
          title: `新条目 ${id}`,
          budgetText: '1000元',
        };
      });
    return {
      sourceCode: 'paged_site',
      allowedHosts: ['127.0.0.1'],
      loginUrl: `${site.url}/login`,
      loginUrlPattern: /\/login(?:\/?#]|$)/,
      challengeSelectors: [],
      sessionCheckUrl: `${site.url}/session`,
      isLoggedIn: () => true,
      parseList: (html: string, pageUrl: string) => {
        const page = Number(new URL(pageUrl).searchParams.get('page') ?? '1');
        return pageItems(page);
      },
      parseDetail: (html: string, pageUrl: string) => {
        const id = new URL(pageUrl).searchParams.get('lastid') ?? 'x';
        return {
          externalId: id,
          url: pageUrl,
          title: `详情 ${id}`,
          descriptionText: '详情描述',
          contentText: '详情正文',
          budgetText: '1000元',
          sourceClosed: false,
        };
      },
      normalize: (list) => ({
        externalId: list?.externalId ?? 'x',
        sourceUrl: list?.url ?? `${site.url}/`,
        title: list?.title ?? '未知',
        description: list?.title ?? '未知',
        detailText: '详情正文',
        budgetMinCents: 100000,
        budgetMaxCents: 100000,
        budgetText: '1000元',
        durationDays: null,
        publishedAt: null,
        deadlineAt: null,
        tags: [],
        sourceClosed: false,
      }),
      parseExternalId: () => null,
      parseNextPageUrl: (html: string, pageUrl: string) => {
        const url = new URL(pageUrl);
        const page = Number(url.searchParams.get('page') ?? '1');
        if (page >= 4) return null;
        url.searchParams.set('page', String(page + 1));
        return url.toString();
      },
    };
  }

  it('翻页跟随：采集全部页，已知条目跳详情、新条目入库', { timeout: 60_000 }, async () => {
    // 设计扩展（增量采集）：parseNextPageUrl 存在时逐页跟随
    registerAdapter(createPagedAdapter());
    await harness.db.source.create({
      data: {
        code: 'paged_site',
        name: '翻页样例来源',
        enabled: true,
        config: SourceConfigSchema.parse({
          listUrls: [`${site.url}/paged?page=1`],
          minIntervalMs: 3000,
          maxItemsPerRun: 50,
          maxPagesPerRun: 30,
        }),
      },
    });
    // 预置 p1 两条为已入库（走 lastSeen 跳过），p2/p3/p4 共 6 条新入库
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'paged_site' } });
    for (const id of ['p1-a', 'p1-b']) {
      await harness.db.opportunity.create({
        data: {
          sourceId: source.id,
          sourceExternalId: id,
          sourceUrl: `${site.url}/items/${id}`,
          title: `旧条目 ${id}`,
          description: '旧描述',
          fingerprint: `fp-${id}`,
          contentHash: `hash-${id}`,
          lastSeenAt: new Date(),
        },
      });
    }

    await handle(payload({ sourceCode: 'paged_site' }));

    const task = await latestTask();
    expect(task.status).toBe('succeeded');
    expect(task.itemsCreated).toBe(6);
    expect(task.itemsSkipped).toBe(2);
    const created = await harness.db.opportunity.findMany({
      where: { sourceId: source.id, title: { startsWith: '新条目' } },
    });
    expect(created).toHaveLength(6);
  });

  it('翻页早停：连续 3 页全是已入库条目时不再向后翻', { timeout: 60_000 }, async () => {
    registerAdapter(createPagedAdapter());
    await harness.db.source.create({
      data: {
        code: 'paged_site',
        name: '翻页样例来源',
        enabled: true,
        config: SourceConfigSchema.parse({
          listUrls: [`${site.url}/paged?page=1`],
          minIntervalMs: 3000,
          maxItemsPerRun: 50,
          maxPagesPerRun: 30,
        }),
      },
    });
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'paged_site' } });
    for (const page of [1, 2, 3]) {
      for (const suffix of ['a', 'b']) {
        const id = `p${page}-${suffix}`;
        await harness.db.opportunity.create({
          data: {
            sourceId: source.id,
            sourceExternalId: id,
            sourceUrl: `${site.url}/items/${id}`,
            title: `旧条目 ${id}`,
            description: '旧描述',
            fingerprint: `fp-${id}`,
            contentHash: `hash-${id}`,
            lastSeenAt: new Date(),
          },
        });
      }
    }

    await handle(payload({ sourceCode: 'paged_site' }));

    const task = await latestTask();
    expect(task.status).toBe('succeeded');
    // 会话页 + p1/p2/p3（全已知）= 4 次导航；p4 未访问（早停）
    expect(task.pagesVisited).toBe(4);
    expect(task.itemsCreated).toBe(0);
  });
});

// 交互式详情 + 轮换列表（2026-12-03）：boss_zhipin 的列表是"每次加载内容
// 都轮换"的推荐流/搜索结果，详情靠点击当前 DOM 里的卡片。列表阶段与详情
// 阶段分离时，详情阶段重新导航会让已发现条目从 DOM 消失（点击全部超时）。
// 正确行为：每个入口的详情必须在其列表 DOM 存活期内立即采集。
describe('collection handler：交互式详情 + 轮换列表（集成）', () => {
  let harness: DomainHarness;
  let site: TestSite;
  let profileDir: string;
  let manager: BrowserManager;
  let deps: CollectionHandlerDeps;
  let handle: (p: CollectionPayload) => Promise<void>;

  beforeAll(async () => {
    harness = await createDomainHarness();
    site = await startTestSite();
    registerAdapter(site.adapter);
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-rotating-'));
    manager = createBrowserManager({
      profileDir,
      random: () => 0,
      sleep: async () => undefined,
    });
    deps = {
      db: harness.db,
      boss: harness.boss,
      log: createLogger('worker-test-rotating', { level: 'silent' }),
      browserManager: manager,
    };
    handle = createCollectionHandler(deps);
  });

  beforeEach(async () => {
    await harness.reset();
  });

  afterAll(async () => {
    await site.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
    await harness.close();
  });

  async function latestTask() {
    return harness.db.collectionTask.findFirstOrThrow({ orderBy: { startedAt: 'desc' } });
  }

  function makeRotatingAdapter(baseUrl: string): SourceAdapter {
    const hostname = new URL(baseUrl).hostname;
    return {
      sourceCode: 'rotating_site',
      allowedHosts: [hostname],
      loginUrl: `${baseUrl}/session`,
      loginUrlPattern: /\/session/,
      challengeSelectors: [],
      // 会话检查用列表页本身（避免 /session 的 URL 命中 loginUrlPattern）
      sessionCheckUrl: `${baseUrl}/rotating-list`,
      isLoggedIn: (html) => html.includes('data-session="ok"'),
      parseList: (html) =>
        [...html.matchAll(/data-test="job-link-(\d+)"[^>]*>轮换岗位(\d+)</g)].map((m) => ({
          externalId: m[1] ?? '',
          url: `${baseUrl}/jobs/${m[1]}.html`,
          title: `轮换岗位${m[2]}`,
        })),
      parseDetail: (raw, pageUrl) => {
        const info = JSON.parse(raw) as { jobName: string; salaryDesc: string };
        const externalId = /jobs\/(\d+)\.html/.exec(pageUrl)?.[1] ?? info.jobName;
        return {
          externalId,
          url: pageUrl,
          title: info.jobName,
          descriptionText: '模拟描述',
          contentText: '模拟描述',
          budgetText: info.salaryDesc,
          sourceClosed: false,
        };
      },
      normalize: (list, detail) => ({
        externalId: detail.externalId,
        sourceUrl: detail.url,
        title: detail.title,
        description: detail.descriptionText,
        detailText: detail.contentText,
        budgetMinCents: null,
        budgetMaxCents: null,
        budgetText: detail.budgetText ?? null,
        durationDays: null,
        publishedAt: null,
        deadlineAt: null,
        tags: [],
        sourceClosed: detail.sourceClosed,
      }),
      parseExternalId: (url) => /jobs\/(\d+)\.html/.exec(url)?.[1] ?? null,
      collectDetail: async (ctx, item) => {
        await ctx.clickInPage(`a[data-test="job-link-${item.externalId}"]`);
        const state = await ctx.waitForPageState((expected: string) => {
          const s = (window as unknown as { __jobInfo?: { jobName?: string } }).__jobInfo;
          return s !== null && s !== undefined && s.jobName === `模拟岗位${expected}` ? s : null;
        }, item.externalId);
        return JSON.stringify(state);
      },
    };
  }

  it(
    '每个入口的详情在其列表 DOM 存活期内采集（轮换列表不能因重新导航丢失条目）',
    { timeout: 180_000 },
    async () => {
      registerAdapter(makeRotatingAdapter(site.url));
      await harness.db.source.create({
        data: {
          code: 'rotating_site',
          name: '轮换来源',
          enabled: true,
          config: SourceConfigSchema.parse({
            // 两个入口指向同一轮换路由（query 不同）：每次 GET 内容都不同
            listUrls: [`${site.url}/rotating-list`, `${site.url}/rotating-list?entry=2`],
            minIntervalMs: 3000,
            maxPagesPerRun: 30,
          }),
        },
      });

      await handle({ sourceCode: 'rotating_site', trigger: 'manual' });

      const task = await latestTask();
      // 两个入口各发现 2 条：4 条都必须成功入库，详情失败应为 0
      expect(task.itemsFound).toBe(4);
      expect(task.detailFailed).toBe(0);
      expect(task.itemsCreated).toBe(4);
      const opportunities = await harness.db.opportunity.findMany({
        where: { source: { code: 'rotating_site' } },
      });
      expect(opportunities).toHaveLength(4);
    },
  );
});

// 门控页面（2026-12-03 线上实测）：boss_zhipin 会在页面上注入安全检查，
// 之后该页面上的点击被静默屏蔽（_jobInfo 永不出现 → 等待超时）。
// 详情点击连续超时时应刷新当前入口页并重试，而不是把整批条目点一遍全失败。
describe('collection handler：门控页面刷新重试（集成）', () => {
  let harness: DomainHarness;
  let site: TestSite;
  let profileDir: string;
  let manager: BrowserManager;
  let deps: CollectionHandlerDeps;
  let handle: (p: CollectionPayload) => Promise<void>;

  beforeAll(async () => {
    harness = await createDomainHarness();
    site = await startTestSite();
    registerAdapter(site.adapter);
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-gated-'));
    manager = createBrowserManager({
      profileDir,
      random: () => 0,
      sleep: async () => undefined,
    });
    deps = {
      db: harness.db,
      boss: harness.boss,
      log: createLogger('worker-test-gated', { level: 'silent' }),
      browserManager: manager,
    };
    handle = createCollectionHandler(deps);
  });

  beforeEach(async () => {
    await harness.reset();
  });

  afterAll(async () => {
    await site.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
    await harness.close();
  });

  async function latestTask() {
    return harness.db.collectionTask.findFirstOrThrow({ orderBy: { startedAt: 'desc' } });
  }

  it('点击超时后刷新入口页重试，整批条目都能入库', { timeout: 240_000 }, async () => {
    const hostname = new URL(site.url).hostname;
    const gatedAdapter: SourceAdapter = {
      sourceCode: 'gated_site',
      allowedHosts: [hostname],
      loginUrl: `${site.url}/session`,
      loginUrlPattern: /\/session/,
      challengeSelectors: [],
      sessionCheckUrl: `${site.url}/gated-list`,
      isLoggedIn: (html) => html.includes('data-session="ok"'),
      parseList: (html) =>
        [...html.matchAll(/data-test="job-link-(\d+)"[^>]*>门控岗位(\d+)</g)].map((m) => ({
          externalId: m[1] ?? '',
          url: `${site.url}/jobs/${m[1]}.html`,
          title: `门控岗位${m[2]}`,
        })),
      parseDetail: (raw, pageUrl) => {
        const info = JSON.parse(raw) as { jobName: string; salaryDesc: string };
        const externalId = /jobs\/(\d+)\.html/.exec(pageUrl)?.[1] ?? info.jobName;
        return {
          externalId,
          url: pageUrl,
          title: info.jobName,
          descriptionText: '模拟描述',
          contentText: '模拟描述',
          budgetText: info.salaryDesc,
          sourceClosed: false,
        };
      },
      normalize: (list, detail) => ({
        externalId: detail.externalId,
        sourceUrl: detail.url,
        title: detail.title,
        description: detail.descriptionText,
        detailText: detail.contentText,
        budgetMinCents: null,
        budgetMaxCents: null,
        budgetText: detail.budgetText ?? null,
        durationDays: null,
        publishedAt: null,
        deadlineAt: null,
        tags: [],
        sourceClosed: detail.sourceClosed,
      }),
      parseExternalId: (url) => /jobs\/(\d+)\.html/.exec(url)?.[1] ?? null,
      collectDetail: async (ctx, item) => {
        await ctx.clickInPage(`a[data-test="job-link-${item.externalId}"]`);
        const state = await ctx.waitForPageState((expected: string) => {
          const s = (window as unknown as { __jobInfo?: { jobName?: string } }).__jobInfo;
          return s !== null && s !== undefined && s.jobName === `模拟岗位${expected}` ? s : null;
        }, item.externalId);
        return JSON.stringify(state);
      },
    };
    registerAdapter(gatedAdapter);
    await harness.db.source.create({
      data: {
        code: 'gated_site',
        name: '门控来源',
        enabled: true,
        config: SourceConfigSchema.parse({
          listUrls: [`${site.url}/gated-list`],
          minIntervalMs: 3000,
          maxPagesPerRun: 30,
        }),
      },
    });

    await handle({ sourceCode: 'gated_site', trigger: 'manual' });

    const task = await latestTask();
    // 4 条全部入库：第 4 条在门控点击失效后，刷新页面重试成功
    expect(task.itemsFound).toBe(4);
    expect(task.itemsCreated).toBe(4);
    expect(task.detailFailed).toBe(0);
  });
});
