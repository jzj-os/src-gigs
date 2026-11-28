import { useState } from 'react';

import { useDashboard } from '../../api/dashboard';
import { useWebhookTest } from '../../api/settings';

// 事件类型标签（与 core DEFAULT_WEBHOOK_EVENTS 一致；订阅事件无 API 返回，
// 设计未覆盖：采用在 Web 端显示默认订阅事件，见提交说明）
const DEFAULT_EVENTS = ['opportunity.qualified', 'opportunity.expiring', 'collector.failed'];
const EVENT_LABELS: Record<string, string> = {
  'opportunity.qualified': '商机达标',
  'opportunity.expiring': '商机将过期',
  'collector.failed': '采集失败',
};

// 08-web.md §3.7：Webhook 区——是否已配置（只读）、订阅事件、发送测试事件
export function WebhookSection(): React.JSX.Element {
  const dashboard = useDashboard();
  const test = useWebhookTest();
  const [result, setResult] = useState<string | null>(null);

  const configured = dashboard.data ? !dashboard.data.alerts.webhookNotConfigured : null;

  function sendTest(): void {
    setResult(null);
    test.mutate(undefined, {
      onSuccess: (data) => setResult(`已发送，Webhook 返回状态码 ${data.statusCode}`),
      onError: (err) => setResult(`发送失败：${err.message}`),
    });
  }

  return (
    <div className="space-y-3 rounded-lg border border-neutral-200 bg-white p-4">
      <h2 className="text-base font-semibold">Webhook 通知</h2>
      <p className="text-sm text-neutral-600">
        {configured === null
          ? '加载中…'
          : configured
            ? '已配置（URL 在环境变量 WEBHOOK_URL 中设置）'
            : '未配置。在环境变量 WEBHOOK_URL 中设置后重启生效。'}
      </p>
      <div className="space-y-1">
        <h3 className="text-sm font-medium text-neutral-600">订阅的事件类型</h3>
        <ul className="list-inside list-disc text-sm text-neutral-600">
          {DEFAULT_EVENTS.map((event) => (
            <li key={event}>{EVENT_LABELS[event] ?? event}</li>
          ))}
        </ul>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={sendTest}
          disabled={test.isPending}
          className="rounded border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50"
        >
          发送测试事件
        </button>
        {result !== null && <span className="text-sm text-neutral-600">{result}</span>}
      </div>
    </div>
  );
}
