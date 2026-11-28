# 01 架构

## 1. 进程与部署

```mermaid
flowchart LR
  U[浏览器 用户] --> S
  subgraph Mac[宿主机 macOS]
    S[server: Fastify API + 静态前端]
    W[worker: pg-boss 任务 + 定时 + Playwright + LLM]
    C[cli: 登录来源 / 保存 Fixture / 手动采集]
  end
  S --> PG[(PostgreSQL 17 Docker)]
  W --> PG
  C --> PG
  W --> EXT[程序员客栈 / 猪八戒网]
  C --> EXT
  W --> LLM[LLM 提供商]
  W --> HOOK[Webhook 接收方 OpenClaw]
```

| 进程 | 启动 | 职责 |
| --- | --- | --- |
| postgres | `docker compose up -d` | 业务数据和 pg-boss 队列（schema `pgboss`） |
| server | `pnpm start:server` | REST API、认证、托管 `apps/web/dist` |
| worker | `pnpm start:worker` | 消费队列、定时任务、浏览器、LLM、Webhook 投递 |
| cli | `pnpm cli <command>` | 一次性操作，代码在 `apps/worker/src/cli/` |

server 与 worker 只通过数据库和 pg-boss 交互。server 不 import `@os/collectors`，也不调用 LLM。用 ESLint `no-restricted-imports` 强制。

开发：`pnpm dev` 并行启动 server、worker（tsx watch）和 web（Vite dev server，`/api` 代理到 server）。

## 2. 技术栈

安装时取各库当前稳定版，在 `package.json` 中锁定精确版本，不用 rc/beta。

| 用途 | 选型 |
| --- | --- |
| 运行时 / 语言 | Node.js 22 LTS，TypeScript（`strict`、`noUncheckedIndexedAccess`） |
| 包管理 | pnpm workspace |
| HTTP | Fastify 5、`@fastify/cookie`、`@fastify/static`、`@fastify/rate-limit`、`fastify-type-provider-zod` |
| 校验 | Zod 4 |
| 数据库 | PostgreSQL 17 + Prisma 7 |
| 队列 | pg-boss |
| 浏览器 | Playwright（Chromium），解析用 cheerio |
| LLM | `@mariozechner/pi-ai` |
| 日志 | pino |
| CLI | commander |
| 前端 | React 19 + Vite + React Router + TanStack Query + Tailwind CSS |
| 测试 | Vitest（单元、集成），`@playwright/test`（E2E），`@vitest/coverage-v8` |

## 3. 目录结构

```text
order-scout/
├── AGENTS.md                    # 研发规则（TDD 流程、编码规范、禁止事项）
├── apps/
│   ├── server/src/
│   │   ├── app.ts               # buildApp(deps)，测试直接构造
│   │   ├── main.ts
│   │   ├── plugins/             # auth、error-handler
│   │   └── routes/              # 每个资源一个文件
│   ├── worker/src/
│   │   ├── main.ts
│   │   ├── handlers/            # 每个队列一个文件
│   │   └── cli/                 # commander 命令
│   └── web/src/
├── packages/
│   ├── shared/src/              # 前后端共享：Zod schema、枚举、API 类型、错误码。不依赖 Node API
│   ├── core/
│   │   ├── prisma/              # schema.prisma、migrations、seed.ts
│   │   └── src/
│   │       ├── config.ts        # 环境变量解析
│   │       ├── logger.ts
│   │       ├── errors.ts        # AppError
│   │       ├── db/              # Prisma client + 数据访问函数
│   │       ├── domain/          # 状态机、标准化、去重、预筛、业务服务
│   │       ├── scoring/         # 纯函数：评分、报价、收益
│   │       ├── agent/           # LLM 调用、Prompt、输出 schema
│   │       ├── queue/           # pg-boss 封装、队列定义
│   │       └── events/          # outbox、Webhook 签名与投递
│   ├── skills/                  # Markdown 提示词（只读资源）
│   └── collectors/src/
│       ├── browser/             # BrowserManager、限速、安全检测
│       ├── programmer-inn/
│       ├── zbj/
│       └── test-site/           # 测试用模拟平台
├── fixtures/                    # 平台页面 HTML（.gitignore，脱敏样例可提交）
├── data/                        # 运行时：browser-profiles、postgres（.gitignore）
├── docker-compose.yml
└── .env.example
```

依赖方向：`apps/server → core, shared`；`apps/worker → core, collectors, shared`；`collectors → shared`；`core → shared, skills`；`web → shared`。`core/src/scoring` 不 import `db`，保持纯函数。

## 4. 配置

环境变量由 `core/src/config.ts` 用 Zod 解析。启动时校验失败直接退出，只打印缺失的变量名。

```dotenv
DATABASE_URL=postgresql://order_scout:change_me@127.0.0.1:5432/order_scout
SERVER_PORT=3100                      # 固定监听 127.0.0.1
ADMIN_PASSWORD=                       # Web 登录密码，≥ 12 位
COOKIE_SECRET=                        # ≥ 32 字节随机串
INTEGRATION_TOKEN=                    # OpenClaw 调用用，≥ 32 字节；为空则关闭集成接口

LLM_API=openai-completions            # pi-ai 的 api 类型
LLM_PROVIDER=custom
LLM_BASE_URL=
LLM_MODEL_ID=
LLM_API_KEY=
LLM_MAX_OUTPUT_TOKENS=8000
LLM_TIMEOUT_MS=120000
LLM_DAILY_BUDGET_USD=5
LLM_COST_INPUT_PER_MTOK=0             # 自定义模型的单价（美元/百万 token），用于成本统计
LLM_COST_OUTPUT_PER_MTOK=0
LLM_FAKE=false                        # true 时用 FakeLlm，供 E2E 和本地调试

WEBHOOK_URL=                          # 为空则不投递
WEBHOOK_SECRET=
WEBHOOK_EVENTS=opportunity.qualified,opportunity.expiring,collector.failed

BROWSER_PROFILE_DIR=./data/browser-profiles
RAW_RETENTION_DAYS=90
LOG_LEVEL=info
```

运行时可调的业务参数（权重、目标时薪、关键词、阈值）放 `settings` 表，在设置页修改，不放环境变量。

## 5. 日志与错误

- pino JSON 日志，常用字段：`service`、`requestId`、`jobId`、`sourceCode`、`opportunityId`、`durationMs`、`errorCode`。
- `redact`：`*.password`、`*.cookie`、`*.token`、`*.apiKey`、`headers.cookie`、`headers.authorization`。
- 日志不记录 Prompt 和需求全文，排查时查 `analyses.user_prompt`。
- `AppError(code, message, { httpStatus, retryable })`。worker 中 `retryable=false` 的错误直接失败、不重试。未知异常在 API 层统一返回 `INTERNAL_ERROR`，不带堆栈。错误码见 07-api.md §5。
