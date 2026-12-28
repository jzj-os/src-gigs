import { execFile } from 'node:child_process';
import { platform } from 'node:os';

import type { Logger } from 'pino';

import { RL_SITE_BROWSERS, RL_SITE_LABELS, type RlSite } from '@os/shared';

// 10-rl-monitor.md「每轮流程和人工登录」：看到登录页时发一次
// 「平台 · 浏览器 · 账号别名 · 去登录」提醒。待提醒记录入库之外，本机再弹一条系统通知，
// 这样不必等本人来问就能知道登录失效了。
// 弹不出（没有权限、不是 macOS、超时）只记日志：提醒记录仍在，Career 问询与 CLI 报告照常能看到。

const NOTIFY_TITLE = 'RL 监测（战机哨）';
const COMMAND_TIMEOUT_MS = 5_000;
const MACOS = 'darwin';

export type RunCommand = (file: string, args: readonly string[]) => Promise<void>;

export interface LocalNotifierDeps {
  readonly log: Pick<Logger, 'warn'>;
  /** 实际执行命令的函数；测试注入 */
  readonly run?: RunCommand;
  /** 默认开启 */
  readonly enabled?: boolean;
  /** 所在操作系统；默认取本机 */
  readonly hostPlatform?: NodeJS.Platform;
}

/** 提醒文字：平台 · 浏览器 · 账号别名 · 去登录 */
export function loginReminderText(site: string, account: string): string {
  const known = site as RlSite;
  const browser = RL_SITE_BROWSERS[known] === 'edge' ? 'Edge' : 'Chrome';
  const label = RL_SITE_LABELS[known] ?? site;
  return `${label} · ${browser} · ${account} · 去登录`;
}

// AppleScript 字符串字面量：先转义反斜杠，再转义双引号
function appleScriptString(text: string): string {
  const escaped = text.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return `"${escaped}"`;
}

const runCommand: RunCommand = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, [...args], { timeout: COMMAND_TIMEOUT_MS }, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });

export function createLocalNotifier(deps: LocalNotifierDeps): (text: string) => Promise<void> {
  const run = deps.run ?? runCommand;
  const enabled = deps.enabled ?? true;
  const hostPlatform = deps.hostPlatform ?? platform();
  return async (text) => {
    if (!enabled || hostPlatform !== MACOS) return;
    try {
      await run('osascript', [
        '-e',
        `display notification ${appleScriptString(text)} with title ${appleScriptString(NOTIFY_TITLE)}`,
      ]);
    } catch (error) {
      deps.log.warn({ err: error }, 'RL 登录提醒的系统通知没有弹出');
    }
  };
}
