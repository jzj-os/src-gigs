// 01-architecture.md §5：业务错误类型
export interface AppErrorOptions {
  httpStatus?: number;
  retryable?: boolean;
  details?: unknown;
}

export class AppError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly retryable: boolean;
  readonly details?: unknown;

  constructor(code: string, message: string, options: AppErrorOptions = {}) {
    super(message);
    this.code = code;
    this.name = 'AppError';
    this.httpStatus = options.httpStatus ?? 500;
    this.retryable = options.retryable ?? false;
    this.details = options.details;
  }
}
