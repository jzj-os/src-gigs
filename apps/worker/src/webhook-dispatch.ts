// 07-api.md §4：Webhook 投递不走队列，worker 内 setInterval（默认 30 秒）调用一次
// dispatchWebhooks（03 §7）。依赖（url/secret/events/fetch）全部注入，便于测试。
import { createLogger, dispatchWebhooks, type Db } from '@os/core';

export const WEBHOOK_DISPATCH_INTERVAL_MS = 30 * 1000;

/** config.webhook.url；null 表示未配置 */
export interface WebhookDispatchDeps {
  readonly webhookUrl: string | null;
  /** config.webhook.secret */
  readonly secret: string | null;
  /** config.webhook.events */
  readonly events: readonly string[];
  readonly fetchImpl?: typeof fetch;
  readonly intervalMs?: number;
  readonly log?: ReturnType<typeof createLogger>;
}

export function startWebhookDispatch(db: Db, options: WebhookDispatchDeps): { stop: () => void } {
  const {
    webhookUrl,
    secret,
    events,
    fetchImpl,
    intervalMs = WEBHOOK_DISPATCH_INTERVAL_MS,
    log = createLogger('worker'),
  } = options;
  const run = (): Promise<void> =>
    dispatchWebhooks({
      db,
      webhookUrl,
      secret,
      events,
      fetchImpl,
    })
      .then((stats) => {
        const total = stats.delivered + stats.failed + stats.skipped + stats.dead;
        if (total > 0) {
          log.info({ ...stats }, 'Webhook 投递完成');
        }
      })
      .catch((error: unknown) => {
        log.error({ err: error }, 'Webhook 投递失败');
      });
  void run();
  const timer = setInterval(() => void run(), intervalMs);
  return {
    stop: () => {
      clearInterval(timer);
    },
  };
}
