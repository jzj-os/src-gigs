# 07 API 设计

代码位置：`apps/server/src/routes/`。请求和响应的 Zod schema 定义在 `packages/shared/src/api/`，前端复用。

## 1. 约定

- 前缀 `/api/v1`，JSON，字段名 camelCase，时间 ISO 8601 UTC，金额字段以 `Cents` 结尾（整数，分）。
- 响应信封：

```typescript
type ApiSuccess<T> = { success: true; data: T; meta?: { total: number; page: number; pageSize: number } };
type ApiError      = { success: false; error: { code: string; message: string; details?: unknown } };
```

- 分页：`?page=1&pageSize=20`，`pageSize` 最大 100。
- 每个路由用 `fastify-type-provider-zod` 声明入参 schema，校验失败返回 400 `VALIDATION_ERROR`，`details` 为 zod issues。
- 路由处理函数只做三件事：解析入参、调用领域服务或查询函数、返回结果。

## 2. 安全与认证

| 项 | 规则 |
| --- | --- |
| 监听 | 固定 `127.0.0.1` |
| Web 登录 | `POST /auth/login { password }`，与 `ADMIN_PASSWORD` 做常量时间比较。成功后设置签名 cookie `os_session`（内容为过期时间戳，用 `COOKIE_SECRET` 签名，`HttpOnly; SameSite=Strict; Path=/`，14 天） |
| CSRF | cookie 为 `SameSite=Strict`；所有非 GET 请求还要求带 `X-Requested-With: order-scout` 头（前端 fetch 封装自动加），缺失返回 403 |
| 限流 | `POST /auth/login` 每分钟 5 次 |
| 集成接口 | `/integrations/*` 要求 `Authorization: Bearer <INTEGRATION_TOKEN>`，常量时间比较。`INTEGRATION_TOKEN` 为空时这组接口返回 404 |
| 错误信息 | 不返回堆栈、SQL、文件路径 |

路由分组：

| 前缀 | 认证 |
| --- | --- |
| `/health`、`/auth/login` | 无 |
| `/integrations/*` | Bearer Token |
| 其他 | Session cookie |

## 3. 端点

### 3.1 商机

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/opportunities` | 列表 |
| POST | `/opportunities` | 手动录入 |
| GET | `/opportunities/:id` | 详情 |
| PATCH | `/opportunities/:id` | 修改可编辑字段（03 §8） |
| POST | `/opportunities/:id/analyze` | `{ forceCategory? }` → 202 |
| POST | `/opportunities/:id/status` | `{ to, reason?, notes? }`；`reason` 必须属于 `DECISION_REASONS[to]`；非法转换 409 |
| PUT | `/opportunities/:id/execution` | 执行记录；仅 `status IN (accepted, completed)` 时允许，否则 409 |

**GET /opportunities** 查询参数：

```typescript
{
  q?: string;                       // 标题/描述 ILIKE
  source?: string[];
  category?: Category[];
  status?: OpportunityStatus[];     // 默认 new, following, watching
  analysisStatus?: AnalysisStatus[];
  scoreMin?: number;
  includeExcluded?: boolean;        // 默认 false：隐藏预筛排除和重复的
  sort?: 'priority' | 'score' | 'published' | 'deadline';   // 默认 priority
  page?: number; pageSize?: number;
}
```

`priority` 排序：推荐等级（strong_yes > yes > maybe > 未分析 > no），再按 `latest_score DESC NULLS LAST`、`published_at DESC NULLS LAST`。数组参数写法：`?status=new&status=following`。

列表项：`id, title, sourceCode, sourceUrl, category, status, analysisStatus, budgetMinCents, budgetMaxCents, budgetText, publishedAt, deadlineAt, latestScore, latestRecommendation, latestHourlyCents, prefilterReason, contentChanged, createdAt`。

**POST /opportunities** 请求体：

```typescript
| { kind: 'url'; url: string }                                    // → 202，见 06 §8
| { kind: 'text'; text: string; analyze?: boolean }               // 10–20000 字。标题取首行前 60 字
| { kind: 'fields'; title: string; description: string; budgetMinCents?: number; budgetMaxCents?: number;
    durationDays?: number; deadlineAt?: string; tags?: string[]; sourceUrl?: string; analyze?: boolean }
```

`text` 和 `fields` 返回 201 和商机。`analyze` 默认 true。

**GET /opportunities/:id** 返回：

```typescript
{
  opportunity: OpportunityDetail;       // 全部字段，含 detailText、userEditedFields
  latestAnalysis: { analysis, score } | null;   // latestScoreId 对应的 Score 及其 Analysis
  analyses: AnalysisSummary[];          // 全部 LLM 调用记录（不含 result 和 userPrompt），时间倒序
  duplicateOf: { id, title, sourceCode } | null;
  decisions: Decision[];
  execution: (ExecutionRecord & { actualNetCents, actualHourlyCents, hoursDeviation }) | null;
}
```

### 3.2 来源与采集

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/sources` | 列表，含最近 5 次 collection_tasks |
| PATCH | `/sources/:code` | `{ enabled?, scheduleEnabled?, config? }`，config 用 SourceConfigSchema 校验 |
| POST | `/sources/:code/collect` | 入队采集 → 202。未启用、已暂停、未配置分别返回 409 |
| POST | `/sources/:code/resume` | 清除暂停 |
| GET | `/collection-tasks` | `?sourceCode&status&page` |

没有启动浏览器或登录的 HTTP 接口，登录用 CLI（06 §7）。

### 3.3 Dashboard、任务、统计

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/dashboard` | 见下 |
| GET | `/analyses` | `?status&page`，任务中心"分析"页 |
| GET | `/outbox-events` | `?status&page`，任务中心"通知"页 |
| POST | `/outbox-events/:id/retry` | 仅 dead；重置为 pending |
| GET | `/analytics` | 04 §8 的指标（P1） |

`/dashboard`：

```typescript
{
  counts: { todayNew, pendingAnalysis, needsReview, qualified, following, expiringSoon };
  alerts: {
    workerDown: boolean;            // worker_heartbeats.beat_at 超过 2 分钟
    llmBudgetExceeded: boolean;
    pausedSources: Array<{ code, name, pausedReason }>;
    webhookNotConfigured: boolean;
  };
  llmCostTodayUsd: number; llmBudgetUsd: number;
  sources: Array<{ code, name, enabled, sessionStatus, pausedReason, lastCollectedAt }>;
  top: OpportunityListItem[];       // priority 排序前 5
}
```

### 3.4 设置

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/settings` | `{ preference, policy }` |
| PUT | `/settings` | 整体替换，两部分分别用 PreferenceSchema、ScoringPolicySchema 校验 |
| POST | `/settings/rescore` | 入队 rescore_all → 202 |
| POST | `/settings/webhook-test` | 立即向 `WEBHOOK_URL` 发送一条 `system.test` 事件，返回响应状态码 |

### 3.5 集成（OpenClaw）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/integrations/opportunities/top` | `?limit=5`，priority 排序，仅 `status IN (new, following, watching)` |
| GET | `/integrations/opportunities/:id` | 摘要视图 |
| POST | `/integrations/opportunities/:id/status` | `{ to, reason?, notes? }`，`to` 只允许 `following`、`watching`、`rejected`；`actor='integration'` |

摘要视图：`id, title, sourceCode, sourceUrl, category, status, budgetText, deadlineAt, score, recommendation, summary, hourlyCents, recommendedPriceCents, topRisks（前 3 条）, customerQuestions（前 5 条）`。不含完整描述。

集成接口不能设为 `accepted`。接单必须由用户在 Web 上确认（PRD 4.7）。

### 3.6 其他

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/auth/login`、`/auth/logout` | |
| GET | `/auth/me` | 200 或 401 |
| GET | `/health` | `{ status: 'ok', db: 'ok' \| 'error' }` |

## 4. Webhook 投递

`core/src/events/dispatcher.ts`，worker 每 30 秒执行一次：

```text
WEBHOOK_URL 为空 → 把 pending 事件全部置为 skipped，返回
取 status IN (pending, failed) 且 (next_retry_at IS NULL OR next_retry_at <= now) 的事件，按 occurred_at 排序，最多 20 条
  事件类型不在 WEBHOOK_EVENTS 中 → skipped
  否则 POST，超时 10 秒
    2xx → sent
    其他 → attempts++；attempts >= 8 → dead；否则 failed，next_retry_at = now + min(2^attempts 分钟, 6 小时)
```

请求格式：

```http
POST {WEBHOOK_URL}
Content-Type: application/json
X-OrderScout-Event-Id: <eventId>
X-OrderScout-Timestamp: <Unix 秒>
X-OrderScout-Signature: v1=<hex(hmac_sha256(WEBHOOK_SECRET, `${timestamp}.${rawBody}`))>

{ "eventId": "...", "eventType": "...", "occurredAt": "...", "data": { } }
```

`core/src/events/signature.ts` 导出 `sign(secret, timestamp, body)` 和 `verify(secret, headers, body, now)`。接收方规则（写进 `docs/WEBHOOK.md`）：时间戳与当前时间相差不超过 300 秒；用常量时间比较签名；按 eventId 去重。

`WEBHOOK_URL` 只允许 `https://`，或 `http://127.0.0.1`、`http://localhost`，启动时校验。

## 5. 错误码

| code | HTTP | 说明 |
| --- | --- | --- |
| `VALIDATION_ERROR` | 400 | |
| `UNAUTHORIZED` | 401 | |
| `FORBIDDEN` | 403 | 缺少 CSRF 头 |
| `NOT_FOUND` | 404 | |
| `INVALID_TRANSITION` | 409 | |
| `SOURCE_PAUSED` / `SOURCE_DISABLED` / `SOURCE_NOT_CONFIGURED` | 409 | |
| `URL_NOT_COLLECTABLE` | 422 | |
| `RATE_LIMITED` | 429 | |
| `INTERNAL_ERROR` | 500 | |

worker 内部错误码（写入 `collection_tasks.error_code`、`analyses.error_code`、`opportunities.analysis_error`）：`LLM_UNAVAILABLE`、`LLM_TIMEOUT`、`LLM_BUDGET_EXCEEDED`、`SCHEMA_INVALID`、`OUTPUT_TRUNCATED`、`SESSION_EXPIRED`、`CHALLENGE_DETECTED`、`ACCESS_RESTRICTED`、`UNEXPECTED_REDIRECT`、`PAGE_STRUCTURE_CHANGED`、`SOURCE_UNAVAILABLE`。

## 6. 测试

- `buildApp({ db, boss })` + `app.inject()`，连接测试数据库。
- 必测：未登录 401；缺 CSRF 头 403；错误密码 401 且触发限流；集成 token 错误 401；集成接口设置 accepted 返回 400；非法状态转换 409；列表各筛选条件与 priority 排序；重复请求分析只入队一次。
- Webhook：签名与验签往返；时间戳过期验签失败；退避时间计算；未配置时 skipped；未订阅的事件类型 skipped。
