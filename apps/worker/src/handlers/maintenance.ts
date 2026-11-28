import type { Db, DomainCtx, MaintenancePayload } from '@os/core';
import type { createLogger } from '@os/core';
import {
  appendExpiringEvents,
  applyDataRetention,
  expireOverdueOpportunities,
  rescoreAllScores,
} from '@os/core';

// 03-domain.md §7：maintenance 任务分发。
// hourly：自动过期 + opportunity.expiring（03 §1.4 / §6）
// daily：数据保留（02 §5）
// rescore_all：按当前设置重算评分（03 §5.3）

export interface MaintenanceHandlerDeps {
  readonly db: Db;
  readonly log: ReturnType<typeof createLogger>;
  /** config.rawRetentionDays */
  readonly rawRetentionDays: number;
  readonly now?: () => Date;
}

export type MaintenanceHandler = (payload: MaintenancePayload) => Promise<void>;

export function createMaintenanceHandler(deps: MaintenanceHandlerDeps): MaintenanceHandler {
  return async (payload) => {
    const now = deps.now ?? (() => new Date());
    // maintenance 均以 system 身份执行（03 §1.4）
    const ctx: DomainCtx = { db: deps.db, boss: null, actor: 'system', now };
    switch (payload.task) {
      case 'hourly': {
        const expired = await expireOverdueOpportunities(ctx);
        const expiring = await appendExpiringEvents(ctx);
        deps.log.info({ task: 'hourly', expired, expiring }, 'maintenance hourly 完成');
        return;
      }
      case 'daily': {
        const result = await applyDataRetention(deps.db, {
          now: now(),
          rawRetentionDays: deps.rawRetentionDays,
        });
        deps.log.info({ task: 'daily', ...result }, 'maintenance daily 完成');
        return;
      }
      case 'rescore_all': {
        const count = await rescoreAllScores(deps.db);
        deps.log.info({ task: 'rescore_all', rescored: count }, 'maintenance rescore_all 完成');
        return;
      }
    }
  };
}
