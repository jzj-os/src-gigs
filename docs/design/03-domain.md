# 03 领域设计

代码位置：`packages/core/src/domain/`。只有领域服务可以修改 `opportunities.status`、`analysis_status`，写 `decisions` 和 `outbox_events`。API 路由和 worker handler 只调用领域服务。

## 1. 商机状态

商机有两个独立的状态字段：`status` 是人工决策，`analysisStatus` 是分析进度。两者互不限制，未分析的商机也可以直接放弃或接单。

### 1.1 业务状态 `status`

| 状态 | 中文 | 可转到 |
| --- | --- | --- |
| new | 新商机 | following、watching、rejected、accepted、expired |
| following | 重点跟进 | watching、accepted、rejected、expired |
| watching | 暂缓观察 | following、accepted、rejected、expired |
| accepted | 已接单 | completed、rejected（接单后取消） |
| rejected | 已放弃 | watching |
| expired | 已过期 | following |
| completed | 已完成 | — |

- 转为 `accepted` 时自动创建空的 ExecutionRecord。
- 转为 `completed` 要求 ExecutionRecord 的 `deliveryStatus` 为 `delivered` 或 `cancelled`。

实现 `domain/status-machine.ts`：

```typescript
export const STATUS_TRANSITIONS: Readonly<Record<OpportunityStatus, readonly OpportunityStatus[]>> = { ... };
export function assertTransition(from: OpportunityStatus, to: OpportunityStatus): void; // 非法时抛 INVALID_TRANSITION (409)
```

### 1.2 分析状态 `analysisStatus`

```text
none ──┬─> queued ──> running ──┬─> done
       └─> skipped               ├─> failed        （LLM 不可用且重试耗尽、超预算）
                                 └─> needs_review  （分类置信度低、输出校验失败）
skipped / done / failed / needs_review ──(用户点"分析")──> queued
```

`queued` 或 `running` 时再次请求分析，直接返回成功，不重复入队（pg-boss singletonKey 保证）。

### 1.3 决策原因

`packages/shared/src/enums.ts`，前端用下拉选择，可附带备注：

```typescript
export const DECISION_REASONS = {
  rejected: ['budget_too_low', 'scope_unclear', 'tech_mismatch', 'too_much_communication', 'high_risk', 'compliance_concern', 'no_capacity', 'other'],
  following: ['high_score', 'good_fit', 'repeatable', 'other'],
  watching: ['need_more_info', 'waiting_client', 'other'],
  expired: ['deadline_passed', 'source_closed', 'other'],
} as const;   // accepted、completed 不需要原因
```

### 1.4 自动过期

`maintenance` 每小时执行：`status IN (new, following, watching)` 且 `deadline_at < now()` 的商机转为 `expired`，`actor='system'`，`reason='deadline_passed'`。采集时 Adapter 返回 `sourceClosed=true` 的同样处理，`reason='source_closed'`。

## 2. 标准化

`domain/normalize/`，Adapter 的 `normalize()` 调用这些函数：

| 函数 | 规则 |
| --- | --- |
| `cleanText(s)` | HTML 转纯文本（保留换行），NFKC 规范化，合并连续空白，截断到 50000 字 |
| `parseBudget(text)` | 返回 `{ minCents, maxCents, text }`。支持 `5000`、`¥5,000`、`5000-10000`、`5千-1万`、`1.5万`、`3000元以下`（min=null）、`10000以上`（max=null）、`面议`（都为 null）。无法解析时都为 null，保留 text |
| `parseDuration(text)` | `7天`、`2周`、`1个月`（=30 天）→ 天数 |
| `parseChineseDate(text, now)` | `2026-11-28`、`11-28`（补年份，晚于 now 则取上一年）、`3天前`、`昨天 14:00`、`刚刚` → Date（Asia/Shanghai） |
| `normalizeTags(arr)` | 小写、去重、去空，最多 20 个 |

## 3. 去重

### 3.1 来源内

`UNIQUE(source_id, source_external_id)`。Adapter 必须提供 `externalId`（从订单 URL 提取）。手动录入的 `sourceExternalId` 为 null，不受此约束。

### 3.2 指纹

```typescript
export function fingerprint(title: string, description: string): string {
  const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
  return sha256(`${norm(title)}|${norm(description).slice(0, 300)}`);
}
```

### 3.3 跨来源

新建商机时，查找 `fingerprint` 相同、`source_id` 不同、`duplicate_of_id IS NULL` 的最早商机。找到则：
- 设置 `duplicateOfId`，`analysisStatus=skipped`，`prefilterReason='duplicate'`。
- 列表默认隐藏（"显示已排除"开关可见）。详情页显示"疑似与 X 重复"。

V1 只做精确指纹匹配，不做模糊匹配，不自动合并。

### 3.4 内容变化

`contentHash = sha256(title | description | budgetText | deadlineAt)`。

采集到已存在的商机时：
- 更新 `lastSeenAt`。
- `contentHash` 变化时，更新可变字段（标题、描述、详情正文、预算、截止时间、标签），**跳过 `userEditedFields` 中的字段**。
- 不自动重新分析。`contentHash != analyzedContentHash` 时，列表和详情页显示"需求已更新"标签。

## 4. 预筛（纯函数）

`domain/prefilter.ts`：

```typescript
export function prefilter(o: NormalizedOpportunity, pref: Preference, now: Date):
  { excludedReason: PrefilterReason | null; ruleCategory: 'development' | 'automation' | null };
```

排除规则，按顺序，命中即停：

| 条件 | reason |
| --- | --- |
| `deadlineAt < now` | `expired` |
| 标题或描述包含 `pref.excludeKeywords` 任一项（忽略大小写） | `excluded_keyword` |
| `budgetMaxCents` 非空且 < `pref.minBudgetCents` | `budget_below_min` |
| `sourceClosed=true` | `source_closed` |

规则分类：统计 `pref.developmentKeywords` 与 `pref.automationKeywords` 在标题+描述中命中的不同关键词数。一方 ≥ 2 且另一方 = 0 时返回该分类，否则返回 null，交给 LLM 分类。

## 5. 处理流程

### 5.1 采集入库 `domain/ingest.ts`

对 Adapter 返回的每条 `NormalizedOpportunity`，在独立事务中：

```text
已存在（source + externalId）?
  是 → 按 §3.4 更新，计入 updated 或 skipped
  否 → 插入商机
       跨来源重复?        → 按 §3.3 标记
       否则预筛排除?      → analysisStatus=skipped, prefilterReason=原因
       否则               → 写事件 opportunity.created；pref.autoAnalyze 为 true 时 analysisStatus=queued，事务提交后入队 analysis
```

单条失败只计 `detailFailed++`，继续处理下一条。

### 5.2 分析 `apps/worker/src/handlers/analysis.ts`

```text
handleAnalysis({ opportunityId, forceCategory? })
 1. 读取商机。analysisStatus 不是 queued 或 running → 结束（幂等；running 说明上次尝试中断后被重试）
 2. analysisStatus=running
 3. 当日 LLM 成本（今日 analyses.cost_usd 之和）≥ LLM_DAILY_BUDGET_USD
      → analysisStatus=failed，analysisError='LLM_BUDGET_EXCEEDED'，结束（不重试）
 4. 确定分类，按优先级：
      forceCategory → categoryByUser=true
      categoryByUser 为 true → 沿用 category
      prefilter().ruleCategory 非空 → 使用
      否则 agent.classify()：
        confidence < pref.classificationMinConfidence → needs_review，结束
        category=other → category=other, analysisStatus=done, latestRecommendation=no，结束
 5. agent.analyzeProject() 或 agent.analyzeAutomation()
      返回 ok=false（输出校验失败或被截断）→ needs_review，analysisError=错误码，结束
 6. scoring.scoreDevelopment() / scoreAutomation()
 7. 单一事务：插入 Score；更新商机的分类、analysisStatus=done、latest* 冗余列、analyzedContentHash；
    写事件 opportunity.analyzed；分数 ≥ pref.qualifiedThreshold 且该商机从未发过 qualified → 写 opportunity.qualified
```

LLM 网络错误、超时、429、5xx 抛 `retryable=true` 的错误，由 pg-boss 重试。最后一次重试失败时（handler 中判断 `job.retryCount >= job.retryLimit`），置 `analysisStatus=failed`。

### 5.3 重算评分

修改偏好或评分策略后，设置页可点"按新设置重算全部"，入队 `maintenance: rescore_all`：对每个有 `latestScoreId` 的商机，用该 Score 对应的 Analysis 结果重新计算并插入新 Score，更新冗余列。不发 `qualified` 事件。

## 6. 领域事件

`core/src/events/outbox.ts` 的 `appendEvent(tx, type, entityId, data)` 必须与触发它的业务变更在同一事务中调用。

| eventType | 触发 | data |
| --- | --- | --- |
| `opportunity.created` | 新商机入库，且未被排除 | `{ opportunityId, sourceCode, title, budgetText, url }` |
| `opportunity.analyzed` | 分析成功 | `{ opportunityId, category, score, recommendation, hourlyCents, summary }` |
| `opportunity.qualified` | 分析成功且分数达到阈值，每个商机最多一次 | 同上 |
| `opportunity.expiring` | `maintenance` 每小时检查：24 小时内截止、`status IN (new, following, watching)`、分数达到阈值，每个商机最多一次 | `{ opportunityId, title, deadlineAt, score }` |
| `collector.failed` | 来源被自动暂停 | `{ sourceCode, errorCode, message }` |

"最多一次"通过查询 `outbox_events` 中同 `eventType + entityId` 的记录判断。

事件信封（也是 Webhook 请求体）：

```json
{ "eventId": "0193…", "eventType": "opportunity.qualified", "occurredAt": "2026-11-28T12:00:00.000Z", "data": { } }
```

data 中不包含完整描述、详情正文和任何凭证。`summary` 截断到 200 字。

## 7. 队列与定时

`core/src/queue/` 定义队列名、payload 的 Zod schema 和 `enqueue()`。

| 队列 | payload | 并发 | 重试 | 超时 | singletonKey |
| --- | --- | --- | --- | --- | --- |
| `collection` | `{ sourceCode, trigger, url? }` | 1 | 1 次，延迟 5 分钟 | 15 分钟 | `collection:${sourceCode}` |
| `analysis` | `{ opportunityId, forceCategory? }` | 2 | 3 次，指数退避 30 秒起 | 5 分钟 | `analysis:${opportunityId}` |
| `maintenance` | `{ task: 'hourly' \| 'daily' \| 'rescore_all' }` | 1 | 不重试 | 30 分钟 | `maintenance:${task}` |

定时（pg-boss schedule，时区 Asia/Shanghai）：

| cron | 任务 |
| --- | --- |
| `0 * * * *` | maintenance hourly：自动过期、`expiring` 事件 |
| `30 3 * * *` | maintenance daily：数据保留（02 §5） |
| 来源 `config.scheduleCron` | collection（仅 `enabled && scheduleEnabled && !pausedReason`） |

- Webhook 投递不走队列：worker 内 `setInterval` 每 30 秒调用一次 dispatcher（07 §4）。
- 来源定时配置变化后，worker 每 5 分钟读 sources 表，与已注册的 schedule 对比，调用 `boss.schedule` / `boss.unschedule` 同步。
- 任务中心的数据来自 `collection_tasks`（采集）和 `analyses`（分析），不另建任务表。

## 8. 领域服务

`domain/services/`，每个函数第一个参数为 `ctx: { db, boss, actor, now }`：

```typescript
createManualOpportunity(ctx, input): Promise<Opportunity>
updateOpportunityFields(ctx, id, patch: EditableFields): Promise<Opportunity>   // 改过的字段名并入 userEditedFields；改 category 时 categoryByUser=true
changeStatus(ctx, id, to, reason?, notes?): Promise<Opportunity>              // assertTransition → 写 decision
requestAnalysis(ctx, id, forceCategory?): Promise<void>
upsertExecution(ctx, id, input): Promise<ExecutionRecord>
ingestCollected(ctx, sourceCode, items): Promise<IngestStats>
```

`EditableFields`：`title, description, budgetMinCents, budgetMaxCents, durationDays, deadlineAt, tags, category`。

V1 只有一个用户，不做乐观锁。
