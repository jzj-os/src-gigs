import { AppError, type Db } from '@os/core';
import { compareRlChannels, compareRlSites } from '@os/core/rl';

import { RL_CHANNEL_LABEL, briefRlTime } from './rl-report';
import {
  RL_SITES,
  RlAccountSchema,
  RlSiteSchema,
  shanghaiIso,
  type RlChannelName,
  type RlCheckStatus,
  type RlCoverage,
  RL_SITE_LABELS,
  type RlSite,
} from '@os/shared';

// 10-rl-monitor.md「平台清单与交付顺序」：账号绑定管理（`pnpm cli rl:account`）。
// 新增的账号默认启用、调度关闭；站点与别名在边界校验——别名同时用作浏览器
// profile 目录名，不允许路径字符。其他专家的账号只有获得授权后才应新增。

export interface RlAccountInput {
  readonly site: string;
  readonly account: string;
}

export interface RlAccountAdded {
  readonly created: boolean;
  readonly site: RlSite;
  readonly account: string;
}

export interface RlAccountChannel {
  readonly channel: RlChannelName;
  readonly status: RlCheckStatus;
  readonly coverage: RlCoverage;
  readonly lastAttemptAt: string;
  readonly lastSuccessAt: string | null;
}

export interface RlAccountRow {
  readonly site: RlSite;
  readonly account: string;
  readonly enabled: boolean;
  readonly scheduleEnabled: boolean;
  readonly pausedReason: string | null;
  /** 只含至少尝试过一次的栏目，先项目后通知 */
  readonly channels: readonly RlAccountChannel[];
}

interface ChannelStateLike {
  readonly channel: RlChannelName;
  readonly lastAttemptAt: Date | null;
  readonly lastStatus: RlCheckStatus | null;
  readonly lastCoverage: RlCoverage | null;
  readonly lastSuccessAt: Date | null;
}

function parseAccountInput(input: RlAccountInput): { site: RlSite; account: string } {
  const site = RlSiteSchema.safeParse(input.site);
  if (!site.success) {
    throw new AppError('VALIDATION_ERROR', `未知的平台代码，可选：${RL_SITES.join('、')}`);
  }
  const account = RlAccountSchema.safeParse(input.account);
  if (!account.success) {
    throw new AppError(
      'VALIDATION_ERROR',
      '账号别名只能是 1–32 位小写字母、数字、下划线或连字符，并以字母或数字开头',
    );
  }
  return { site: site.data, account: account.data };
}

/** 新增账号绑定；已存在时不改动任何设置（幂等） */
export async function addRlAccount(db: Db, input: RlAccountInput): Promise<RlAccountAdded> {
  const parsed = parseAccountInput(input);
  const existing = await db.rlAccount.findUnique({
    where: { site_account: parsed },
    select: { id: true },
  });
  if (existing !== null) return { created: false, ...parsed };
  await db.rlAccount.create({ data: { ...parsed, enabled: true, scheduleEnabled: false } });
  return { created: true, ...parsed };
}

function toChannel(state: ChannelStateLike): RlAccountChannel | null {
  const { lastAttemptAt, lastStatus, lastCoverage, lastSuccessAt } = state;
  if (lastAttemptAt === null || lastStatus === null || lastCoverage === null) return null;
  return {
    channel: state.channel,
    status: lastStatus,
    coverage: lastCoverage,
    lastAttemptAt: shanghaiIso(lastAttemptAt),
    lastSuccessAt: lastSuccessAt === null ? null : shanghaiIso(lastSuccessAt),
  };
}

/** 全部账号（含未启用），平台按交付顺序、同一平台按别名 */
export async function listRlAccounts(
  db: Db,
  filter: { readonly site?: string; readonly account?: string } = {},
): Promise<RlAccountRow[]> {
  const rows = await db.rlAccount.findMany({
    where: { site: filter.site, account: filter.account },
    include: { channelStates: true },
  });
  const accounts = rows.flatMap((row) => {
    const site = RlSiteSchema.safeParse(row.site);
    if (!site.success) return [];
    const channels = [...row.channelStates]
      .sort((a, b) => compareRlChannels(a.channel, b.channel))
      .map(toChannel)
      .filter((channel): channel is RlAccountChannel => channel !== null);
    return [
      {
        site: site.data,
        account: row.account,
        enabled: row.enabled,
        scheduleEnabled: row.scheduleEnabled,
        pausedReason: row.pausedReason,
        channels,
      },
    ];
  });
  return accounts.sort(
    (a, b) => compareRlSites(a.site, b.site) || a.account.localeCompare(b.account),
  );
}

/** 一个账号在 CLI 里的一行（平台 / 别名 / 开关 / 暂停）及其各栏目状态行 */
export function describeAccount(row: RlAccountRow): string[] {
  const flags = [
    row.enabled ? '已启用' : '未启用',
    row.scheduleEnabled ? '调度开' : '调度关',
    ...(row.pausedReason === null ? [] : [`已暂停：${row.pausedReason}`]),
  ].join('  ');
  return [
    `${RL_SITE_LABELS[row.site]}（${row.site}）/${row.account}  ${flags}`,
    ...row.channels.map(
      (channel) =>
        `  ${RL_CHANNEL_LABEL[channel.channel]}  ${channel.status}/${channel.coverage}` +
        `  检查 ${briefRlTime(channel.lastAttemptAt)}` +
        `  成功 ${channel.lastSuccessAt === null ? '从未' : briefRlTime(channel.lastSuccessAt)}`,
    ),
  ];
}
