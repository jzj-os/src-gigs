import { appendEvent } from '../events/outbox';
import type { Db } from '../db/client';
import type { SessionStatus } from '../generated/enums';

// 06-collector.md §6：失败与暂停。
// 暂停 = 设置 paused_reason，并在同一事务中写 collector.failed 事件。
// 可重试错误 consecutive_failures++，达到 3 次时暂停"连续失败 3 次"。
export type PauseCode =
  | 'SESSION_EXPIRED'
  | 'CHALLENGE_DETECTED'
  | 'ACCESS_RESTRICTED'
  | 'UNEXPECTED_REDIRECT'
  | 'PAGE_STRUCTURE_CHANGED';

export const PAUSE_REASON_BY_CODE: Readonly<Record<PauseCode, (message?: string) => string>> = {
  SESSION_EXPIRED: () => '登录已失效',
  CHALLENGE_DETECTED: () => '出现验证页面',
  // 06 §6：访问受限（HTTP xxx）——状态码在 guard 的 message 里
  ACCESS_RESTRICTED: (message) => message ?? '',
  UNEXPECTED_REDIRECT: () => '跳转到非预期域名',
  PAGE_STRUCTURE_CHANGED: () => '页面结构变化，需更新解析器',
};

// 06 §6：暂停时需要同步更新的 sessionStatus
const SESSION_STATUS_BY_PAUSE_CODE: Readonly<Partial<Record<PauseCode, SessionStatus>>> = {
  SESSION_EXPIRED: 'logged_out',
  CHALLENGE_DETECTED: 'challenge',
};

const CONSECUTIVE_FAILURE_PAUSE_THRESHOLD = 3;
const THREE_STRIKES_TEXT = '连续失败 3 次';

export interface CollectionFailureInput {
  readonly errorCode: string;
  readonly message: string;
  readonly retryable: boolean;
}

export async function recordCollectionFailure(
  db: Db,
  sourceCode: string,
  input: CollectionFailureInput,
): Promise<void> {
  // SOURCE_IN_USE 是并发触发互斥锁冲突（定时与手动/重试撞车），不是来源
  // 故障：不计数、不暂停、不写事件，下一轮触发自然恢复
  if (input.errorCode === 'SOURCE_IN_USE') {
    return;
  }
  const source = await db.source.findUnique({ where: { code: sourceCode } });
  if (source === null) {
    return;
  }
  if (input.retryable) {
    await handleRetryableFailure(db, sourceCode, source.id, source.consecutiveFailures, input);
    return;
  }
  await pauseSource(db, source.id, sourceCode, {
    errorCode: input.errorCode,
    message: pauseReasonFor(input.errorCode, input.message),
    sessionStatus: SESSION_STATUS_BY_PAUSE_CODE[input.errorCode as PauseCode] ?? null,
  });
}

// 可重试：计数 +1；达到 3 次暂停并写事件
async function handleRetryableFailure(
  db: Db,
  sourceCode: string,
  sourceId: string,
  currentFailures: number,
  input: CollectionFailureInput,
): Promise<void> {
  const failures = currentFailures + 1;
  if (failures >= CONSECUTIVE_FAILURE_PAUSE_THRESHOLD) {
    await pauseSource(db, sourceId, sourceCode, {
      errorCode: input.errorCode,
      message: THREE_STRIKES_TEXT,
      sessionStatus: null,
    });
    return;
  }
  await db.source.update({
    where: { id: sourceId },
    data: { consecutiveFailures: failures },
  });
}

// 暂停：paused_reason + 同一事务写 collector.failed 事件（06 §6）
async function pauseSource(
  db: Db,
  sourceId: string,
  sourceCode: string,
  input: { errorCode: string; message: string; sessionStatus: SessionStatus | null },
): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.source.update({
      where: { id: sourceId },
      data: {
        pausedReason: input.message,
        consecutiveFailures: 0,
        ...(input.sessionStatus === null ? {} : { sessionStatus: input.sessionStatus }),
      },
    });
    await appendEvent(tx, 'collector.failed', sourceId, {
      sourceCode,
      errorCode: input.errorCode,
      message: input.message,
    });
  });
}

// 06 §4.5：成功时重置连续失败并记录 last_collected_at
export async function recordCollectionSuccess(
  db: Db,
  sourceCode: string,
  now: Date,
): Promise<void> {
  await db.source.updateMany({
    where: { code: sourceCode },
    data: { consecutiveFailures: 0, lastCollectedAt: now },
  });
}

// 06 §7：source:login 成功后清除暂停并标记已登录。
// T-18 resume 接口复用此函数，故同时重置连续失败计数。
export async function clearSourcePause(db: Db, sourceCode: string): Promise<void> {
  await db.source.updateMany({
    where: { code: sourceCode },
    data: { pausedReason: null, consecutiveFailures: 0, sessionStatus: 'logged_in' },
  });
}

function pauseReasonFor(errorCode: string, message: string): string {
  const reasonFn = PAUSE_REASON_BY_CODE[errorCode as PauseCode];
  return reasonFn === undefined ? message : reasonFn(message);
}
