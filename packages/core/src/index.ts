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
  getOpportunitySummary,
  listAnalyses,
  listCollectionTasks,
  listOpportunities,
  opportunityFunnelStats,
  listOutboxEvents,
  retryOutboxEvent,
  TASK_LIST_PAGE_SIZE,
  type OpportunitySummary,
} from './db';
export {
  getDashboardCounts,
  getDashboardAlerts,
  getDashboardSources,
  getAnalytics,
  summarizeAnalytics,
  listSourcesWithTasks,
  startOfChinaDay,
  updateSourceFields,
  type AnalyticsOpportunityRow,
  type AnalyticsResult,
  type DashboardSource,
  type SourceWithTasks,
} from './db';
export {
  changeStatus,
  createManualOpportunity,
  requestAnalysis,
  requestSourceCollect,
  resumeSource,
  updateOpportunityFields,
  upsertExecution,
  expireOverdueOpportunities,
  appendExpiringEvents,
  rescoreAllScores,
  type EditableFields,
  type ExecutionInput,
} from './domain/services';
export type { DomainCtx } from './domain/services/ctx';
export { readSettings, saveSettings, type Settings } from './domain/settings';
// 06-collector.md §3：Adapter 的 normalize() 使用 core 的标准化函数
export {
  cleanText,
  normalizeTags,
  parseBudget,
  parseChineseDate,
  parseDuration,
} from './domain/normalize';
export { ingestCollected, type IngestStats } from './domain/ingest';
export {
  clearSourcePause,
  recordCollectionFailure,
  recordCollectionSuccess,
  PAUSE_REASON_BY_CODE,
} from './domain/collection-state';
export {
  findAllExternalIds,
  findRecentItems,
  touchOpportunitiesLastSeen,
} from './db/collected-items';
export { applyDataRetention, type RetentionResult } from './db/retention';
export { computeActual, type ActualResult } from './scoring/actual';
export type { OpportunityExecution } from './db';
export {
  createScoutAgent,
  type AnalysisContext,
  type ScoutAgentConfig,
  type ScoutAgentService,
} from './agent';
export { createPiLlmClient, type LlmClient, type LlmConfig } from './agent/llm-client';
export { extractJson } from './agent/json-extract';
export { promptHash } from './agent/run-structured';
export type { AgentRun, RunMeta } from './agent/run-structured';
export { buildUserPrompt } from './agent/prompt-builder';
export type { LoadedSkill, SkillId } from './agent/skills-loader';
export type { Opportunity, Prisma } from './generated/client';
export { prefilter, type PrefilterResult } from './domain/prefilter';
export { appendEvent } from './events/outbox';
export {
  dispatchWebhooks,
  retryDelayMs,
  WEBHOOK_BATCH_SIZE,
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_TIMEOUT_MS,
  WEBHOOK_RETRY_MAX_DELAY_MS,
  type DispatchRequest,
  type DispatchStats,
} from './events/dispatcher';
export { sign, verify, SIGNATURE_TOLERANCE_SECONDS, type VerifyHeaders } from './events/signature';
export { sendWebhookTest, type WebhookTestRequest } from './events/webhook-test';

// 10-rl-monitor.md：RL 专家平台监测——采集批次入库、快照导出、数据保留。
// 不依赖数据库的纯查询见 @os/core/rl（只读 MCP 使用）。
export { ingestRlBatch, type RlIngestOutcome, type RlIngestResult } from './domain/rl/ingest';
export {
  buildRlSnapshot,
  writeRlSnapshot,
  type RlExportWriteOutcome,
} from './domain/rl/export';
export {
  applyRlRetention,
  RL_CHECK_LOG_RETENTION_DAYS,
  RL_EVENT_RETENTION_DAYS,
  type RlRetentionResult,
} from './domain/rl/retention';
export { identityDigest, verifyIdentity, type IdentityVerdict } from './domain/rl/identity';
export { itemIdentity, type RlItemIdentity, type RlKeyKind } from './domain/rl/item-key';
export { safeRlUrl } from './domain/rl/redact';
