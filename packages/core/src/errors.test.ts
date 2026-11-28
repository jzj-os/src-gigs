import { describe, expect, it } from 'vitest';

import { AppError } from './errors';

describe('AppError', () => {
  it('携带错误码、信息、HTTP 状态与可重试标记', () => {
    const error = new AppError('SOURCE_PAUSED', '来源已暂停', {
      httpStatus: 409,
      retryable: false,
    });

    expect(error.code).toBe('SOURCE_PAUSED');
    expect(error.message).toBe('来源已暂停');
    expect(error.httpStatus).toBe(409);
    expect(error.retryable).toBe(false);
    expect(error).toBeInstanceOf(Error);
  });

  it('默认 httpStatus 为 500、retryable 为 false', () => {
    const error = new AppError('INTERNAL_ERROR', '出错了');

    expect(error.httpStatus).toBe(500);
    expect(error.retryable).toBe(false);
  });

  it('可携带 details 附加信息', () => {
    const details = { sourceCode: 'zbj' };
    const error = new AppError('SOURCE_PAUSED', '来源已暂停', { details });

    expect(error.details).toEqual(details);
  });
});
