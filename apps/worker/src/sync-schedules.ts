// 03-domain.md §7：来源 cron 同步。
// worker 每 5 分钟轮询 sources 表，与已注册 schedule 对比后增删。
//
// 偏离设计：03 §7 与任务说明要求"固定 schedule name（collection-schedule:<code>）"，
// 但安装的 pg-boss 12 中 schedule 名必须等于队列名（pgboss.schedule.name 外键指向
// pgboss.queue），任意名字会因外键失败。以安装版本为准（AGENTS.md §1.3），改用
// ScheduleOptions.key 承载来源维度：name=collection 队列名，key=collection-schedule:<code>，
// 对比与增删的语义与设计一致。
//
// 说明：pg-boss 12 的 schedule() 对 (name, key) 是 upsert，cron 变化直接重新调用即可。
import { COLLECTION_QUEUE, createLogger, type Boss, type Db } from '@os/core';
import { SourceConfigSchema } from '@os/shared';

export const SCHEDULE_KEY_PREFIX = 'collection-schedule/';

const DEFAULT_TZ = 'Asia/Shanghai';
export const SOURCE_SYNC_INTERVAL_MS = 5 * 60 * 1000;

interface DesiredSchedule {
  readonly sourceCode: string;
  readonly cron: string;
}

/** 满足调度条件的来源及其 cron（enabled + scheduleEnabled + 未暂停 + 列表入口/关键词非空） */
async function schedulableSources(db: Db): Promise<readonly DesiredSchedule[]> {
  const sources = await db.source.findMany({
    where: { enabled: true, scheduleEnabled: true, pausedReason: null },
    select: { code: true, config: true },
  });
  const desired: DesiredSchedule[] = [];
  for (const source of sources) {
    const parsed = SourceConfigSchema.safeParse(source.config);
    if (parsed.success === false) continue;
    const { listUrls, searchKeywords, scheduleCron } = parsed.data;
    // 纯关键词来源（boss_zhipin）listUrls 为空但搜索入口有效（2026-12-03）
    if (listUrls.length === 0 && (searchKeywords?.length ?? 0) === 0) continue;
    desired.push({ sourceCode: source.code, cron: scheduleCron });
  }
  return desired;
}

/**
 * 与已注册 schedule 对比后增删（幂等：cron 未变的不动）。
 * 返回本次注册与移除的数量。
 */
export async function syncSourceSchedules(
  boss: Boss,
  db: Db,
  tz: string = DEFAULT_TZ,
): Promise<{ registered: number; removed: number }> {
  const desired = await schedulableSources(db);
  const desiredKeys = new Set(desired.map((d) => `${SCHEDULE_KEY_PREFIX}${d.sourceCode}`));
  const existing = await boss.getSchedules(COLLECTION_QUEUE);

  let registered = 0;
  let removed = 0;
  for (const item of desired) {
    const key = `${SCHEDULE_KEY_PREFIX}${item.sourceCode}`;
    const current = existing.find((s) => s.key === key);
    if (current?.cron === item.cron) continue;
    await boss.schedule(
      COLLECTION_QUEUE,
      item.cron,
      { sourceCode: item.sourceCode, trigger: 'schedule' },
      { tz, key, singletonKey: `collection:${item.sourceCode}` },
    );
    registered += 1;
  }
  for (const schedule of existing) {
    const key = schedule.key ?? '';
    if (!key.startsWith(SCHEDULE_KEY_PREFIX)) continue;
    if (desiredKeys.has(key)) continue;
    await boss.unschedule(COLLECTION_QUEUE, key);
    removed += 1;
  }
  return { registered, removed };
}

export interface StartScheduleSyncOptions {
  readonly intervalMs?: number;
  readonly tz?: string;
  readonly log?: ReturnType<typeof createLogger>;
}

/**
 * 启动来源 cron 同步：启动立即执行一次，之后每 intervalMs 执行一次。
 * 返回 stop()；同步失败只记录日志，不影响下一次（03 §7：每 5 分钟重试）。
 */
export function startScheduleSync(
  boss: Boss,
  db: Db,
  options: StartScheduleSyncOptions = {},
): { stop: () => void } {
  const { intervalMs = SOURCE_SYNC_INTERVAL_MS, tz = DEFAULT_TZ } = options;
  const log = options.log ?? createLogger('worker');
  const run = (): Promise<void> =>
    syncSourceSchedules(boss, db, tz)
      .then((result) => {
        if (result.registered + result.removed > 0) {
          log.info({ ...result }, '来源 cron 同步完成');
        }
      })
      .catch((error: unknown) => {
        log.error({ err: error }, '来源 cron 同步失败');
      });
  void run();
  const timer = setInterval(() => void run(), intervalMs);
  return {
    stop: () => {
      clearInterval(timer);
    },
  };
}
