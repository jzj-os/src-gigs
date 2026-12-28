import { describe, expect, it } from 'vitest';

import { DEFAULT_WEBHOOK_EVENTS, loadConfig } from './config';
import { AppError } from './errors';

const REQUIRED: Record<string, string> = {
  DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/db',
  ADMIN_PASSWORD: 'a-very-long-password',
  COOKIE_SECRET: 'c'.repeat(32),
};

function validEnv(extra: Record<string, string | undefined> = {}): Record<string, string> {
  return { ...REQUIRED, ...stripUndefined(extra) };
}

function stripUndefined(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

describe('loadConfig', () => {
  it('缺少必需变量时抛 AppError，错误信息列出变量名', () => {
    expect(() => loadConfig({ COOKIE_SECRET: REQUIRED['COOKIE_SECRET'] })).toThrow(AppError);
    try {
      loadConfig({});
    } catch (error) {
      expect((error as AppError).message).toContain('DATABASE_URL');
      expect((error as AppError).message).toContain('ADMIN_PASSWORD');
      expect((error as AppError).message).toContain('COOKIE_SECRET');
    }
  });

  it('校验失败时错误信息不包含变量值', () => {
    try {
      loadConfig({
        DATABASE_URL: 'postgres://secret-host:5432/secret-db',
        ADMIN_PASSWORD: 'short',
        COOKIE_SECRET: 'c'.repeat(32),
      });
      expect.unreachable('应当抛出 AppError');
    } catch (error) {
      const message = (error as AppError).message;
      expect(message).toContain('ADMIN_PASSWORD');
      expect(message).not.toContain('short');
      expect(message).not.toContain('secret-host');
    }
  });

  it('合法配置解析出必需字段', () => {
    const config = loadConfig(validEnv());

    expect(config.databaseUrl).toBe(REQUIRED['DATABASE_URL']);
    expect(config.adminPassword).toBe(REQUIRED['ADMIN_PASSWORD']);
    expect(config.cookieSecret).toBe(REQUIRED['COOKIE_SECRET']);
  });

  it('可选变量缺省时使用默认值', () => {
    const config = loadConfig(validEnv());

    expect(config.serverPort).toBe(3100);
    expect(config.serverHost).toBe('127.0.0.1');
    expect(config.llm.api).toBe('openai-completions');
    expect(config.llm.provider).toBe('custom');
    expect(config.llm.maxOutputTokens).toBe(8000);
    expect(config.llm.timeoutMs).toBe(120000);
    expect(config.llm.dailyBudgetUsd).toBe(5);
    expect(config.llm.fake).toBe(false);
    expect(config.webhook.url).toBeNull();
    expect(config.webhook.events).toEqual([...DEFAULT_WEBHOOK_EVENTS]);
    expect(config.browserProfileDir).toBe('./data/browser-profiles');
    expect(config.rawRetentionDays).toBe(90);
    expect(config.logLevel).toBe('info');
  });

  it('INTEGRATION_TOKEN 为空时置为 null（关闭集成接口）', () => {
    const config = loadConfig(validEnv({ INTEGRATION_TOKEN: '' }));

    expect(config.integrationToken).toBeNull();
  });

  it('INTEGRATION_TOKEN 非空时保留', () => {
    const token = 't'.repeat(32);
    const config = loadConfig(validEnv({ INTEGRATION_TOKEN: token }));

    expect(config.integrationToken).toBe(token);
  });

  it('WEBHOOK_URL 为 https 时通过校验', () => {
    const config = loadConfig(
      validEnv({ WEBHOOK_URL: 'https://hooks.example.com/order', WEBHOOK_SECRET: 's'.repeat(16) }),
    );

    expect(config.webhook.url).toBe('https://hooks.example.com/order');
    expect(config.webhook.secret).toBe('s'.repeat(16));
    expect(config.webhook.events).toEqual([...DEFAULT_WEBHOOK_EVENTS]);
  });

  it.each(['http://hooks.example.com/hook', 'ftp://127.0.0.1:8080/hook', 'https://in ternal/hook'])(
    'WEBHOOK_URL 不合规（%s）时抛错并只给出变量名',
    (url) => {
      try {
        loadConfig(validEnv({ WEBHOOK_URL: url, WEBHOOK_SECRET: 's'.repeat(16) }));
        expect.unreachable('应当抛出 AppError');
      } catch (error) {
        const message = (error as AppError).message;
        expect(message).toContain('WEBHOOK_URL');
        expect(message).not.toContain(url);
      }
    },
  );

  it('配置了 WEBHOOK_URL 但缺少 WEBHOOK_SECRET 时抛错', () => {
    try {
      loadConfig(validEnv({ WEBHOOK_URL: 'https://hooks.example.com/order' }));
      expect.unreachable('应当抛出 AppError');
    } catch (error) {
      expect((error as AppError).message).toContain('WEBHOOK_SECRET');
    }
  });

  it('WEBHOOK_EVENTS 按逗号切分并去除空白', () => {
    const config = loadConfig(validEnv({ WEBHOOK_EVENTS: ' a , b ,c' }));

    expect(config.webhook.events).toEqual(['a', 'b', 'c']);
  });

  it('数字与布尔变量可被解析', () => {
    const config = loadConfig(
      validEnv({
        SERVER_PORT: '3200',
        SERVER_HOST: '0.0.0.0',
        LLM_FAKE: 'true',
        LLM_MAX_OUTPUT_TOKENS: '4000',
        LLM_COST_INPUT_PER_MTOK: '1.5',
        RAW_RETENTION_DAYS: '30',
      }),
    );

    expect(config.serverPort).toBe(3200);
    expect(config.serverHost).toBe('0.0.0.0');
    expect(config.llm.fake).toBe(true);
    expect(config.llm.maxOutputTokens).toBe(4000);
    expect(config.llm.costInputPerMTok).toBe(1.5);
    expect(config.rawRetentionDays).toBe(30);
  });

  // 10-rl-monitor.md「部署与跨机边界」：worker 把快照写到 RL_MONITOR_SNAPSHOT（默认平台路径）。
  describe('RL_MONITOR_SNAPSHOT', () => {
    const HOST = { platform: 'darwin', homedir: '/users/me' } as const;

    it('未设置时取平台默认路径', () => {
      expect(loadConfig(validEnv(), HOST).rlMonitorSnapshot).toBe(
        '/users/me/Library/Application Support/RLMonitor/latest.json',
      );
    });

    it('显式设置时使用给定路径（跨机部署指向同步来的副本）', () => {
      const config = loadConfig(
        validEnv({ RL_MONITOR_SNAPSHOT: '/home/me/.local/share/rl-monitor/latest.json' }),
        HOST,
      );

      expect(config.rlMonitorSnapshot).toBe('/home/me/.local/share/rl-monitor/latest.json');
    });

    it('相对路径被拒绝，错误信息只含变量名', () => {
      try {
        loadConfig(validEnv({ RL_MONITOR_SNAPSHOT: 'secret-place/latest.json' }), HOST);
        expect.unreachable('应当抛错');
      } catch (error) {
        const message = (error as AppError).message;
        expect(message).toContain('RL_MONITOR_SNAPSHOT');
        expect(message).not.toContain('secret-place');
      }
    });
  });
});

describe('RL_MONITOR_NOTIFY（未登录时的本机提醒开关）', () => {
  const HOST = { platform: 'darwin', homedir: '/users/me' } as const;

  it('默认开启：退回登录页时弹本机通知', () => {
    expect(loadConfig(validEnv(), HOST).rlMonitorNotify).toBe(true);
  });

  it.each([
    ['false', false],
    ['true', true],
  ])('显式设置 %s → %s', (value, expected) => {
    expect(loadConfig(validEnv({ RL_MONITOR_NOTIFY: value }), HOST).rlMonitorNotify).toBe(expected);
  });
});
