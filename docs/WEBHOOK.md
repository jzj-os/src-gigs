# Webhook 事件推送

Order Scout 通过 Webhook 把领域事件实时推送到外部系统（如 OpenClaw）。配置项：

| 环境变量 | 说明 |
| --- | --- |
| `WEBHOOK_URL` | 接收方 URL。只允许 `https://`，或 `http://127.0.0.1`、`http://localhost`（本机联调用） |
| `WEBHOOK_SECRET` | 签名密钥。`WEBHOOK_URL` 已配置时必填 |
| `WEBHOOK_EVENTS` | 订阅的事件类型，逗号分隔。默认订阅下面列表中的 3 个"会提醒你"的事件 |

未配置 `WEBHOOK_URL` 时：outbox 中的 pending 事件在 worker 下一轮投递时全部置为
`skipped`；设置页的"发送测试事件"返回 400。

## 事件列表

| eventType | 触发时机 | data 字段 |
| --- | --- | --- |
| `opportunity.created` | 新商机入库且未被预筛排除 | `opportunityId`, `sourceCode`, `title`, `budgetText`, `url` |
| `opportunity.analyzed` | 分析成功 | `opportunityId`, `category`, `score`, `recommendation`, `hourlyCents`, `summary` |
| `opportunity.qualified` | 分析成功且分数达到阈值（每个商机最多一次） | 同 `opportunity.analyzed` |
| `opportunity.expiring` | 商机 24 小时内截止且分数达到阈值（每个商机最多一次） | `opportunityId`, `title`, `deadlineAt`, `score` |
| `collector.failed` | 来源被自动暂停 | `sourceCode`, `errorCode`, `message` |

另有 `system.test`：由设置页"发送测试事件"（`POST /settings/webhook-test`）触发，
`data` 为空对象，用于验证接收方连通性与验签配置。

`data` 中不包含完整描述、详情正文和任何凭证；`summary` 截断到 200 字。

## 请求格式

worker 每 30 秒投递一次（最多 20 条/轮），每条事件一个 POST：

```http
POST {WEBHOOK_URL}
Content-Type: application/json
X-OrderScout-Event-Id: 0193…（UUIDv7，即事件的 eventId）
X-OrderScout-Timestamp: 1764499200（Unix 秒）
X-OrderScout-Signature: v1=<hex(hmac_sha256(WEBHOOK_SECRET, `${timestamp}.${rawBody}`))>

{ "eventId": "…", "eventType": "opportunity.qualified", "occurredAt": "2026-11-28T12:00:00.000Z", "data": { } }
```

`rawBody` 是请求体原文（未做任何格式化）。签名串为 `${timestamp}.${rawBody}`。

## 接收方校验规则

1. **验签**：用 `WEBHOOK_SECRET` 重算签名，与 `X-OrderScout-Signature` 做常量时间比较。
2. **时间窗口**：`X-OrderScout-Timestamp` 与当前时间相差不超过 **300 秒**，超出视为重放，拒绝。
3. **幂等**：按 `X-OrderScout-Event-Id`（即 body 中的 `eventId`）去重，收到重复事件直接返回 200。

### Node.js 验签示例

```javascript
import { createHmac, timingSafeEqual } from 'node:crypto';

const SECRET = process.env.WEBHOOK_SECRET;
const TOLERANCE_SECONDS = 300;
const seenEventIds = new Set(); // 生产环境请改为带过期时间的存储

function isValidTimestamp(headerValue, now = Date.now()) {
  const timestamp = Number(headerValue);
  if (!Number.isInteger(timestamp) || timestamp < 0) return false;
  return Math.abs(Math.floor(now / 1000) - timestamp) <= TOLERANCE_SECONDS;
}

function isValidSignature(secret, timestamp, rawBody, signatureHeader) {
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  const received = signatureHeader.startsWith('v1=') ? signatureHeader.slice(3) : '';
  // 常量时间比较，长度不同直接不等
  return (
    received.length === expected.length &&
    timingSafeEqual(Buffer.from(received, 'utf8'), Buffer.from(expected, 'utf8'))
  );
}

export function handleWebhook(req, res, rawBody) {
  const eventId = req.headers['x-orderscout-event-id'];
  const timestamp = req.headers['x-orderscout-timestamp'];
  const signature = req.headers['x-orderscout-signature'];

  if (!isValidTimestamp(timestamp)) {
    return res.status(400).json({ error: 'timestamp outside tolerance window' });
  }
  if (!isValidSignature(SECRET, timestamp, rawBody, signature)) {
    return res.status(401).json({ error: 'invalid signature' });
  }
  if (seenEventIds.has(eventId)) {
    return res.status(200).json({ deduplicated: true }); // 幂等：重复事件直接确认
  }
  seenEventIds.add(eventId);

  const event = JSON.parse(rawBody); // { eventId, eventType, occurredAt, data }
  // … 按 event.eventType 分发处理 …

  // 收到即确认。处理失败也不要非 2xx：Order Scout 重试的是"未送达"，
  // 非 2xx 会让事件进入重试队列，重复处理应由上面的幂等逻辑兜底。
  return res.status(200).json({ ok: true });
}
```

## 投递与重试

- 每轮按 `occurred_at` 升序取 `pending` 或 `failed` 且到期（`next_retry_at` 为空或不晚于
  当前时间）的事件，最多 **20 条**；投递超时 **10 秒**。
- **2xx**：标记 `sent`。
- **其他（非 2xx、超时、网络错误）**：`attempts` 加一。
  - `attempts >= 8`：标记 **`dead`**，不再自动重试（可在任务中心"通知"页手动重试）。
  - 否则标记 `failed`，`next_retry_at = now + min(2^attempts 分钟, 6 小时)`。
    即第 1 次失败后 2 分钟，之后 4、8、16、32、64、128 分钟，封顶 6 小时。
- 未订阅的事件类型（不在 `WEBHOOK_EVENTS` 中）直接标记 `skipped`，不发起请求。
- `WEBHOOK_URL` 未配置时，`pending` 事件全部标记 `skipped`。
- `sent/skipped/dead` 的事件在 30 天后被数据保留任务清理（02-data-model.md §5）。
