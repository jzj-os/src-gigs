import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadEnvFile } from './load-env';

// CLI 入口加载仓库根目录的 .env：README 的写法是「填好 .env 后直接 pnpm cli …」，
// 而 loadConfig 只读 process.env——不加载的话新终端里第一条命令就会报「环境变量校验失败」。
describe('loadEnvFile', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-env-'));
    file = path.join(dir, '.env');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('文件不存在：返回 missing，环境不变', () => {
    const env: NodeJS.ProcessEnv = { A: '1' };

    expect(loadEnvFile(file, env)).toBe('missing');
    expect(env).toEqual({ A: '1' });
  });

  it('读入 KEY=VALUE：忽略空行、注释行与 # 后的注释，去掉引号', () => {
    fs.writeFileSync(file, [
      '# 注释',
      '',
      'DATABASE_URL=postgres://x/y',
      "ADMIN_PASSWORD=\"带 空格的密码\"",
      "COOKIE_SECRET='单引号'",
      'LOG_LEVEL=info   # 行尾注释',
    ].join('\n'));

    const env: NodeJS.ProcessEnv = {};

    expect(loadEnvFile(file, env)).toBe('loaded');
    expect(env).toEqual({
      DATABASE_URL: 'postgres://x/y',
      ADMIN_PASSWORD: '带 空格的密码',
      COOKIE_SECRET: '单引号',
      LOG_LEVEL: 'info',
    });
  });

  it('已经在环境里设置的变量优先，不被 .env 覆盖', () => {
    fs.writeFileSync(file, 'DATABASE_URL=from-file\nOTHER=from-file\n');

    const env: NodeJS.ProcessEnv = { DATABASE_URL: 'from-shell' };

    loadEnvFile(file, env);

    expect(env).toEqual({ DATABASE_URL: 'from-shell', OTHER: 'from-file' });
  });

  it('值为空（如 RL_MONITOR_SNAPSHOT=）：不写入环境，让程序用默认值', () => {
    fs.writeFileSync(file, 'RL_MONITOR_SNAPSHOT=\n');
    const env: NodeJS.ProcessEnv = {};

    loadEnvFile(file, env);

    expect('RL_MONITOR_SNAPSHOT' in env).toBe(false);
  });

  it('export 前缀与值里不带空格的 # 照常处理', () => {
    fs.writeFileSync(file, 'export A=1\nPASSWORD=abc#def\n');
    const env: NodeJS.ProcessEnv = {};

    loadEnvFile(file, env);

    expect(env).toEqual({ A: '1', PASSWORD: 'abc#def' });
  });
});
