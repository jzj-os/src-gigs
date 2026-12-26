// `@os/core/rl`：RL 监测里不依赖数据库的纯函数与错误类型，单独成入口，
// 让只读 MCP（apps/mcp）不必加载 Prisma、pg-boss 与 LLM 客户端。
// 注意：这里不要导出依赖 db/ 或 generated/ 的模块。
export { AppError, type AppErrorOptions } from '../../errors';
export { safeRlUrl } from './redact';
export { queryRlSnapshot, RL_STALE_AFTER_MS } from './query';
export { defaultRlSnapshotPath, type RlSnapshotPathEnv } from './paths';
export {
  loadSnapshotFile,
  parseSnapshotText,
  RL_MAX_SNAPSHOT_BYTES,
  type SnapshotLoad,
} from './snapshot-source';
export { compareRlChannels, compareRlSites, RL_CHANNEL_ORDER } from './site-order';
