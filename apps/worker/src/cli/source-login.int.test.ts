import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  createBrowserManager,
  registerAdapter,
  startTestSite,
  type BrowserManager,
  type TestSite,
} from '@os/collectors';
import { createDomainHarness, type DomainHarness } from '@os/core/testing';
import { SourceConfigSchema } from '@os/shared';

import { runSourceLogin } from './source-login';

describe('CLI source:login（集成）', () => {
  let harness: DomainHarness;
  let site: TestSite;
  let profileDir: string;
  let manager: BrowserManager;

  beforeAll(async () => {
    harness = await createDomainHarness();
    site = await startTestSite();
    registerAdapter(site.adapter);
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-login-'));
    manager = createBrowserManager({ profileDir, random: () => 0, sleep: async () => undefined });
  });

  beforeEach(async () => {
    await harness.reset();
    await seedLoginSource();
  });

  afterAll(async () => {
    await site.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
    await harness.close();
  });

  async function seedLoginSource(): Promise<void> {
    await harness.db.source.create({
      data: {
        code: 'test_site',
        name: '测试来源',
        enabled: true,
        pausedReason: '登录已失效',
        config: SourceConfigSchema.parse({}),
      },
    });
  }

  it('登录检查通过时清除暂停并标记 logged_in', { timeout: 60_000 }, async () => {
    const outcome = await runSourceLogin({ db: harness.db, manager }, 'test_site', {
      headed: false,
      waitForConfirm: async () => undefined,
    });
    expect(outcome).toBe('logged_in');
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'test_site' } });
    expect(source.sessionStatus).toBe('logged_in');
    expect(source.pausedReason).toBeNull();
  });

  it('未登录时保持暂停', { timeout: 60_000 }, async () => {
    site.state.sessionOk = false;
    const outcome = await runSourceLogin({ db: harness.db, manager }, 'test_site', {
      headed: false,
      waitForConfirm: async () => undefined,
    });
    expect(outcome).toBe('logged_out');
    const source = await harness.db.source.findUniqueOrThrow({ where: { code: 'test_site' } });
    expect(source.pausedReason).toBe('登录已失效');
  });
});
