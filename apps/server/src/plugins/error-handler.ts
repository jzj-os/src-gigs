import type { FastifyError, FastifyInstance } from 'fastify';

import { AppError } from '@os/core';
import { apiError } from '@os/shared';

// 07-api.md §5：业务错误码 → HTTP 状态。worker 专属错误码不走这里。
const STATUS_TO_CODE: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'INVALID_TRANSITION',
  422: 'URL_NOT_COLLECTABLE',
  429: 'RATE_LIMITED',
};

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, req, reply) => {
    if (error instanceof AppError) {
      return reply
        .status(error.httpStatus)
        .send(apiError(error.code, error.message, error.details));
    }
    const err = error as FastifyError;
    const status = err.statusCode ?? 500;
    if (status >= 500) {
      req.log.error({ err }, 'unhandled error');
      return reply.status(status).send(apiError('INTERNAL_ERROR', '服务器内部错误'));
    }
    const code = STATUS_TO_CODE[status] ?? 'INTERNAL_ERROR';
    return reply.status(status).send(apiError(code, err.message, err.validation ?? undefined));
  });
}
