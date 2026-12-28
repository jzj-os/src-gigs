import { z } from 'zod';

import { RL_SITES } from './sites';

// 10-rl-monitor.md「只读 MCP 契约 v1」：导出快照 latest.json 的结构。
// docs/design/rl-v1.example.json 是本契约的样例，snapshot.test.ts 锁定两者一致。
// 全部对象 strict：未知字段视为无效结构（invalid_snapshot），不透传原始文件。

export const RL_SCHEMA_VERSION = 1 as const;

export const RlSiteSchema = z.enum(RL_SITES);

export const RL_CHANNELS = ['projects', 'notices'] as const;
export const RL_SCOPES = ['all-v1'] as const;
export const RL_CHECK_STATUSES = [
  'ok',
  'login_required',
  'identity_unknown',
  'blocked',
  'partial',
  'layout_changed',
  'network_error',
] as const;
export const RL_COVERAGES = ['complete', 'partial', 'none'] as const;
export const RL_ITEM_STATES = [
  'open',
  'full',
  'upcoming',
  'restricted',
  'closed',
  'unknown',
] as const;
export const RL_EVENT_KINDS = [
  'discovered',
  'now_open',
  'reopened',
  'reappeared',
  'not_seen',
  'still_not_seen',
  'deadline_moved_up',
  'state_changed',
] as const;

export type RlChannelName = (typeof RL_CHANNELS)[number];
export type RlScope = (typeof RL_SCOPES)[number];
export type RlCheckStatus = (typeof RL_CHECK_STATUSES)[number];
export type RlCoverage = (typeof RL_COVERAGES)[number];
export type RlItemState = (typeof RL_ITEM_STATES)[number];
export type RlEventKind = (typeof RL_EVENT_KINDS)[number];

// 体量上限：8 站 × 多账号 × 2 栏目留余量；超出视为无效结构
export const RL_MAX_CHANNELS = 64;
export const RL_MAX_EVENTS = 5000;
export const RL_MAX_ITEMS_PER_CHANNEL = 2000;
const MAX_ID_LENGTH = 200;
const MAX_TITLE_LENGTH = 500;
const MAX_URL_LENGTH = 2000;
const MAX_EVENT_ID_LENGTH = 100;

// 本地账号别名（如 main）。同时用作浏览器 profile 目录名，故不允许路径字符。
const ACCOUNT_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const RlAccountSchema = z.string().regex(ACCOUNT_PATTERN);

/** 含时区的 ISO 时间（如 2026-12-26T14:30:00+08:00）；不接受无时区的本地时间 */
export const RlDatetimeSchema = z.iso.datetime({ offset: true });

// 平台文本必须是单行纯文本：换行能伪造报告行，终端控制字符能操控终端或伪装成其他字段
const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F-\u009F]/u;
const PLAIN_TEXT_MESSAGE = '不得含控制字符';

function hasNoControlChars(value: string): boolean {
  return !CONTROL_CHAR_PATTERN.test(value);
}

const itemUrl = z
  .url({ protocol: /^https?$/ })
  .max(MAX_URL_LENGTH)
  .nullable();

const itemBase = {
  id: z.string().min(1).max(MAX_ID_LENGTH),
  title: z.string().min(1).max(MAX_TITLE_LENGTH).refine(hasNoControlChars, PLAIN_TEXT_MESSAGE),
  url: itemUrl,
};

export const RlProjectItemSchema = z.strictObject({
  ...itemBase,
  state: z.enum(RL_ITEM_STATES).nullable(),
  rawState: z.string().max(100).refine(hasNoControlChars, PLAIN_TEXT_MESSAGE).nullable(),
  deadline: RlDatetimeSchema.nullable(),
});

export const RlNoticeItemSchema = z.strictObject({
  ...itemBase,
  unread: z.boolean().nullable(),
});

const channelBase = {
  site: RlSiteSchema,
  account: RlAccountSchema,
  scope: z.enum(RL_SCOPES),
  checkedAt: RlDatetimeSchema,
  lastSuccessAt: RlDatetimeSchema.nullable(),
  status: z.enum(RL_CHECK_STATUSES),
  coverage: z.enum(RL_COVERAGES),
};

export const RlProjectsChannelSchema = z.strictObject({
  ...channelBase,
  channel: z.literal('projects'),
  items: z.array(RlProjectItemSchema).max(RL_MAX_ITEMS_PER_CHANNEL),
});

export const RlNoticesChannelSchema = z.strictObject({
  ...channelBase,
  channel: z.literal('notices'),
  items: z.array(RlNoticeItemSchema).max(RL_MAX_ITEMS_PER_CHANNEL),
});

const eventBase = {
  site: RlSiteSchema,
  account: RlAccountSchema,
  scope: z.enum(RL_SCOPES),
  eventId: z.string().min(1).max(MAX_EVENT_ID_LENGTH),
  kind: z.enum(RL_EVENT_KINDS),
  at: RlDatetimeSchema,
};

const projectsEvent = z.strictObject({
  ...eventBase,
  channel: z.literal('projects'),
  item: RlProjectItemSchema,
});

const noticesEvent = z.strictObject({
  ...eventBase,
  channel: z.literal('notices'),
  item: RlNoticeItemSchema,
});

export const RlEventSchema = z.discriminatedUnion('channel', [projectsEvent, noticesEvent]);

/** 仅 ok 且 complete 的检查可以替换基线（设计「数据与变化判定」） */
export function isCompleteSuccess(status: RlCheckStatus, coverage: RlCoverage): boolean {
  return status === 'ok' && coverage === 'complete';
}

// 栏目内一致性：成功的检查必然完整覆盖，且自身就是最近一次成功。
// 否则「失败后保留的旧条目」可能被误读成当前结果。
export function checkChannelConsistency(channel: RlChannel, ctx: z.RefinementCtx): void {
  if (channel.status !== 'ok') return;
  if (channel.coverage !== 'complete') {
    ctx.addIssue({ code: 'custom', path: ['coverage'], message: 'ok 的检查必须完整覆盖' });
  }
  if (channel.lastSuccessAt === null) {
    ctx.addIssue({ code: 'custom', path: ['lastSuccessAt'], message: 'ok 的检查必须有成功时间' });
  }
}

export const RlChannelSchema = z
  .discriminatedUnion('channel', [RlProjectsChannelSchema, RlNoticesChannelSchema])
  .superRefine(checkChannelConsistency);

export const RlSnapshotSchema = z
  .strictObject({
    schemaVersion: z.literal(RL_SCHEMA_VERSION),
    generatedAt: RlDatetimeSchema,
    historyFrom: RlDatetimeSchema,
    channels: z.array(RlChannelSchema).max(RL_MAX_CHANNELS),
    events: z.array(RlEventSchema).max(RL_MAX_EVENTS),
  })
  .superRefine(addSnapshotStructuralIssues);

export type RlProjectItem = z.infer<typeof RlProjectItemSchema>;
export type RlNoticeItem = z.infer<typeof RlNoticeItemSchema>;
export type RlChannel = z.infer<typeof RlChannelSchema>;
export type RlEvent = z.infer<typeof RlEventSchema>;
export type RlSnapshot = z.infer<typeof RlSnapshotSchema>;

// 快照内唯一性：栏目键（站点 × 账号 × 栏目 × 筛选范围）与事件 eventId 不重复。
function addSnapshotStructuralIssues(snapshot: RlSnapshot, ctx: z.RefinementCtx): void {
  const seenChannels = new Set<string>();
  for (const channel of snapshot.channels) {
    const key = [channel.site, channel.account, channel.channel, channel.scope].join('/');
    if (seenChannels.has(key)) {
      ctx.addIssue({ code: 'custom', path: ['channels'], message: '栏目重复' });
    }
    seenChannels.add(key);
  }
  const seenEvents = new Set<string>();
  for (const event of snapshot.events) {
    if (seenEvents.has(event.eventId)) {
      ctx.addIssue({ code: 'custom', path: ['events'], message: '事件 eventId 重复' });
    }
    seenEvents.add(event.eventId);
  }
}

/** 只读快照文件头部的版本号，用于区分 unsupported_version 与 invalid_snapshot */
export const RlSnapshotHeaderSchema = z.looseObject({ schemaVersion: z.unknown().optional() });
export type RlSnapshotHeader = z.infer<typeof RlSnapshotHeaderSchema>;
