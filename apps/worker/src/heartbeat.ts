import type { Db } from '@os/core';

// 02-data-model.md：worker_heartbeats 单行表，id 固定为 'worker'
export const WORKER_HEARTBEAT_ID = 'worker';

export async function writeHeartbeat(db: Db, startedAt: Date, now: Date): Promise<void> {
  await db.workerHeartbeat.upsert({
    where: { id: WORKER_HEARTBEAT_ID },
    update: { beatAt: now },
    create: { id: WORKER_HEARTBEAT_ID, beatAt: now, startedAt },
  });
}

export const HEARTBEAT_INTERVAL_MS = 30_000;

export interface HeartbeatHandle {
  stop(): void;
}

export function startHeartbeat(
  db: Db,
  options: { intervalMs?: number; now?: () => Date } = {},
): HeartbeatHandle {
  const intervalMs = options.intervalMs ?? HEARTBEAT_INTERVAL_MS;
  const now = options.now ?? (() => new Date());
  const startedAt = now();
  void writeHeartbeat(db, startedAt, now());
  const timer = setInterval(() => {
    void writeHeartbeat(db, startedAt, now()).catch(() => undefined);
  }, intervalMs);
  return {
    stop(): void {
      clearInterval(timer);
    },
  };
}
