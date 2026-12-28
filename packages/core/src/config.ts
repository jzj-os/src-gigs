import os from 'node:os';
import path from 'node:path';

import { z } from 'zod';

import { defaultRlSnapshotPath, type RlSnapshotPathEnv } from './domain/rl/paths';
import { AppError } from './errors';

// 01-architecture.md §4：环境变量解析。启动时校验失败直接退出；
// 错误信息只包含变量名，不包含值。
export interface AppConfig {
  readonly databaseUrl: string;
  readonly serverPort: number;
  readonly serverHost: string;
  readonly adminPassword: string;
  readonly cookieSecret: string;
  readonly integrationToken: string | null;
  readonly llm: {
    readonly api: string;
    readonly provider: string;
    readonly baseUrl: string | null;
    readonly modelId: string | null;
    readonly apiKey: string | null;
    readonly maxOutputTokens: number;
    readonly timeoutMs: number;
    readonly dailyBudgetUsd: number;
    readonly costInputPerMTok: number;
    readonly costOutputPerMTok: number;
    readonly fake: boolean;
  };
  readonly webhook: {
    readonly url: string | null;
    readonly secret: string | null;
    readonly events: readonly string[];
  };
  readonly browserProfileDir: string;
  /** RL 监测快照文件（绝对路径），采集器写入、只读 MCP 读取 */
  readonly rlMonitorSnapshot: string;
  /** RL 账号退回登录页时是否弹本机系统通知（默认开启） */
  readonly rlMonitorNotify: boolean;
  readonly rawRetentionDays: number;
  readonly logLevel: string;
}

export const DEFAULT_WEBHOOK_EVENTS = [
  'opportunity.qualified',
  'opportunity.expiring',
  'collector.failed',
] as const;

const emptyToUndefined = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value;

// preprocess 先把 '' 归一为 undefined，内层 .optional()/.default() 再处理
const reqStr = z.preprocess(emptyToUndefined, z.string().min(1));
const optStr = z.preprocess(emptyToUndefined, z.string().min(1).optional());
const num = (schema: z.ZodType<number>) => z.preprocess(emptyToUndefined, schema);
const bool = z.preprocess((v) => v === 'true', z.boolean());

const webhookUrlCheck = z
  .string()
  .url()
  .refine(
    (url) => /^https:\/\//.test(url) || /^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(url),
    '只允许 https:// 或 http://127.0.0.1、http://localhost',
  );

const envSchema = z.object({
  DATABASE_URL: z.preprocess(emptyToUndefined, z.string().min(1)),
  SERVER_PORT: num(z.coerce.number().int().min(1).max(65535).default(3100)),
  SERVER_HOST: optStr.default('127.0.0.1'),
  ADMIN_PASSWORD: z.preprocess(emptyToUndefined, z.string().min(12)),
  COOKIE_SECRET: z.preprocess(emptyToUndefined, z.string().min(32)),
  INTEGRATION_TOKEN: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  LLM_API: reqStr.default('openai-completions'),
  LLM_PROVIDER: reqStr.default('custom'),
  LLM_BASE_URL: optStr,
  LLM_MODEL_ID: optStr,
  LLM_API_KEY: optStr,
  LLM_MAX_OUTPUT_TOKENS: num(z.coerce.number().int().min(1).default(8000)),
  LLM_TIMEOUT_MS: num(z.coerce.number().int().min(1).default(120000)),
  LLM_DAILY_BUDGET_USD: num(z.coerce.number().positive().default(5)),
  LLM_COST_INPUT_PER_MTOK: num(z.coerce.number().nonnegative().default(0)),
  LLM_COST_OUTPUT_PER_MTOK: num(z.coerce.number().nonnegative().default(0)),
  LLM_FAKE: bool.default(false),
  WEBHOOK_URL: z.preprocess(emptyToUndefined, webhookUrlCheck.optional()),
  WEBHOOK_SECRET: optStr,
  WEBHOOK_EVENTS: optStr,
  BROWSER_PROFILE_DIR: reqStr.default('./data/browser-profiles'),
  RL_MONITOR_SNAPSHOT: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .refine((v) => path.isAbsolute(v))
      .optional(),
  ),
  RL_MONITOR_NOTIFY: bool.optional(),
  RAW_RETENTION_DAYS: num(z.coerce.number().int().min(1).default(90)),
  LOG_LEVEL: z.preprocess(
    emptyToUndefined,
    z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  ),
});

function formatIssues(error: z.ZodError): string {
  return error.issues.map((issue) => issue.path.join('.')).join(', ');
}

function currentHost(): RlSnapshotPathEnv {
  return {
    platform: process.platform,
    homedir: os.homedir(),
    xdgDataHome: process.env.XDG_DATA_HOME,
  };
}

export function loadConfig(
  env: Record<string, string | undefined> = process.env,
  host: RlSnapshotPathEnv = currentHost(),
): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new AppError('CONFIG_INVALID', `环境变量校验失败：${formatIssues(parsed.error)}`, {
      details: parsed.error.issues.map((issue) => ({
        name: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  const v = parsed.data;
  const webhookUrl = v.WEBHOOK_URL ?? null;
  if (webhookUrl !== null && (v.WEBHOOK_SECRET === undefined || v.WEBHOOK_SECRET === '')) {
    throw new AppError(
      'CONFIG_INVALID',
      '环境变量校验失败：WEBHOOK_SECRET（WEBHOOK_URL 已配置时必须设置）',
    );
  }
  return {
    databaseUrl: v.DATABASE_URL,
    serverPort: v.SERVER_PORT,
    serverHost: v.SERVER_HOST,
    adminPassword: v.ADMIN_PASSWORD,
    cookieSecret: v.COOKIE_SECRET,
    integrationToken: v.INTEGRATION_TOKEN ?? null,
    llm: {
      api: v.LLM_API,
      provider: v.LLM_PROVIDER,
      baseUrl: v.LLM_BASE_URL ?? null,
      modelId: v.LLM_MODEL_ID ?? null,
      apiKey: v.LLM_API_KEY ?? null,
      maxOutputTokens: v.LLM_MAX_OUTPUT_TOKENS,
      timeoutMs: v.LLM_TIMEOUT_MS,
      dailyBudgetUsd: v.LLM_DAILY_BUDGET_USD,
      costInputPerMTok: v.LLM_COST_INPUT_PER_MTOK,
      costOutputPerMTok: v.LLM_COST_OUTPUT_PER_MTOK,
      fake: v.LLM_FAKE,
    },
    webhook: {
      url: webhookUrl,
      secret: v.WEBHOOK_SECRET ?? null,
      events: v.WEBHOOK_EVENTS
        ? v.WEBHOOK_EVENTS.split(',')
            .map((s) => s.trim())
            .filter((s) => s.length > 0)
        : [...DEFAULT_WEBHOOK_EVENTS],
    },
    browserProfileDir: v.BROWSER_PROFILE_DIR,
    rlMonitorSnapshot: v.RL_MONITOR_SNAPSHOT ?? defaultRlSnapshotPath(host),
    rlMonitorNotify: v.RL_MONITOR_NOTIFY ?? true,
    rawRetentionDays: v.RAW_RETENTION_DAYS,
    logLevel: v.LOG_LEVEL,
  };
}
