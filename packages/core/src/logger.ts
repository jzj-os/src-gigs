import type { Writable } from 'node:stream';

import { pino } from 'pino';

// 01-architecture.md §5：敏感字段 redact。
// pino 的 `*.x` 只匹配嵌套一层，顶层字段需另加裸路径。
const REDACT_PATHS = [
  'password',
  '*.password',
  'cookie',
  '*.cookie',
  'token',
  '*.token',
  'apiKey',
  '*.apiKey',
  'headers.cookie',
  'headers.authorization',
] as const;

export interface LoggerOptions {
  readonly level?: string;
  readonly destination?: Writable;
}

export function createLogger(service: string, options: LoggerOptions = {}) {
  return pino(
    {
      level: options.level ?? 'info',
      redact: { paths: [...REDACT_PATHS], censor: '[Redacted]' },
      base: { service },
    },
    options.destination,
  );
}
