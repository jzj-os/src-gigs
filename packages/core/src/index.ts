export { AppError, type AppErrorOptions } from './errors';
export { DEFAULT_WEBHOOK_EVENTS, loadConfig, type AppConfig } from './config';
export { createLogger, type LoggerOptions } from './logger';
export { createDb, type Db } from './db/client';
export * from './queue/definitions';
export { PG_BOSS_SCHEMA, createBoss, destroyBoss, enqueue, type Boss } from './queue';
export { scoreDevelopment, scoreAutomation, type ScoringInput } from './scoring';
export { SCORING_CODE_VERSION } from './scoring/version';

export {
  getOpportunityDetail,
  getOpportunityStatus,
  listOpportunities,
} from './db';
export { getDashboardCounts, startOfChinaDay } from './db';
export {
  changeStatus,
  createManualOpportunity,
  requestAnalysis,
  updateOpportunityFields,
  upsertExecution,
  type EditableFields,
  type ExecutionInput,
} from './domain/services';
export type { DomainCtx } from './domain/services/ctx';
export { readSettings, saveSettings, type Settings } from './domain/settings';
export { computeActual, type ActualResult } from './scoring/actual';
export type { OpportunityExecution } from './db';
