import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  RL_SCHEMA_VERSION,
  RlSnapshotHeaderSchema,
  RlSnapshotSchema,
  type RlSnapshot,
} from '@os/shared';

import { fitRlSnapshot } from './snapshot-fit';
import { lockPathFor, withSnapshotLock, type SnapshotLockOptions } from './snapshot-lock';

// 10-rl-monitor.md「本机汇总」：每批结束从数据库导出脱敏快照，原子替换目标文件。
// - 先写临时文件再改名：写入失败时上一次成功的快照保持不变，下一批从数据库重建
// - 已有快照比本次导出更新时拒绝覆盖（旧批次不得覆盖新状态）；比较与改名整体持跨进程锁
// - 写出前按读取端的体积上限裁剪，保证写出的文件一定读得回来
// 导出只读数据库、不投递提醒。

export type { RlBuildOptions } from './snapshot-build';
export { buildRlSnapshot } from './snapshot-build';

export type RlExportWriteOutcome = 'written' | 'skipped_older';

export interface RlWriteOptions {
  /** 序列化后的字节上限，默认与只读 MCP 的读取上限相同 */
  readonly maxBytes?: number;
  readonly lock?: SnapshotLockOptions;
}

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
// 已有快照比本次导出晚出这么久，只可能是时钟异常：不信任它的时间戳，按损坏文件处理
const MAX_PLAUSIBLE_AHEAD_MS = 24 * 60 * 60 * 1000;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * 已有文件是否比本次导出更新。只相信一份完整合法的快照给出的时间——
 * 损坏的文件、被篡改的远未来时间戳一律从数据库重建覆盖；
 * 版本号不是本工具认识的（比如更新版本的程序写出的），不覆盖。
 */
async function isOutdated(filePath: string, snapshot: RlSnapshot): Promise<boolean> {
  let text: string;
  try {
    text = await fs.readFile(filePath, 'utf8');
  } catch {
    return false;
  }
  const raw = parseJson(text);
  const header = RlSnapshotHeaderSchema.safeParse(raw);
  if (header.success && typeof header.data.schemaVersion === 'number') {
    if (header.data.schemaVersion !== RL_SCHEMA_VERSION) return true;
  }
  const existing = RlSnapshotSchema.safeParse(raw);
  if (!existing.success) return false;
  const aheadMs =
    new Date(existing.data.generatedAt).getTime() - new Date(snapshot.generatedAt).getTime();
  return aheadMs > 0 && aheadMs <= MAX_PLAUSIBLE_AHEAD_MS;
}

async function writeSerialized(
  filePath: string,
  snapshot: RlSnapshot,
  options: RlWriteOptions,
): Promise<RlExportWriteOutcome> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true, mode: DIR_MODE });
  return withSnapshotLock(lockPathFor(filePath), options.lock ?? {}, async () => {
    if (await isOutdated(filePath, snapshot)) return 'skipped_older';
    const { payload } = fitRlSnapshot(snapshot, options.maxBytes);
    const tempPath = path.join(
      dir,
      `.${path.basename(filePath)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`,
    );
    try {
      await fs.writeFile(tempPath, payload, { mode: FILE_MODE });
      await fs.rename(tempPath, filePath);
      return 'written';
    } finally {
      // 改名成功后临时文件已不存在；失败时清掉残留
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
    }
  });
}

// 进程内再串行化一次：锁已经保证跨进程互斥，这里避免同进程的多次导出互相排队抢占
let writeChain: Promise<unknown> = Promise.resolve();

export function writeRlSnapshot(
  filePath: string,
  snapshot: RlSnapshot,
  options: RlWriteOptions = {},
): Promise<RlExportWriteOutcome> {
  const run = writeChain.then(
    () => writeSerialized(filePath, snapshot, options),
    () => writeSerialized(filePath, snapshot, options),
  );
  writeChain = run.catch(() => undefined);
  return run;
}
