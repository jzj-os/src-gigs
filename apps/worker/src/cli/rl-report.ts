import type { RlChannelName, RlEventKind, RlItemState, RlQueryOk, RlQueryResult } from '@os/shared';
import { loadSnapshotFile, queryRlSnapshot } from '@os/core/rl';
import { RL_SITE_LABELS, stripUnsafeCharacters, type QueryRlInput } from '@os/shared';

// 10-rl-monitor.md：CLI 报告（纯格式化）。输入是已经脱敏的查询结果，这里只负责呈现：
// 先列各账号栏目的检查状态与当前条目，再列事件，失败与过期如实标出，不粉饰。

export const RL_CHANNEL_LABEL: Readonly<Record<RlChannelName, string>> = {
  projects: '项目',
  notices: '通知',
};

const STATE_LABEL: Readonly<Record<RlItemState, string>> = {
  open: '可接',
  full: '已满',
  upcoming: '待开放',
  restricted: '资格受限',
  closed: '已关闭',
  unknown: '状态未知',
};

const EVENT_LABEL: Readonly<Record<RlEventKind, string>> = {
  discovered: '新发现',
  now_open: '现可参与',
  reopened: '重新开放',
  reappeared: '再次出现',
  not_seen: '本轮未见',
  still_not_seen: '持续未见',
  deadline_moved_up: '截止提前',
  state_changed: '状态变化',
};

/** 2026-12-26T14:30:00+08:00 → 2026-12-26 14:30 */
export function briefRlTime(iso: string): string {
  return iso.slice(0, 16).replace('T', ' ');
}

// 外部文本进终端前先去掉不安全字符（换行、控制字符、终端转义序列）：
// 数据库里若有遗留，不能借它伪造报告行或操控终端
function terminalSafe(text: string): string {
  return stripUnsafeCharacters(text).replace(/\s+/g, ' ').trim();
}

function describeItem(item: RlQueryOk['channels'][number]['items'][number]): string {
  if ('unread' in item) {
    const unread = item.unread === null ? '' : item.unread ? '（未读）' : '（已读）';
    const link = item.url === null ? '' : `  ${terminalSafe(item.url)}`;
    return `    · ${terminalSafe(item.title)}${unread}${link}`;
  }
  const state = item.state === null ? '状态未知' : STATE_LABEL[item.state];
  const parts = [
    `${terminalSafe(item.title)}［${state}］${terminalSafe(item.rawState ?? '')}`,
    item.deadline === null ? '' : `截止 ${briefRlTime(item.deadline)}`,
    item.url === null ? '' : terminalSafe(item.url),
  ];
  return `    · ${parts.filter((part) => part !== '').join('  ')}`;
}

function describeChannel(channel: RlQueryOk['channels'][number]): string[] {
  const success = channel.lastSuccessAt === null ? '从未' : briefRlTime(channel.lastSuccessAt);
  // 只有确实保留着旧条目时才标「历史」；0 条的失败栏目无需标注
  const historical = channel.itemsHistorical && channel.items.length > 0 ? '（历史）' : '';
  const header =
    `  ${RL_CHANNEL_LABEL[channel.channel]}  ${channel.status}/${channel.coverage}` +
    `  检查 ${briefRlTime(channel.checkedAt)}  成功 ${success}  ${channel.items.length} 条${historical}`;
  return [header, ...channel.items.map(describeItem)];
}

function describeChannels(channels: RlQueryOk['channels']): string[] {
  if (channels.length === 0) return ['（快照里没有任何账号栏目）'];
  const lines: string[] = [];
  let currentOwner: string | null = null;
  for (const channel of channels) {
    const owner = `${channel.site}/${channel.account}`;
    if (owner !== currentOwner) {
      lines.push(`${RL_SITE_LABELS[channel.site]}/${channel.account}`);
      currentOwner = owner;
    }
    lines.push(...describeChannel(channel));
  }
  return lines;
}

function describeEvents(result: RlQueryOk): string[] {
  if (result.events.length === 0 || result.since === null) return [];
  return [
    `事件（自 ${briefRlTime(result.since)} 起）`,
    ...result.events.map(
      (event) =>
        `  ${briefRlTime(event.at)}  ${EVENT_LABEL[event.kind]}  ${RL_SITE_LABELS[event.site]}/${RL_CHANNEL_LABEL[event.channel]}  ${terminalSafe(event.item.title)}`,
    ),
  ];
}

export function formatRlReport(result: RlQueryResult): string {
  if (result.status !== 'ok') return `查询失败（${result.status}）：${result.message}`;
  const scope = result.site === null ? '' : ` · 仅 ${RL_SITE_LABELS[result.site]}`;
  return [
    `RL 监测快照 · 生成于 ${briefRlTime(result.generatedAt)} · 事件自 ${briefRlTime(result.historyFrom)} 起`,
    `视图 ${result.view}${scope}`,
    ...describeChannels(result.channels),
    ...describeEvents(result),
    ...result.warnings.map((warning) => `提示（${warning.code}）：${warning.message}`),
  ].join('\n');
}

/** 读取快照文件并查询、格式化；读不到或结构损坏时输出失败说明，不带出路径 */
export async function readRlReport(
  filePath: string,
  input: QueryRlInput,
  now: Date,
): Promise<string> {
  const loaded = await loadSnapshotFile(filePath);
  if (!loaded.ok) {
    return formatRlReport({ status: loaded.status, message: loaded.message, warnings: [] });
  }
  return formatRlReport(queryRlSnapshot(loaded.snapshot, input, now));
}
