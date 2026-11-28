# 02 数据模型

## 1. 约定

- 主键：`String @id @default(uuid(7)) @db.Uuid`（UUIDv7，按时间有序）。
- 列名 snake_case（`@map`），表名复数 snake_case（`@@map`）。
- 时间：`@db.Timestamptz(3)`，UTC 存储，前端按 `Asia/Shanghai` 展示。
- 金额：`Int`，单位"分"，字段名以 `Cents` 结尾。比例：`Float`，取值 0–1。
- JSON 列只存整体读写、不参与查询的数据。需要筛选或排序的字段必须是独立列。
- 只插入、不改内容的表：`analyses`（状态字段除外）、`scores`、`decisions`。
- Prisma 7 的连接串配置在 `packages/core/prisma.config.ts`，不写在 schema 里。细节以安装版本的文档为准。

| 表 | 用途 |
| --- | --- |
| settings | 单行：用户偏好 + 评分策略 |
| worker_heartbeats | 单行：worker 心跳 |
| sources | 采集来源与会话状态 |
| collection_tasks | 每次采集一行，也是任务中心"采集"页的数据 |
| opportunities | 商机（含原始正文） |
| analyses | 每次 LLM 调用一行，也是任务中心"分析"页的数据 |
| scores | 评分结果，可复算多次 |
| decisions | 业务状态变更记录 |
| execution_records | 接单后的执行与收益 |
| outbox_events | 领域事件及其 Webhook 投递状态 |

## 2. Prisma Schema

`packages/core/prisma/schema.prisma`：

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated"
}

datasource db {
  provider = "postgresql"
}

// ───────────── 配置 ─────────────

/// 单行表，id 固定为 "default"。
model Setting {
  id         String   @id @default("default")
  preference Json     // PreferenceSchema，见 04-scoring.md §2
  policy     Json     // ScoringPolicySchema，见 04-scoring.md §3
  updatedAt  DateTime @updatedAt @map("updated_at") @db.Timestamptz(3)
  @@map("settings")
}

/// 单行表，id 固定为 "worker"。worker 每 30 秒更新一次。
model WorkerHeartbeat {
  id        String   @id
  beatAt    DateTime @map("beat_at") @db.Timestamptz(3)
  startedAt DateTime @map("started_at") @db.Timestamptz(3)
  @@map("worker_heartbeats")
}

// ───────────── 来源与采集 ─────────────

enum SessionStatus {
  unknown
  logged_in
  logged_out
  challenge        // 出现验证码或风控页
}

model Source {
  id                  String        @id @default(uuid(7)) @db.Uuid
  code                String        @unique   // programmer_inn | zbj | manual
  name                String
  enabled             Boolean       @default(false)
  scheduleEnabled     Boolean       @default(false) @map("schedule_enabled")
  config              Json          // SourceConfigSchema，见 06-collector.md §5
  sessionStatus       SessionStatus @default(unknown) @map("session_status")
  pausedReason        String?       @map("paused_reason")   // 非空表示已自动暂停
  consecutiveFailures Int           @default(0) @map("consecutive_failures")
  lastCollectedAt     DateTime?     @map("last_collected_at") @db.Timestamptz(3)
  createdAt           DateTime      @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt           DateTime      @updatedAt @map("updated_at") @db.Timestamptz(3)
  tasks               CollectionTask[]
  opportunities       Opportunity[]
  @@map("sources")
}

enum TaskStatus {
  running
  succeeded
  partial        // 部分详情失败
  failed
}

model CollectionTask {
  id           String     @id @default(uuid(7)) @db.Uuid
  sourceId     String     @map("source_id") @db.Uuid
  trigger      String     // manual | schedule | cli | url
  status       TaskStatus @default(running)
  itemsFound   Int        @default(0) @map("items_found")
  itemsCreated Int        @default(0) @map("items_created")
  itemsUpdated Int        @default(0) @map("items_updated")
  itemsSkipped Int        @default(0) @map("items_skipped")
  detailFailed Int        @default(0) @map("detail_failed")
  pagesVisited Int        @default(0) @map("pages_visited")
  errorCode    String?    @map("error_code")
  errorMessage String?    @map("error_message")
  startedAt    DateTime   @default(now()) @map("started_at") @db.Timestamptz(3)
  finishedAt   DateTime?  @map("finished_at") @db.Timestamptz(3)
  source       Source     @relation(fields: [sourceId], references: [id])
  @@index([sourceId, startedAt(sort: Desc)])
  @@map("collection_tasks")
}

// ───────────── 商机 ─────────────

enum OpportunityStatus {
  new
  following      // 重点跟进
  watching       // 暂缓观察
  accepted       // 已接单
  rejected       // 已放弃
  expired        // 已过期
  completed      // 已交付
}

enum AnalysisStatus {
  none
  queued
  running
  done
  failed
  needs_review   // 分类低置信度或输出校验失败，需要人工处理
  skipped        // 预筛排除或重复，不自动分析
}

enum Category {
  development
  automation
  other
  unknown
}

enum Recommendation {
  strong_yes
  yes
  maybe
  no
}

model Opportunity {
  id                   String            @id @default(uuid(7)) @db.Uuid
  sourceId             String            @map("source_id") @db.Uuid
  sourceExternalId     String?           @map("source_external_id")
  sourceUrl            String?           @map("source_url")
  fingerprint          String            // 03-domain.md §3.2
  contentHash          String            @map("content_hash")   // 03-domain.md §3.4
  duplicateOfId        String?           @map("duplicate_of_id") @db.Uuid

  title                String
  description          String            // 纯文本
  detailText           String?           @map("detail_text")    // 详情页正文纯文本，≤ 50000 字
  rawPayload           Json?             @map("raw_payload")    // Adapter 最近一次返回的结构化字段
  budgetMinCents       Int?              @map("budget_min_cents")
  budgetMaxCents       Int?              @map("budget_max_cents")
  budgetText           String?           @map("budget_text")    // 来源原文，如"面议"
  durationDays         Int?              @map("duration_days")
  publishedAt          DateTime?         @map("published_at") @db.Timestamptz(3)
  deadlineAt           DateTime?         @map("deadline_at") @db.Timestamptz(3)
  tags                 String[]
  userEditedFields     String[]          @map("user_edited_fields")  // 用户改过的字段，采集不再覆盖

  category             Category          @default(unknown)
  categoryByUser       Boolean           @default(false) @map("category_by_user")
  prefilterReason      String?           @map("prefilter_reason")   // 非空表示被预筛排除

  status               OpportunityStatus @default(new)
  analysisStatus       AnalysisStatus    @default(none) @map("analysis_status")
  analysisError        String?           @map("analysis_error")     // failed / needs_review 的原因

  // 最新评分的冗余列，用于列表排序筛选。与 Score 在同一事务中写入。
  latestScoreId        String?           @map("latest_score_id") @db.Uuid
  latestScore          Int?              @map("latest_score")
  latestRecommendation Recommendation?   @map("latest_recommendation")
  latestHourlyCents    Int?              @map("latest_hourly_cents")
  analyzedContentHash  String?           @map("analyzed_content_hash")

  firstSeenAt          DateTime          @default(now()) @map("first_seen_at") @db.Timestamptz(3)
  lastSeenAt           DateTime          @default(now()) @map("last_seen_at") @db.Timestamptz(3)
  createdAt            DateTime          @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt            DateTime          @updatedAt @map("updated_at") @db.Timestamptz(3)

  source               Source            @relation(fields: [sourceId], references: [id])
  analyses             Analysis[]
  decisions            Decision[]
  execution            ExecutionRecord?

  @@unique([sourceId, sourceExternalId])
  @@index([fingerprint])
  @@index([status, latestScore(sort: Desc)])
  @@index([analysisStatus])
  @@index([publishedAt(sort: Desc)])
  @@map("opportunities")
}

// ───────────── 分析与评分 ─────────────

enum AnalysisType {
  classification
  project
  automation
}

enum AnalysisRunStatus {
  running
  succeeded
  failed
}

/// 每次 LLM 调用（含修复重试）一行。
model Analysis {
  id            String            @id @default(uuid(7)) @db.Uuid
  opportunityId String            @map("opportunity_id") @db.Uuid
  type          AnalysisType
  status        AnalysisRunStatus @default(running)
  result        Json?             // 通过 Zod 校验后的输出
  rawOutput     String?           @map("raw_output")   // 校验失败时保存最后一次输出
  userPrompt    String            @map("user_prompt")
  modelId       String            @map("model_id")
  skillVersion  String            @map("skill_version")   // 如 project-scout@1.0.0
  promptHash    String            @map("prompt_hash")     // 系统提示词 sha256 前 12 位
  attempts      Int               @default(1)
  inputTokens   Int?              @map("input_tokens")
  outputTokens  Int?              @map("output_tokens")
  costUsd       Float?            @map("cost_usd")
  durationMs    Int?              @map("duration_ms")
  errorCode     String?           @map("error_code")
  errorMessage  String?           @map("error_message")
  createdAt     DateTime          @default(now()) @map("created_at") @db.Timestamptz(3)
  opportunity   Opportunity       @relation(fields: [opportunityId], references: [id], onDelete: Cascade)
  scores        Score[]
  @@index([opportunityId, createdAt(sort: Desc)])
  @@index([createdAt])
  @@map("analyses")
}

/// 一次分析可以有多次评分（修改权重后复算，不重新调用 LLM）。
model Score {
  id             String         @id @default(uuid(7)) @db.Uuid
  analysisId     String         @map("analysis_id") @db.Uuid
  totalScore     Int            @map("total_score")     // 0–100
  confidence     Float
  recommendation Recommendation
  breakdown      Json           // ScoreBreakdown，04-scoring.md §6
  economics      Json           // Economics，04-scoring.md §5
  inputSnapshot  Json           @map("input_snapshot")  // 计算时使用的偏好与策略，保证可复算
  scoringVersion String         @map("scoring_version")
  createdAt      DateTime       @default(now()) @map("created_at") @db.Timestamptz(3)
  analysis       Analysis       @relation(fields: [analysisId], references: [id], onDelete: Cascade)
  @@index([analysisId, createdAt(sort: Desc)])
  @@map("scores")
}

// ───────────── 决策与复盘 ─────────────

model Decision {
  id            String            @id @default(uuid(7)) @db.Uuid
  opportunityId String            @map("opportunity_id") @db.Uuid
  fromStatus    OpportunityStatus @map("from_status")
  toStatus      OpportunityStatus @map("to_status")
  reason        String?           // 03-domain.md §1.3
  notes         String?
  actor         String            // user | integration | system
  createdAt     DateTime          @default(now()) @map("created_at") @db.Timestamptz(3)
  opportunity   Opportunity       @relation(fields: [opportunityId], references: [id], onDelete: Cascade)
  @@index([opportunityId, createdAt])
  @@map("decisions")
}

enum DeliveryStatus {
  in_progress
  delivered
  cancelled
}

model ExecutionRecord {
  id               String         @id @default(uuid(7)) @db.Uuid
  opportunityId    String         @unique @map("opportunity_id") @db.Uuid
  contractCents    Int?           @map("contract_cents")
  platformFeeCents Int            @default(0) @map("platform_fee_cents")
  toolCostCents    Int            @default(0) @map("tool_cost_cents")
  otherCostCents   Int            @default(0) @map("other_cost_cents")
  actualHours      Float?         @map("actual_hours")
  deliveryStatus   DeliveryStatus @default(in_progress) @map("delivery_status")
  reviewNotes      String?        @map("review_notes")
  updatedAt        DateTime       @updatedAt @map("updated_at") @db.Timestamptz(3)
  opportunity      Opportunity    @relation(fields: [opportunityId], references: [id], onDelete: Cascade)
  @@map("execution_records")
}

// ───────────── 事件 ─────────────

enum OutboxStatus {
  pending
  sent
  failed      // 等待重试
  dead        // 超过最大重试
  skipped     // 未配置 Webhook 或事件类型未订阅
}

/// 领域事件，同时记录 Webhook 投递状态（V1 只有一个投递目标）。
model OutboxEvent {
  id           String       @id @default(uuid(7)) @db.Uuid   // 即对外的 eventId
  eventType    String       @map("event_type")
  entityId     String       @map("entity_id")
  payload      Json         // 03-domain.md §6，只含摘要
  status       OutboxStatus @default(pending)
  attempts     Int          @default(0)
  nextRetryAt  DateTime?    @map("next_retry_at") @db.Timestamptz(3)
  lastError    String?      @map("last_error")
  occurredAt   DateTime     @default(now()) @map("occurred_at") @db.Timestamptz(3)
  sentAt       DateTime?    @map("sent_at") @db.Timestamptz(3)
  @@index([status, nextRetryAt])
  @@index([eventType, entityId])
  @@map("outbox_events")
}
```

## 3. 种子数据

`packages/core/prisma/seed.ts`，幂等（upsert）：

| 表 | 内容 |
| --- | --- |
| `sources` | `programmer_inn`（程序员客栈）、`zbj`（猪八戒网）：`enabled=false`，config 为 06-collector.md §5 默认值；`manual`（手动录入）：`enabled=true` |
| `settings` | `id=default`，preference 和 policy 为 04-scoring.md §2–3 默认值 |

## 4. 数据访问

`packages/core/src/db/` 每个聚合一个文件，导出函数，第一个参数为 `db: PrismaClient | Prisma.TransactionClient`，便于在事务中组合。业务规则（状态校验、事件写入）不写在这里，写在 `packages/core/src/domain/`。

## 5. 数据保留

`maintenance` 任务每天 03:30（Asia/Shanghai）执行：

| 对象 | 规则 |
| --- | --- |
| `opportunities.detail_text` / `raw_payload` | 状态为 `rejected/expired` 且 `updated_at` 早于 `RAW_RETENTION_DAYS` 天的置空 |
| `outbox_events` | `sent/skipped/dead` 且 30 天前的删除 |

## 6. 迁移

- 开发：`prisma migrate dev`。启动 server 前执行 `prisma migrate deploy`。
- 迁移文件提交到 git，不修改已提交的迁移。
