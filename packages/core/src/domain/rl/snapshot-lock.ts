import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { AppError } from '../../errors';

// 快照文件的跨进程互斥锁。导出可能由 worker 和 CLI 两个进程同时触发，
// 「比较已有快照 → 写临时文件 → 改名」必须整体互斥，否则旧导出可能后到并覆盖新快照
// （进程内的串行化管不到另一个进程）。
// 用独占创建（wx）的锁文件实现：持锁期间文件存在，写完删除；进程异常退出留下的锁
// 超过 staleMs 视为过期并被下一个写入者打破。

export interface SnapshotLockOptions {
  /** 最多等多久（毫秒）；超时抛可重试的 RL_SNAPSHOT_LOCKED */
  readonly waitMs?: number;
  /** 锁文件多久没更新视为残留（毫秒） */
  readonly staleMs?: number;
  readonly pollMs?: number;
}

const DEFAULT_WAIT_MS = 5_000;
const DEFAULT_STALE_MS = 10_000;
const DEFAULT_POLL_MS = 25;
const LOCK_FILE_MODE = 0o600;

export function lockPathFor(filePath: string): string {
  return path.join(path.dirname(filePath), `.${path.basename(filePath)}.lock`);
}

function hasCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

async function isStale(lockPath: string, staleMs: number): Promise<boolean> {
  try {
    const stats = await fs.stat(lockPath);
    return Date.now() - stats.mtimeMs > staleMs;
  } catch {
    return false;
  }
}

async function acquire(
  lockPath: string,
  options: SnapshotLockOptions,
): Promise<() => Promise<void>> {
  const waitMs = options.waitMs ?? DEFAULT_WAIT_MS;
  const staleMs = options.staleMs ?? DEFAULT_STALE_MS;
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const handle = await fs.open(lockPath, 'wx', LOCK_FILE_MODE);
      return async () => {
        await handle.close();
        await fs.rm(lockPath, { force: true });
      };
    } catch (error) {
      if (!hasCode(error, 'EEXIST')) throw error;
      if (await isStale(lockPath, staleMs)) {
        await fs.rm(lockPath, { force: true });
        continue;
      }
      if (Date.now() >= deadline) {
        throw new AppError(
          'RL_SNAPSHOT_LOCKED',
          '快照正被其他进程写入，本次导出放弃（下次会从数据库重建）',
          {
            retryable: true,
          },
        );
      }
      await sleep(pollMs);
    }
  }
}

/** 持锁执行 critical；无论成功失败都释放锁（自己的锁才会被删除） */
export async function withSnapshotLock<T>(
  lockPath: string,
  options: SnapshotLockOptions,
  critical: () => Promise<T>,
): Promise<T> {
  const release = await acquire(lockPath, options);
  try {
    return await critical();
  } finally {
    await release();
  }
}
