import { z } from 'zod';

import {
  checkChannelConsistency,
  RL_MAX_CHANNELS,
  RL_MAX_EVENTS,
  RL_SCHEMA_VERSION,
  RlDatetimeSchema,
  RlEventSchema,
  RlNoticesChannelSchema,
  RlProjectsChannelSchema,
  RlSiteSchema,
} from './snapshot';

// 10-rl-monitor.md「只读 MCP 契约 v1」：query_rl 的入参与出参。
// 入参 strict（拒绝未知参数）；出参与快照同结构，另加 itemsHistorical 与 warnings，
// 失败（unavailable / unsupported_version / invalid_snapshot）绝不伪装成成功的空结果。

export const QUERY_RL_TOOL_NAME = 'query_rl';

export const RL_VIEWS = ['overview', 'projects', 'notices', 'changes', 'health'] as const;
export type RlView = (typeof RL_VIEWS)[number];

export const QueryRlInputSchema = z
  .strictObject({
    view: z.enum(RL_VIEWS).default('overview'),
    site: RlSiteSchema.optional(),
    // 含时区的 ISO 时间，含起点；省略取上海当日零点
    since: RlDatetimeSchema.optional(),
  })
  .superRefine((input, ctx) => {
    // 设计只定义了 changes 的时间窗；其余视图静默忽略 since 会误导调用方，故拒绝
    if (input.since !== undefined && input.view !== 'changes') {
      ctx.addIssue({
        code: 'custom',
        path: ['since'],
        message: 'since 只用于 changes 视图',
      });
    }
  });
export type QueryRlInput = z.infer<typeof QueryRlInputSchema>;

/** 对外公布的入参 JSON Schema（tools/list）；与 QueryRlInputSchema 同源，测试锁定一致 */
export const QUERY_RL_INPUT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    view: {
      type: 'string',
      enum: [...RL_VIEWS],
      default: 'overview',
      description:
        'overview=当前列表+今日事件（默认）；projects/notices=仅该栏目；changes=所选时间段事件+覆盖情况；health=各栏目状态，不含条目和事件',
    },
    site: {
      type: 'string',
      enum: [...RlSiteSchema.options],
      description: '平台代码；省略查全部已启用平台',
    },
    since: {
      type: 'string',
      description:
        '仅 changes 视图：事件起点，含时区的 ISO 时间（含起点），如 2026-12-26T00:00:00+08:00；省略取上海当日零点',
    },
  },
  additionalProperties: false,
} as const;

export const RL_WARNING_CODES = ['history_truncated', 'stale'] as const;
export type RlWarningCode = (typeof RL_WARNING_CODES)[number];

export const RlWarningSchema = z.strictObject({
  code: z.enum(RL_WARNING_CODES),
  message: z.string().min(1).max(300),
});
export type RlWarning = z.infer<typeof RlWarningSchema>;

// itemsHistorical：栏目最近一次检查失败时，items 是上次成功的旧条目，只能当作历史。
const queryProjectsChannel = RlProjectsChannelSchema.extend({
  itemsHistorical: z.boolean(),
}).superRefine(checkChannelConsistency);
const queryNoticesChannel = RlNoticesChannelSchema.extend({
  itemsHistorical: z.boolean(),
}).superRefine(checkChannelConsistency);

export const RlQueryOkSchema = z.strictObject({
  status: z.literal('ok'),
  view: z.enum(RL_VIEWS),
  site: RlSiteSchema.nullable(),
  /** 生效的事件窗口起点；不含事件的视图为 null */
  since: RlDatetimeSchema.nullable(),
  schemaVersion: z.literal(RL_SCHEMA_VERSION),
  generatedAt: RlDatetimeSchema,
  historyFrom: RlDatetimeSchema,
  channels: z
    .discriminatedUnion('channel', [queryProjectsChannel, queryNoticesChannel])
    .array()
    .max(RL_MAX_CHANNELS),
  events: z.array(RlEventSchema).max(RL_MAX_EVENTS),
  warnings: z.array(RlWarningSchema),
});

export const RL_QUERY_FAILURE_STATUSES = [
  'unavailable',
  'unsupported_version',
  'invalid_snapshot',
] as const;
export type RlQueryFailureStatus = (typeof RL_QUERY_FAILURE_STATUSES)[number];

export const RlQueryFailureSchema = z.strictObject({
  status: z.enum(RL_QUERY_FAILURE_STATUSES),
  message: z.string().min(1).max(500),
  warnings: z.array(RlWarningSchema),
});

export const RlQueryResultSchema = z.discriminatedUnion('status', [
  RlQueryOkSchema,
  RlQueryFailureSchema,
]);
export type RlQueryOk = z.infer<typeof RlQueryOkSchema>;
export type RlQueryFailure = z.infer<typeof RlQueryFailureSchema>;
export type RlQueryResult = z.infer<typeof RlQueryResultSchema>;
