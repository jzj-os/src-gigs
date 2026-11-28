import type { AnalysisPayload, Boss, CollectionPayload, MaintenancePayload } from '@os/core';
import { ANALYSIS_QUEUE, COLLECTION_QUEUE, MAINTENANCE_QUEUE, QUEUE_DEFINITIONS } from '@os/core';

// 各 handler 的具体实现随 T-11（分析）、T-12（采集）落地，T-05 先注册空实现。
export interface WorkerHandlers {
  collection(payload: CollectionPayload): Promise<void>;
  analysis(payload: AnalysisPayload): Promise<void>;
  maintenance(payload: MaintenancePayload): Promise<void>;
}

// pg-boss 12 运行时向 handler 传任务数组（与类型定义不一致，以安装版本为准），
// 这里统一归一后逐个转发。
export async function registerHandlers(boss: Boss, handlers: WorkerHandlers): Promise<void> {
  await boss.work(
    COLLECTION_QUEUE,
    { localConcurrency: QUEUE_DEFINITIONS.collection.localConcurrency },
    async (jobs) => {
      for (const job of Array.isArray(jobs) ? jobs : [jobs]) {
        await handlers.collection((job as { data: CollectionPayload }).data);
      }
    },
  );
  await boss.work(
    ANALYSIS_QUEUE,
    { localConcurrency: QUEUE_DEFINITIONS.analysis.localConcurrency },
    async (jobs) => {
      for (const job of Array.isArray(jobs) ? jobs : [jobs]) {
        await handlers.analysis((job as { data: AnalysisPayload }).data);
      }
    },
  );
  await boss.work(
    MAINTENANCE_QUEUE,
    { localConcurrency: QUEUE_DEFINITIONS.maintenance.localConcurrency },
    async (jobs) => {
      for (const job of Array.isArray(jobs) ? jobs : [jobs]) {
        await handlers.maintenance((job as { data: MaintenancePayload }).data);
      }
    },
  );
}
