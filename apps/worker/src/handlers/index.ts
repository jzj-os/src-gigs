import type {
  AnalysisPayload,
  Boss,
  CollectionPayload,
  MaintenancePayload,
  RlMonitorPayload,
} from '@os/core';
import {
  ANALYSIS_QUEUE,
  COLLECTION_QUEUE,
  MAINTENANCE_QUEUE,
  QUEUE_DEFINITIONS,
  RL_MONITOR_QUEUE,
} from '@os/core';

import type { JobInfo } from './job-info';

// 分析 handler 需要 job 元数据（03 §5.2：最后一次重试失败置 failed），
// 采集与维护 handler 只需 payload。
export interface WorkerHandlers {
  collection(payload: CollectionPayload): Promise<void>;
  analysis(payload: AnalysisPayload, job: JobInfo): Promise<void>;
  maintenance(payload: MaintenancePayload): Promise<void>;
  /** 10-rl-monitor.md：RL 监测。未提供时不注册该队列（旧行为不变） */
  rlMonitor?(payload: RlMonitorPayload): Promise<void>;
}

type JobWithMetadata = { data: unknown; retryCount: number; retryLimit: number };

// pg-boss 12 运行时向 handler 传任务数组（与类型定义不一致，以安装版本为准），
// 这里统一归一后逐个转发。
export async function registerHandlers(boss: Boss, handlers: WorkerHandlers): Promise<void> {
  await boss.work(
    COLLECTION_QUEUE,
    { localConcurrency: QUEUE_DEFINITIONS.collection.localConcurrency },
    async (jobs) => {
      for (const job of asArray(jobs)) {
        await handlers.collection(job.data as CollectionPayload);
      }
    },
  );
  await boss.work(
    ANALYSIS_QUEUE,
    { localConcurrency: QUEUE_DEFINITIONS.analysis.localConcurrency },
    async (jobs) => {
      for (const job of asArray(jobs)) {
        await handlers.analysis(job.data as AnalysisPayload, {
          retryCount: job.retryCount,
          // 安装的 pg-boss 12 运行时传的 Job 不带 retryLimit，回退到队列定义（03 §7：3 次）
          retryLimit:
            typeof job.retryLimit === 'number'
              ? job.retryLimit
              : QUEUE_DEFINITIONS.analysis.queueOptions.retryLimit,
        });
      }
    },
  );
  await boss.work(
    MAINTENANCE_QUEUE,
    { localConcurrency: QUEUE_DEFINITIONS.maintenance.localConcurrency },
    async (jobs) => {
      for (const job of asArray(jobs)) {
        await handlers.maintenance(job.data as MaintenancePayload);
      }
    },
  );
  const rlMonitor = handlers.rlMonitor;
  if (rlMonitor !== undefined) {
    await boss.work(
      RL_MONITOR_QUEUE,
      { localConcurrency: QUEUE_DEFINITIONS.rlMonitor.localConcurrency },
      async (jobs) => {
        for (const job of asArray(jobs)) {
          await rlMonitor(job.data as RlMonitorPayload);
        }
      },
    );
  }
}

function asArray(jobs: unknown): JobWithMetadata[] {
  return Array.isArray(jobs) ? (jobs as JobWithMetadata[]) : [jobs as JobWithMetadata];
}
