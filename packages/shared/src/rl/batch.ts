import { z } from 'zod';

import {
  RL_CHECK_STATUSES,
  RL_COVERAGES,
  RL_ITEM_STATES,
  RL_SCOPES,
  RlAccountSchema,
  RlDatetimeSchema,
  RlSiteSchema,
  isCompleteSuccess,
} from './snapshot';

// 10-rl-monitor.md「数据与变化判定」：采集批次上报契约。
// 每次上报一个账号的一个栏目（通知和项目各自提交，允许一项成功另一项失败）。
// 仅 ok 且 complete 的批次可以携带条目并替换基线；失败或部分覆盖不得夹带条目。

const MAX_ITEMS = 2000;
const MAX_PAGES = 1000;
const MAX_DETAIL_LENGTH = 300;

// 可缺省的文本字段：平台没给出就留空，不推断（省略与 null 等价）
const optionalText = (maxLength: number) =>
  z.string().min(1).max(maxLength).nullable().default(null);
const optionalDatetime = RlDatetimeSchema.nullable().default(null);

const itemBase = {
  /** 业务 ID；平台列表不暴露时为 null，由入库侧退回路径或标题组合做身份键 */
  id: z.string().min(1).max(200).nullable(),
  title: z.string().min(1).max(500),
  /** 站内详情地址；没有或未核实为 null */
  url: z.string().max(2000).nullable(),
};

export const RlBatchProjectItemSchema = z.strictObject({
  ...itemBase,
  state: z.enum(RL_ITEM_STATES).nullable(),
  rawState: z.string().max(100).nullable(),
  deadline: RlDatetimeSchema.nullable(),
  direction: optionalText(100),
  requirement: optionalText(200),
  quota: optionalText(100),
  reward: optionalText(100),
});

export const RlBatchNoticeItemSchema = z.strictObject({
  ...itemBase,
  summary: optionalText(500),
  publishedAt: optionalDatetime,
  unread: z.boolean().nullable().default(null),
});

const batchBase = {
  runId: z.string().min(1).max(100),
  site: RlSiteSchema,
  account: RlAccountSchema,
  scope: z.enum(RL_SCOPES),
  checkedAt: RlDatetimeSchema,
  status: z.enum(RL_CHECK_STATUSES),
  coverage: z.enum(RL_COVERAGES),
  pages: z.number().int().min(0).max(MAX_PAGES),
  /** 失败或部分覆盖的脱敏短说明（阻塞原因与下一步） */
  detail: z.string().min(1).max(MAX_DETAIL_LENGTH).optional(),
};

function checkBatchConsistency(batch: RlBatch, ctx: z.RefinementCtx): void {
  if (isCompleteSuccess(batch.status, batch.coverage)) return;
  if (batch.status === 'ok') {
    ctx.addIssue({ code: 'custom', path: ['coverage'], message: 'ok 的批次必须完整覆盖' });
  } else if (batch.coverage === 'complete') {
    ctx.addIssue({ code: 'custom', path: ['coverage'], message: '只有 ok 的批次可以完整覆盖' });
  }
  if (batch.items.length > 0) {
    ctx.addIssue({ code: 'custom', path: ['items'], message: '失败或部分覆盖的批次不得携带条目' });
  }
}

const projectsBatch = z.strictObject({
  ...batchBase,
  channel: z.literal('projects'),
  items: z.array(RlBatchProjectItemSchema).max(MAX_ITEMS),
});

const noticesBatch = z.strictObject({
  ...batchBase,
  channel: z.literal('notices'),
  items: z.array(RlBatchNoticeItemSchema).max(MAX_ITEMS),
});

export const RlBatchSchema = z
  .discriminatedUnion('channel', [projectsBatch, noticesBatch])
  .superRefine(checkBatchConsistency);

export type RlBatchProjectItem = z.infer<typeof RlBatchProjectItemSchema>;
export type RlBatchNoticeItem = z.infer<typeof RlBatchNoticeItemSchema>;
export type RlProjectsBatch = z.infer<typeof projectsBatch>;
export type RlNoticesBatch = z.infer<typeof noticesBatch>;
export type RlBatch = z.infer<typeof RlBatchSchema>;
