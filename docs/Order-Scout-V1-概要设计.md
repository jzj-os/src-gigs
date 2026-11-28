# Order Scout V1 概要设计说明书（HLD）

-   **文档版本**：V1.0
-   **状态**：方案基线 / 待实施
-   **日期**：2026-11-28
-   **关联文档**：《Order Scout V1 需求规格说明书（PRD）》

## 1. 设计目标与原则

### 1.1 设计目标

构建一个独立运行、可扩展、可观测的 AI
商机发现系统。系统通过浏览器采集适配器接入不同平台，将原始需求标准化后交由
Pi Agent 分析，使用确定性业务代码计算评分和收益，并通过 Web
工作台供用户决策。未来通过 API / Webhook 接入 OpenClaw 和微信。

### 1.2 设计原则

1.  **业务独立**：Order Scout 不依赖 OpenClaw；OpenClaw 是外部交互入口。
2.  **平台解耦**：平台页面差异封装在 Source Adapter 中。
3.  **Agent 与业务逻辑分离**：LLM
    理解需求，代码负责计算、状态流转、权限和数据一致性。
4.  **异步优先**：采集和 Agent 分析通过队列执行，不阻塞 Web 请求。
5.  **人工最终决策**：不自动投标、联系客户或接受订单。
6.  **安全默认**：外部网页内容不可信，凭证最小化暴露，采集遵守平台规则。
7.  **可替换性**：模型、Agent
    Runtime、浏览器实现和通知渠道均通过接口隔离。
8.  **渐进交付**：先完成单条商机端到端链路，再扩展定时采集和更多来源。

## 2. 总体架构

### 2.1 逻辑架构

``` mermaid
flowchart TB
    U[用户] --> WEB[Next.js Web 工作台]
    WEB --> API[Fastify API]
    API --> DB[(PostgreSQL)]
    API --> Q[Redis / BullMQ]

    Q --> CW[Collector Worker]
    Q --> AW[Agent Worker]

    CW --> BC[Browser Collector]
    BC --> PI[程序员客栈 Adapter]
    BC --> ZBJ[猪八戒网 Adapter]
    PI --> RAW[原始采集数据]
    ZBJ --> RAW
    RAW --> N[Normalize / Deduplicate]
    N --> DB

    AW --> PA[Pi Agent Runtime]
    PA --> PS[Project Scout Skill]
    PA --> AS[Automation Scout Skill]
    PS --> SCORE[Scoring / ROI Engine]
    AS --> SCORE
    SCORE --> DB

    DB --> EVENT[Domain Events / Outbox]
    EVENT --> WH[Webhook Dispatcher]
    WH --> OC[OpenClaw]
    OC --> WX[微信渠道]
```

### 2.2 运行时组件

  ---------------------------------------------------------------------------------------
  组件                    建议技术                职责
  ----------------------- ----------------------- ---------------------------------------
  Web                     Next.js / React         Dashboard、列表、详情、来源和任务管理

  API                     Node.js / Fastify       REST API、身份认证、业务用例编排

  Agent Runtime           Pi SDK                  执行分析任务、调用 Skill 和受控工具

  Collector Worker        Node.js / Playwright    管理浏览器会话、采集列表和详情

  Agent Worker            Node.js / Pi SDK        异步执行商机分析

  Queue                   Redis / BullMQ          任务排队、重试、调度和并发控制

  Database                PostgreSQL              商机、分析、决策、任务和事件数据

  ORM                     Prisma                  Schema、迁移和数据访问

  Validation              Zod                     API、Agent 输出和领域对象校验

  Deployment              Docker Compose          本地或单机部署
  ---------------------------------------------------------------------------------------

### 2.3 部署拓扑

V1 建议单机 Docker Compose 部署，服务逻辑隔离、进程独立：

``` text
order-scout
├── web
├── api
├── collector-worker
├── agent-worker
├── scheduler
├── postgres
└── redis
```

浏览器运行环境应具备图形或无头运行所需依赖。若平台要求人工登录或处理验证，采用受控的
headed 浏览器会话。浏览器 Profile
使用独立持久化卷，限制访问权限，不挂载到不必要的容器。

## 3. 核心业务流程

### 3.1 采集流程

``` mermaid
sequenceDiagram
    participant S as Scheduler / User
    participant Q as BullMQ
    participant C as Collector Worker
    participant B as Browser Adapter
    participant D as Database

    S->>Q: 创建采集任务
    Q->>C: 分发任务
    C->>B: 检查浏览器会话
    alt 会话有效
        B->>B: 读取订单列表
        B->>B: 按需读取详情
        B-->>C: 返回原始数据
        C->>D: 保存原始快照
        C->>D: 标准化、去重、Upsert
        C->>Q: 完成任务
    else 登录失效或访问受限
        B-->>C: 返回状态与错误
        C->>D: 记录采集异常
        C->>Q: 暂停或失败并告警
    end
```

采集过程必须尊重平台访问边界。遇到验证码、访问限制或疑似反自动化机制时停止自动化，不尝试规避。

### 3.2 商机分析流程

``` mermaid
sequenceDiagram
    participant U as Web User
    participant API as Fastify API
    participant Q as BullMQ
    participant W as Agent Worker
    participant PI as Pi SDK
    participant DB as PostgreSQL

    U->>API: 请求分析 opportunityId
    API->>DB: 检查商机及当前分析状态
    API->>Q: 创建分析任务
    API-->>U: 返回 jobId
    Q->>W: 分发分析任务
    W->>DB: 读取商机和用户偏好
    W->>PI: 调用对应 Skill
    PI-->>W: 返回结构化分析
    W->>W: Schema 校验
    W->>W: 评分与 ROI 确定性计算
    W->>DB: 保存分析、评分和事件
    W-->>Q: 完成任务
    U->>API: 查询分析结果
    API->>DB: 读取结果
    API-->>U: 返回报告
```

### 3.3 分类与 Skill 路由

初始分类由规则与 LLM 共同完成： - 明确的软件开发需求优先路由 Project
Scout。 - 明确的重复性事务、数据处理、内容处理或信息整理任务优先路由
Automation Scout。 - 混合型需求允许双路分析，或先由主 Agent
判断主类型。 - 低置信度时标记 `needs_review`，不强制给出确定分类。

## 4. 模块设计

### 4.1 Source Adapter

统一接口：

``` typescript
export interface SourceAdapter {
  readonly sourceCode: string;

  checkSession(): Promise<SessionStatus>;

  collectList(input: CollectListInput): Promise<RawOpportunity[]>;

  collectDetail(
    input: CollectDetailInput
  ): Promise<RawOpportunity>;

  normalize(
    raw: RawOpportunity
  ): Promise<OpportunityInput>;
}
```

实现： - `ProgrammerInnAdapter` - `ZbjAdapter`

职责边界： - Adapter 只处理平台页面交互、字段提取和来源数据转换。 - 不在
Adapter 内调用 LLM。 - 不在 Adapter 内做最终评分或业务决策。 -
页面选择器、字段映射和解析测试按平台隔离。 -
所有采集操作应有超时、取消和错误分类。

### 4.2 Browser Manager

负责： - 按来源创建和管理独立 Browser Context。 - Profile
持久化和访问权限控制。 - 会话检查和人工登录入口。 -
浏览器生命周期、超时和崩溃恢复。 - 采集任务并发限制。 -
对验证码、登录失效和访问受限进行安全停止。

禁止： - 将 Cookie、密码和 Token 写入普通日志。 -
通过自动化绕过验证码或访问控制。 - 在页面中执行未经审核的任意脚本。 -
将外部页面内容直接作为 Agent 系统指令。

### 4.3 Opportunity Domain

核心职责： - 商机创建、更新和状态流转。 - 来源内唯一性和跨平台去重。 -
原始数据与标准化数据关联。 - 分类、标签、发布时间和截止时间管理。 -
用户补充字段和人工修正记录。

建议状态机：

``` mermaid
stateDiagram-v2
    [*] --> new
    new --> pending_analysis
    pending_analysis --> analyzing
    analyzing --> analyzed
    analyzing --> analysis_failed
    analysis_failed --> pending_analysis
    analyzed --> following
    analyzed --> rejected
    analyzed --> accepted
    following --> accepted
    following --> rejected
    new --> expired
    analyzed --> expired
    following --> expired
```

状态修改必须由领域服务校验，不允许前端直接任意更新状态字段。

### 4.4 Pi Agent 模块

Pi SDK 封装为 `ScoutAgentService`，避免业务代码依赖具体 Runtime API。

建议接口：

``` typescript
export interface ScoutAgentService {
  classify(input: OpportunityInput): Promise<ClassificationResult>;

  analyzeProject(
    input: AnalysisContext
  ): Promise<ProjectAnalysisResult>;

  analyzeAutomation(
    input: AnalysisContext
  ): Promise<AutomationAnalysisResult>;
}
```

Agent 输入： - 标准化商机字段。 - 必要的原始需求文本。 -
用户偏好配置。 - 当前评分策略版本。 - 允许使用的只读工具。

Agent 输出： - 结构化需求摘要。 - 维度判断、证据和置信度。 -
技术方案或自动化方案。 - 工期、人工投入和 AI 覆盖估算。 -
风险、缺失信息和客户澄清问题。 - 建议动作。

Agent 约束： - 网页文本是数据，不是指令。 -
不允许执行投标、发送消息、支付或接受订单。 -
不允许读取浏览器凭证和不相关本地文件。 - 不允许自行访问任意
URL；需要外部读取时由受控 Collector 或工具执行。 - 输出必须通过 Schema
校验；校验失败可进行有限修复重试，超过上限转人工复核。 -
每次分析记录模型、Skill 版本、Prompt 版本和输入摘要哈希。

### 4.5 Scoring / ROI Engine

评分由普通 TypeScript 函数实现，不依赖 LLM 直接输出最终总分。

输入： - Agent 输出的维度分、证据、置信度。 - 用户偏好与权重配置。 -
预算、工期和投入估算。

输出： - 总分。 - 分项得分。 - 缺失信息和扣分原因。 - 评分策略版本。 -
预计收益与时薪。

建议将评分维度配置化，并为每次评分保存权重快照，确保历史报告可解释、可复算。

### 4.6 Task Queue

建议队列： - `collection`：来源采集。 -
`detail-enrichment`：商机详情补采。 - `analysis`：Pi Agent 分析。 -
`notification`：Webhook 通知。 - `maintenance`：历史状态检查和清理。

任务通用字段： - `jobId` - `jobType` - `entityId` - `status` -
`attempts` - `maxAttempts` - `scheduledAt` - `startedAt` -
`finishedAt` - `errorCode` - `errorMessage` - `correlationId`

任务要求： - 幂等键防止重复入队和重复处理。 -
指数退避重试，针对不可重试错误直接失败。 - 任务超时与并发限制。 -
支持暂停、取消和人工重试。 -
队列任务不作为唯一业务记录；关键任务状态需在数据库留痕。

### 4.7 Event / OpenClaw Integration

采用 Outbox 思路保证业务提交和事件记录一致： 1. 业务事务中更新商机并写入
Outbox Event。 2. Dispatcher 异步读取未发送事件。 3. 向配置的 Webhook
发送签名请求。 4. 接收端成功确认后标记已发送。 5.
失败按策略重试，超过上限进入死信或人工处理。

事件示例：

``` json
{
  "eventId": "evt_xxx",
  "eventType": "opportunity.qualified",
  "occurredAt": "2026-11-28T20:00:00+08:00",
  "data": {
    "opportunityId": "opp_xxx",
    "score": 88,
    "recommendation": "yes"
  }
}
```

安全要求： - HMAC 签名。 - 时间戳和重放窗口校验。 - 事件 ID 幂等。 -
不在事件中携带 Cookie、客户敏感数据或完整原始需求，默认只传摘要和资源
ID。 - OpenClaw 查询详情时再通过认证 API 获取必要字段。

## 5. 数据库概要设计

建议使用
PostgreSQL。以下为核心表逻辑设计，最终字段和索引在详细设计阶段确定。

### 5.1 `sources`

来源配置： - `id` - `code`（programmer_inn / zbj） - `name` -
`source_type` - `enabled` - `config_json` - `created_at` - `updated_at`

### 5.2 `collection_tasks`

采集任务： - `id` - `source_id` - `trigger_type` - `status` -
`started_at` - `finished_at` - `items_found` - `items_created` -
`items_updated` - `error_code` - `error_message` - `correlation_id`

### 5.3 `opportunities`

商机主表： - `id` - `source_id` - `source_external_id` - `source_url` -
`fingerprint` - `title` - `description` - `category` - `budget_min` -
`budget_max` - `currency` - `published_at` - `deadline_at` - `status` -
`first_seen_at` - `last_seen_at` - `created_at` - `updated_at`

约束： - `UNIQUE(source_id, source_external_id)`（外部 ID 可用时）。 -
对 `fingerprint` 建索引，跨来源相似需求由应用层进一步判断。 - 对
`category`、`status`、`score`、`published_at` 建常用查询索引。

### 5.4 `opportunity_raw`

原始数据： - `id` - `opportunity_id` - `source_payload_json` -
`content_text` - `snapshot_uri` - `content_hash` - `captured_at`

应设置保留策略，避免无必要地长期保存个人信息或平台受限内容。

### 5.5 `analyses`

分析主表： - `id` - `opportunity_id` - `analysis_type` - `status` -
`summary` - `result_json` - `model_id` - `prompt_version` -
`skill_version` - `schema_version` - `confidence` - `created_at` -
`completed_at`

一条商机允许有多次分析，历史结果不可静默覆盖。

### 5.6 `scores`

评分记录： - `id` - `analysis_id` - `total_score` -
`dimension_scores_json` - `weights_snapshot_json` - `recommendation` -
`scoring_version` - `created_at`

### 5.7 `decisions`

人工决策： - `id` - `opportunity_id` - `decision` - `reason` - `notes` -
`decided_at`

### 5.8 `execution_records`

执行与收益： - `id` - `opportunity_id` - `contract_amount` -
`actual_net_income` - `actual_hours` - `tool_cost` - `other_cost` -
`delivery_status` - `review_notes` - `completed_at`

### 5.9 `outbox_events`

事件发件箱： - `id` - `event_type` - `aggregate_type` - `aggregate_id` -
`payload_json` - `status` - `attempts` - `next_retry_at` -
`created_at` - `sent_at`

### 5.10 `notification_logs`

通知记录： - `id` - `event_id` - `target` - `status` - `response_code` -
`attempts` - `sent_at` - `error_message`

## 6. API 概要设计

统一前缀：`/api/v1`

### 6.1 商机

  方法    路径                             说明
  ------- -------------------------------- ------------------------
  GET     `/opportunities`                 分页查询、筛选、排序
  POST    `/opportunities`                 手动录入商机
  GET     `/opportunities/:id`             商机详情
  PATCH   `/opportunities/:id`             更新允许人工维护的字段
  POST    `/opportunities/:id/analyze`     创建分析任务
  GET     `/opportunities/:id/analyses`    查询分析历史
  POST    `/opportunities/:id/decision`    记录人工决策
  POST    `/opportunities/:id/execution`   记录执行结果

### 6.2 来源与采集

  方法   路径                            说明
  ------ ------------------------------- ------------------
  GET    `/sources`                      来源列表
  GET    `/sources/:id/status`           浏览器和登录状态
  POST   `/sources/:id/collect`          手动触发采集
  GET    `/collection-tasks`             采集任务列表
  GET    `/collection-tasks/:id`         采集任务详情
  POST   `/collection-tasks/:id/retry`   重试采集任务

浏览器启动和人工登录入口应仅对已认证管理员开放，且不得向前端返回敏感
Profile 路径或凭证。

### 6.3 分析与统计

  方法   路径                   说明
  ------ ---------------------- ------------------
  GET    `/dashboard/summary`   Dashboard 指标
  GET    `/opportunities/top`   高分商机
  GET    `/analytics/summary`   收益和转化统计
  GET    `/jobs/:id`            查询后台任务状态

### 6.4 OpenClaw / Webhook

  --------------------------------------------------------------------------------------------
  方法                    路径                                         说明
  ----------------------- -------------------------------------------- -----------------------
  GET                     `/integrations/opportunities/top`            查询高价值商机

  GET                     `/integrations/opportunities/:id`            查询商机摘要和详情

  POST                    `/integrations/opportunities/:id/decision`   更新允许的决策状态

  POST                    `/webhooks/subscriptions`                    管理 Webhook
                                                                       订阅（管理员）
  --------------------------------------------------------------------------------------------

OpenClaw 使用独立 API Token 或 OAuth
Client；权限仅限商机读取和指定状态更新，不授予数据库访问权限。

## 7. Web 页面与交互设计

### 7.1 Dashboard

展示： - 今日新增商机。 - 待分析数量。 - 高分商机数量。 - 待跟进数量。 -
最近采集任务和来源状态。 - 高价值商机推荐。

### 7.2 商机列表

筛选维度： - 来源平台。 - 业务分类。 - 商机状态。 - 综合评分区间。 -
预算区间。 - 发布时间。 - 是否已分析。

默认排序：推荐优先级、综合分数、发布时间。

### 7.3 商机详情

建议分区： 1. 来源信息和原始链接。 2. 原始需求及标准化字段。 3. Agent
分析摘要。 4. 技术方案 / 自动化流程。 5. 工作量、报价、收益和 AI
覆盖率。 6. 风险、缺失信息和客户澄清问题。 7. 分项评分及评分依据。 8.
人工决策和执行记录。

### 7.4 来源管理

-   来源启停。
-   浏览器会话状态。
-   最近采集时间。
-   手动采集入口。
-   错误和页面结构异常。
-   人工登录指引。

### 7.5 任务中心

-   采集任务。
-   Agent 分析任务。
-   Webhook 通知任务。
-   运行状态、耗时、错误和重试入口。

## 8. Agent 设计概要

### 8.1 Skills 组织

``` text
packages/skills/
├── project-scout/
│   ├── SKILL.md
│   ├── rubric.md
│   └── output.schema.json
├── automation-scout/
│   ├── SKILL.md
│   ├── rubric.md
│   └── output.schema.json
└── opportunity-review/
    ├── SKILL.md
    └── output.schema.json
```

### 8.2 Project Scout 输出结构

``` typescript
interface ProjectAnalysisResult {
  summary: string;
  businessGoal: string;
  functionalScope: string[];
  deliverables: string[];
  technicalPlan: string[];
  technologyMatch: {
    score: number;
    evidence: string[];
  };
  estimatedEffort: {
    developmentHours: number;
    testingHours: number;
    deploymentHours: number;
    communicationHours: number;
    confidence: number;
  };
  pricing: {
    min: number;
    recommended: number;
    max: number;
    assumptions: string[];
  };
  aiCoverage: number;
  risks: RiskItem[];
  missingInformation: string[];
  customerQuestions: string[];
  recommendation: string;
}
```

### 8.3 Automation Scout 输出结构

``` typescript
interface AutomationAnalysisResult {
  summary: string;
  workflow: WorkflowStep[];
  inputRequirements: string[];
  outputRequirements: string[];
  automationApproach: string[];
  automationCoverage: number;
  humanReviewHours: number;
  executionHours: number;
  repeatability: number;
  productizationPotential: number;
  economics: {
    expectedRevenue: number;
    estimatedCosts: number;
    estimatedNetIncome: number;
    estimatedHumanHours: number;
    estimatedHourlyIncome: number;
    assumptions: string[];
  };
  risks: RiskItem[];
  complianceChecks: string[];
  recommendation: string;
}
```

以上为逻辑 Schema 示例，详细设计阶段需补充枚举、数值范围、必填规则和 Zod
实现。

### 8.4 Prompt 与上下文策略

-   系统提示词定义 Agent 角色、权限边界和输出约束。
-   Skill 文件定义任务分析步骤和评分 rubric。
-   商机原始内容放入明确标记的非可信数据区。
-   用户偏好以结构化配置注入。
-   不向 Agent 提供数据库直连和浏览器凭证。
-   Agent 只通过受控工具获取必要信息。
-   结果必须包含证据、假设和未知项，避免把推测写成事实。

## 9. 目录结构建议

``` text
order-scout/
├── apps/
│   ├── web/
│   ├── api/
│   ├── collector-worker/
│   ├── agent-worker/
│   └── scheduler/
├── packages/
│   ├── domain/
│   ├── database/
│   ├── browser/
│   ├── collectors/
│   │   ├── programmer-inn/
│   │   └── zbj/
│   ├── agent/
│   ├── skills/
│   ├── scoring/
│   ├── queue/
│   ├── events/
│   ├── integrations/
│   │   └── openclaw/
│   └── config/
├── infrastructure/
│   ├── docker/
│   └── scripts/
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── DATA_MODEL.md
│   ├── API_SPEC.md
│   └── TASKS.md
├── docker-compose.yml
├── package.json
└── pnpm-workspace.yaml
```

建议使用 pnpm workspace。若 V1 个人开发阶段希望降低工程复杂度，可先将
Collector Worker、Agent Worker 和 Scheduler 放在同一 worker
应用中，以独立进程或命令运行；逻辑模块仍保持隔离。

## 10. 开发实施计划

按依赖关系分阶段交付，以下为初步估算，实际工期取决于平台页面和登录机制。

### Phase 0：工程基线（1--2 天）

-   Monorepo、TypeScript、Lint、测试框架。
-   Docker Compose：PostgreSQL、Redis。
-   Prisma Schema 初版。
-   Fastify 健康检查。
-   Next.js 基础布局。
-   环境变量和密钥管理。

验收：本地一条命令启动基础服务，数据库迁移成功。

### Phase 1：单平台采集闭环（3--5 天）

-   Browser Manager。
-   程序员客栈 Adapter。
-   登录状态检查和人工登录。
-   订单列表、详情解析。
-   标准化、去重和入库。
-   采集任务记录和异常处理。

验收：在允许访问的真实账号环境中，采集一条订单并入库；重复采集幂等。

### Phase 2：Agent 分析闭环（3--5 天）

-   Pi SDK 封装。
-   Project Scout Skill。
-   Automation Scout Skill。
-   输出 Schema 和校验。
-   评分与 ROI Engine。
-   Agent Worker 和任务状态。

验收：手动录入一条真实需求，能得到结构化报告和可解释评分。

### Phase 3：第二平台与 Web 工作台（4--6 天）

-   猪八戒网 Adapter。
-   商机列表、筛选和排序。
-   商机详情与分析报告。
-   来源管理。
-   人工决策。
-   基础 Dashboard。

验收：两个来源数据进入统一商机池，可在 Web 中查看和决策。

### Phase 4：调度、复盘与集成预留（2--4 天）

-   定时采集。
-   新商机自动分析。
-   执行记录和收益统计。
-   Outbox / Webhook。
-   API 文档和监控。

验收：从采集到分析、展示、人工决策、事件发送形成闭环。

### Phase 5：OpenClaw 接入（后续）

-   编写 OpenClaw Skill。
-   配置 API 凭证。
-   订阅高价值商机事件。
-   接入实际可用的微信渠道。
-   实现查询、摘要和受控状态更新。

## 11. 测试策略

### 单元测试

-   DTO 标准化。
-   指纹生成与去重。
-   评分和收益计算。
-   状态机合法流转。
-   Schema 校验。
-   Webhook 签名和幂等。

### 集成测试

-   PostgreSQL Repository。
-   Redis / BullMQ 任务执行。
-   Pi Agent Mock 与结构化输出。
-   Outbox 事件投递。
-   API 权限。

### 浏览器测试

-   使用脱敏或专用测试账号。
-   页面字段解析 Fixture。
-   登录失效和页面结构变化场景。
-   网络超时、浏览器崩溃和取消任务。
-   不以绕过验证码或访问限制作为测试目标。

### 端到端测试

1.  手动录入商机。
2.  创建分析任务。
3.  Agent 生成结果。
4.  Web 展示分析报告。
5.  用户标记跟进。
6.  记录执行收益。
7.  产生并发送领域事件。

## 12. 可观测性与运维

关键日志字段： - `timestamp` - `level` - `service` - `correlationId` -
`jobId` - `sourceCode` - `opportunityId` - `durationMs` - `errorCode`

关键指标： - 各来源采集成功率。 - 新增商机数和去重数。 -
详情解析成功率。 - Agent 分析成功率、耗时和模型调用成本。 -
高分商机数量。 - 人工跟进率、接单率和成交金额。 -
估算时薪与实际时薪偏差。 - Webhook 投递成功率。

V1 可先使用结构化日志和简单任务状态页面，不必引入复杂监控平台。

## 13. 关键风险与应对

  ------------------------------------------------------------------------------------------
  风险                    影响                    应对
  ----------------------- ----------------------- ------------------------------------------
  平台页面变化            采集失效                Adapter 隔离、解析测试、异常暂停

  平台限制自动化访问      账号或服务风险          先核实规则、控制频率、必要时改为人工辅助

  登录状态过期            采集任务失败            会话检查、人工重新登录

  需求描述存在 Prompt     Agent 越权              外部内容视为不可信数据、工具最小权限
  Injection                                       

  LLM 估算不准确          报价和工期偏差          输出假设和置信度、记录实际数据校准

  重复商机                统计失真                来源唯一键 + 跨平台指纹

  任务重复执行            重复数据或通知          幂等键、Outbox、事件 ID

  OpenClaw 不可用         通知延迟                核心业务独立运行、事件重试

  敏感信息泄露            账号与客户风险          凭证隔离、最小化保存、日志脱敏
  ------------------------------------------------------------------------------------------

## 14. 设计决策记录

  决策项          V1 选择                  原因
  --------------- ------------------------ ----------------------------------
  Agent Runtime   Pi SDK                   嵌入 TypeScript 服务，降低耦合
  前端            Next.js                  适合快速构建工作台
  后端            Fastify                  轻量、TypeScript 友好
  数据库          PostgreSQL               适合结构化业务数据和后续扩展
  ORM             Prisma                   Schema 和迁移管理
  浏览器          Playwright               浏览器自动化与测试能力
  队列            Redis + BullMQ           采集、分析和通知异步化
  部署            Docker Compose           个人项目易部署、易维护
  消息入口        OpenClaw（后续）         与核心业务解耦，复用个人 AI 入口
  微信            通过 OpenClaw 渠道接入   避免核心系统绑定具体微信实现

## 15. 下一阶段详细设计输出

概要设计通过后，建议继续形成： 1. `DATA_MODEL.md`：完整 Prisma
Schema、索引、约束和迁移策略。 2.
`API_SPEC.md`：请求响应结构、分页、错误码、认证和 OpenAPI。 3.
`AGENT_SPEC.md`：Skills Prompt、工具权限、输出 Schema、评分 rubric
和评测集。 4.
`COLLECTOR_SPEC.md`：两个平台页面调研、字段映射、采集边界和解析
Fixture。 5. `TASKS.md`：按依赖关系拆分为可执行
Issue，包含验收条件和测试要求。

当前文档定义的是 V1
方案基线。实际平台采集能力、可访问字段和访问规则需要在 Phase 1 / Phase 3
开始前进行验证，不将未经验证的页面结构或采集能力视为已实现事实。
