import { buildRlSnapshot, writeRlSnapshot, type Db, type RlExportWriteOutcome } from '@os/core';

// 10-rl-monitor.md「本机汇总」：`pnpm cli rl:export`——从数据库导出脱敏快照并原子写入。
// 快照总是从数据库当前状态重建；已有文件更新时拒绝覆盖。
export async function exportRlSnapshot(
  db: Db,
  options: { readonly now: Date; readonly filePath: string },
): Promise<RlExportWriteOutcome> {
  const snapshot = await buildRlSnapshot(db, { now: options.now });
  return writeRlSnapshot(options.filePath, snapshot);
}
