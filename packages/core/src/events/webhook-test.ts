// 07-api.md §3.4：POST /settings/webhook-test。
// 立即向 WEBHOOK_URL 发送一条 system.test 事件（直接 POST，不写 outbox——
// 测试事件不属于业务变更，设计未覆盖，取最简单方案），返回响应状态码。
// 未配置 URL 时抛 WEBHOOK_NOT_CONFIGURED（400）；网络错误抛 WEBHOOK_DELIVERY_FAILED（502）。
import { AppError } from '../errors';
import { randomUUID } from 'node:crypto';

import { sign } from './signature';
import { WEBHOOK_TIMEOUT_MS } from './dispatcher';

export interface WebhookTestRequest {
  readonly url: string | null;
  readonly secret: string | null;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => Date;
}

export async function sendWebhookTest(deps: WebhookTestRequest): Promise<number> {
  if (deps.url === null) {
    throw new AppError('WEBHOOK_NOT_CONFIGURED', '未配置 WEBHOOK_URL，无法发送测试事件', {
      httpStatus: 400,
    });
  }
  const occurredAt = (deps.now ?? (() => new Date()))();
  const eventId = randomUUID();
  const body = JSON.stringify({
    eventId,
    eventType: 'system.test',
    occurredAt: occurredAt.toISOString(),
    data: {},
  });
  const timestamp = Math.floor(occurredAt.getTime() / 1000);
  const doFetch = deps.fetchImpl ?? globalThis.fetch;
  try {
    const response = await doFetch(deps.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-orderscout-event-id': eventId,
        'x-orderscout-timestamp': String(timestamp),
        'x-orderscout-signature': sign(deps.secret ?? '', timestamp, body),
      },
      body,
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    return response.status;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new AppError('WEBHOOK_DELIVERY_FAILED', `测试事件发送失败：${message}`, {
      httpStatus: 502,
    });
  }
}
