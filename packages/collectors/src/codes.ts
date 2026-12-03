// 06-collector.md：采集相关错误码。
// 06 §2.3 的五个安全检测错误码定义在 browser/guards.ts；
// 这里是解析与流程层使用的错误码。
export const PAGE_STRUCTURE_CHANGED = 'PAGE_STRUCTURE_CHANGED';
export const PAGE_LIMIT_REACHED = 'PAGE_LIMIT_REACHED';
/** CDP 搭车模式：调试浏览器未运行（可重试，先启动浏览器） */
export const BROWSER_NOT_RUNNING = 'BROWSER_NOT_RUNNING';

/** 06 §6：不可重试、需要暂停来源的错误码（顺序即设计文档表格顺序） */
export const PAUSING_ERROR_CODES = [
  'SESSION_EXPIRED',
  'CHALLENGE_DETECTED',
  'ACCESS_RESTRICTED',
  'UNEXPECTED_REDIRECT',
  'PAGE_STRUCTURE_CHANGED',
] as const;

export type PausingErrorCode = (typeof PAUSING_ERROR_CODES)[number];
