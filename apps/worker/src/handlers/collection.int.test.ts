import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { CollectionPayload } from '@os/core';
import { AppError, createLogger } from '@os/core';
import {
  createBrowserManager,
  DETAIL_CLOSED,
  registerAdapter,
  startTestSite,
  type BrowserManager,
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
    '详情为"需求已关闭"占位页（DETAIL_CLOSED）：跳过该条，任务成功不中止',
    { timeout: 60_000 },
    async () => {
      // T-17 偏离设计：zbj 把已关闭需求详情替换为占位页（列表仍展示），按跳过处理
      registerAdapter({
        sourceCode: 'closed_site',
        allowedHosts: ['127.0.0.1'],
        loginUrl: `${site.url}/login`,
        loginUrlPattern: /\/login(?:[/?#]|$)/,
        challengeSelectors: [],
        sessionCheckUrl: `${site.url}/session`,
        isLoggedIn: () => true,
        parseList: () => [
          {
            externalId: '9001',
            url: `${site.url}/items/9001`,
            title: '列表里可见但详情已关闭的条目',
          },
        ],
        parseDetail: () => {
          throw new AppError(DETAIL_CLOSED, '需求已关闭', { retryable: false });
        },
        normalize: () => {
          throw new Error('不应走到 normalize');
        },
        parseExternalId: () => null,
      });
      await harness.db.source.create({
        data: {
          code: 'closed_site',
          name: '已关闭样例来源',
          enabled: true,
          config: SourceConfigSchema.parse({
            listUrls: [`${site.url}/list`],
            minIntervalMs: 3000,
          }),
        },
      });

      await handle(payload({ sourceCode: 'closed_site' }));

      const task = await latestTask();
      expect(task.status).toBe('succeeded');
      expect(task.detailFailed).toBe(0);
      expect(task.itemsSkipped).toBe(1);
      expect(task.itemsCreated).toBe(0);
      const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'closed_site' } });
      expect(source.pausedReason).toBeNull();
      expect(source.consecutiveFailures).toBe(0);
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
      // 设计扩展（T-17 验证结论）：猪八戒风控对 headless 指纹必拦，允许按来源配置有头采集
      const calls: Array<Record<string, unknown>> = [];
      const spyManager: BrowserManager = {
        ...manager,
        withContext: (code, options, fn) => {
          calls.push({ headed: options.headed });
          return manager.withContext(code, options, fn);
        },
      };
      const spyHandle = createCollectionHandler({ ...deps, browserManager: spyManager });

      const setConfig = (config: Record<string, unknown>): Promise<unknown> =>
        harness.db.source.update({
          where: { code: 'test_site' },
          data: { config: SourceConfigSchema.parse(config) },
        });

      await setConfig({
        listUrls: [`${site.url}/list`],
        minIntervalMs: 3000,
        maxPagesPerRun: 30,
        headedCollection: true,
      });
      await spyHandle(payload());
      expect(calls[calls.length - 1]?.['headed']).toBe(true);

      await setConfig({ listUrls: [`${site.url}/list`], minIntervalMs: 3000, maxPagesPerRun: 30 });
      await spyHandle(payload());
      expect(calls[calls.length - 1]?.['headed']).toBe(false);
    },
  );
});
