// pg-boss 传给 handler 的 JobWithMetadata 中与本任务相关的字段
export interface JobInfo {
  /** 本次是第几次重试（首次执行为 0） */
  readonly retryCount: number;
  /** 队列配置的最大重试次数 */
  readonly retryLimit: number;
}
