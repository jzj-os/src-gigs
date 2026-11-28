import type { Db } from './client';

// 06-collector.md §4.3d：列表项去重——已存在且 lastSeenAt 在 24 小时内的
// 项跳过详情抓取，只更新 lastSeenAt。
export interface RecentItemRow {
  readonly externalId: string;
  readonly lastSeenAt: Date;
}

export async function findRecentItems(
  db: Db,
  sourceId: string,
  externalIds: readonly string[],
  since: Date,
): Promise<RecentItemRow[]> {
  if (externalIds.length === 0) {
    return [];
  }
  const rows = await db.opportunity.findMany({
    where: {
      sourceId,
      sourceExternalId: { in: [...externalIds] },
      lastSeenAt: { gte: since },
    },
    select: { sourceExternalId: true, lastSeenAt: true },
  });
  return rows
    .filter((row) => row.sourceExternalId !== null)
    .map((row) => ({
      externalId: row.sourceExternalId ?? '',
      lastSeenAt: row.lastSeenAt,
    }));
}

export async function touchOpportunitiesLastSeen(
  db: Db,
  sourceId: string,
  externalIds: readonly string[],
  now: Date,
): Promise<number> {
  if (externalIds.length === 0) {
    return 0;
  }
  const result = await db.opportunity.updateMany({
    where: { sourceId, sourceExternalId: { in: [...externalIds] } },
    data: { lastSeenAt: now },
  });
  return result.count;
}
