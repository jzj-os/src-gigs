import os from 'node:os';
import path from 'node:path';

import { AppError, defaultRlSnapshotPath, type RlSnapshotPathEnv } from '@os/core/rl';
import { RlDatetimeSchema } from '@os/shared';
import { z } from 'zod';

// 10-rl-monitor.md「只读 MCP 契约 v1」：快照路径从部署环境 RL_MONITOR_SNAPSHOT 读取。
// 校验失败时错误信息只出现变量名，不出现变量值（AGENTS.md §5）。

const SNAPSHOT_VAR = 'RL_MONITOR_SNAPSHOT';
const NOW_VAR = 'RL_MONITOR_NOW';

function currentHost(): RlSnapshotPathEnv {
  return {
    platform: process.platform,
    homedir: os.homedir(),
    xdgDataHome: process.env.XDG_DATA_HOME,
  };
}

export interface McpEnv {
  /** 快照文件（绝对路径）；本机为采集器导出位置，跨机为同步来的脱敏副本 */
  readonly snapshotPath: string;
  readonly now: () => Date;
}

const envSchema = z.object({
  [SNAPSHOT_VAR]: z
    .string()
    .min(1)
    .refine((value) => path.isAbsolute(value), { message: '必须是绝对路径' })
    .optional(),
  // 固定时钟：仅供测试与排障；生产不设置，使用真实时钟
  [NOW_VAR]: RlDatetimeSchema.optional(),
});

export function loadMcpEnv(
  env: Record<string, string | undefined> = process.env,
  host: RlSnapshotPathEnv = currentHost(),
): McpEnv {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const names = [
      ...new Set(parsed.error.issues.map((issue) => issue.path.map(String).join('.'))),
    ];
    throw new AppError('CONFIG_INVALID', `环境变量校验失败：${names.join(', ')}`);
  }
  const fixedAt = parsed.data[NOW_VAR];
  const fixedMs = fixedAt === undefined ? null : new Date(fixedAt).getTime();
  return {
    snapshotPath: parsed.data[SNAPSHOT_VAR] ?? defaultRlSnapshotPath(host),
    now: fixedMs === null ? () => new Date() : () => new Date(fixedMs),
  };
}
