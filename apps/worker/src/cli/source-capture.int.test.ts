import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createBrowserManager,
  registerAdapter,
  startTestSite,
  type BrowserManager,
  type TestSite,
} from '@os/collectors';

import { runSourceCapture } from './source-capture';

describe('CLI source:capture（集成）', () => {
  let site: TestSite;
  let profileDir: string;
  let outputDir: string;
  let manager: BrowserManager;

  beforeAll(async () => {
    site = await startTestSite();
    registerAdapter(site.adapter);
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-capture-'));
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-capture-out-'));
    manager = createBrowserManager({
      profileDir,
      random: () => 0,
      sleep: async () => undefined,
    });
  });

  afterAll(async () => {
    await site.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
    fs.rmSync(outputDir, { recursive: true, force: true });
  });

  it('抓取页面、脱敏并保存到 fixtures 目录结构', { timeout: 60_000 }, async () => {
    const filePath = await runSourceCapture(
      { manager, outputDir },
      'test_site',
      `${site.url}/items/9001`,
      { headed: false, waitForConfirm: async () => undefined },
    );

    const content = fs.readFileSync(filePath, 'utf8');
    expect(filePath).toContain(`${outputDir}/test_site/`);
    expect(content).not.toContain('<script');
    expect(content).not.toContain('13812345678');
    expect(content).not.toContain('ops@example.com');
    expect(content).toContain('客户管理系统开发');
  });

  it('文件名使用时间戳格式 YYYYMMDD-HHmmss', { timeout: 60_000 }, async () => {
    const fixed = new Date('2026-11-28T12:34:56');
    const filePath = await runSourceCapture(
      { manager, outputDir },
      'test_site',
      `${site.url}/items/9002`,
      {
        headed: false,
        waitForConfirm: async () => undefined,
        now: () => fixed,
      },
    );

    expect(path.basename(filePath)).toMatch(/^\d{8}-\d{6}\.html$/);
    expect(path.basename(filePath)).toBe('20261128-123456.html');
  });
});
