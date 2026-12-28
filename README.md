# Order Scout

面向个人的接单决策工具：聚合外包/兼职平台的商机，用 LLM 分析与评分，辅助"要不要接、报多少价"的决策，并在交付后复盘实际收益。不做自动投标、自动报价、自动接单。

设计与实施细节见 `docs/design/`（从 `docs/design/README.md` 读起），研发规则见 `AGENTS.md`。

## 环境要求

- **Node.js ≥ 22**、**pnpm**（`corepack enable` 或 `npm i -g pnpm`）
- **PostgreSQL 15 或 17**，监听 `127.0.0.1:5432`
  - macOS 本地安装即可，不需要 Docker：`brew install postgresql@15 && brew services start postgresql@15`
  - 需要与设计版本一致时用仓库自带的 `docker-compose.yml`（`postgres:17`，端口只绑 `127.0.0.1`）：`docker compose up -d`
- Playwright 浏览器：`pnpm --filter @os/web exec playwright install chromium`。国内网络下载慢时可用镜像：
  `PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright pnpm --filter @os/web exec playwright install chromium`

## 从零启动

```bash
# 1. 创建角色和两个库（dev 用 order_scout，测试用 order_scout_test）
psql postgres -c "CREATE ROLE order_scout LOGIN PASSWORD 'change_me';"
psql postgres -c "CREATE DATABASE order_scout OWNER order_scout;"
psql postgres -c "CREATE DATABASE order_scout_test OWNER order_scout;"
# 用 docker compose 时，initdb 脚本已自动建 order_scout_test，可跳过最后一步

# 2. 安装依赖并生成 Prisma Client
pnpm install
pnpm generate

# 3. 迁移两个库，写入种子数据（偏好、评分策略、来源）
pnpm db:migrate
pnpm db:migrate:test
pnpm db:seed

# 4. 复制 .env.example 为 .env 并填写（见下文"环境变量"）
cp .env.example .env

# 5. 启动 server + worker + web（Web 在 http://127.0.0.1:5174）
pnpm dev
```

登录密码取 `.env` 里的 `ADMIN_PASSWORD`。E2E/本地调试可设 `LLM_FAKE=true` 用 FakeLlm，不需要真实模型。

## 日常命令

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 同时启动 server（3100）、worker、web（5174） |
| `pnpm check` | lint + typecheck + 全部 vitest（提交前必跑） |
| `pnpm test` | 单元 + 集成测试 |
| `pnpm test:unit` / `pnpm test:int` | 只跑单元 / 只跑集成（需测试库已迁移） |
| `pnpm test:e2e` | Playwright E2E（自动拉起 server + web，`LLM_FAKE=true`） |
| `pnpm test:coverage` | 带覆盖率阈值的测试 |
| `pnpm db:migrate` / `pnpm db:migrate:test` | 迁移 dev / 测试库 |
| `pnpm db:seed` | 写入种子数据（可重复执行） |
| `pnpm db:up` | 启动 docker-compose 里的 Postgres |
| `pnpm cli …` | 采集 CLI 与 RL 监测 CLI（见下文） |
| `pnpm try "<需求文本>"` | 手动跑一次真实 LLM 分析（需配置 LLM 环境变量，不进 CI） |

## 来源登录（浏览器采集的前置步骤）

平台采集依赖已登录的浏览器 profile。用 CLI 交互式登录，Cookie 只存在本地 profile，不进日志和代码：

```bash
pnpm cli source:login programmer_inn   # 或 zbj（猪八戒网）
pnpm cli source:capture <code> <url>   # 保存脱敏页面 Fixture 到 fixtures/
pnpm cli source:collect <code>         # 前台执行一次真实采集并打印统计
```

## RL 专家平台监测（战机哨数据源）

`docs/design/10-rl-monitor.md`：RL 专家平台的只读监测——采集、变化判定、快照导出，以及给事业助理用的只读 MCP。状态（2026-12-27）：**T-22 契约与 MCP、T-23 持久化与导出、T-24 采集框架与两站适配器、T-25 调度均已实现并测试**；两站的**项目大厅 / 通知 / 账号识别点仍待负责人登录后现场核对**（见下文「待登录核对」）。

```bash
pnpm cli rl:account add talents_ai [main]   # 绑定平台账号：默认启用、调度关闭
pnpm cli rl:account list                    # 各账号与两个栏目的检查状态
pnpm cli rl:check [site] [account]          # 立即检查一轮（可只查某个站点或账号）
pnpm cli rl:login <site> [account] [--wait]  # 打开该账号的专属浏览器窗口；本人登录后按回车，或加 --wait 等页面自动离开登录页
pnpm cli rl:schedule <site> <on|off>        # 按站点开启 / 关闭定时检查（默认关闭）
pnpm cli rl:export                          # 从数据库导出脱敏快照（原子替换）
pnpm cli rl:report [view] [site]            # 读取快照打印报告：overview|projects|notices|changes|health
```

**登录失效提醒**：账号退回登录页时，除了记一条待登录提醒（问 Career、跑 `pnpm cli rl:account list` 都能看到），还会弹一条 macOS 系统通知「平台 · 浏览器 · 账号别名 · 去登录」，同一次登录失效只弹一次。不想要通知就设 `RL_MONITOR_NOTIFY=false`。

**待登录核对**：TalentsAI 与晓天睿士目前只核实了未登录一侧（入口、登录跳转、登录方式，2026-12-27 用全新配置实测）。项目大厅、通知列表和账号识别点只在登录后可见，按设计不做猜测：采集时如实报告「待现场核对」，不会用猜的选择器去读真实平台。核对步骤：`pnpm cli rl:login talents_ai` 登录 → 告知实现者 → 依据真实页面补齐适配器（`packages/collectors/src/rl/site-adapters/`）。其余六个站点已登记适配器：其中**朗慧的项目列表公开可读，已可采集**；另外五站只核实了未登录一侧，登录后待核对。

检查规则：每个「站点 × 账号」一个专属浏览器配置（`BROWSER_PROFILE_DIR/rl/<site>/<account>`），平台要求 Edge 的站点只用 Edge、不可用时明确报错；未登录 / 被拦截 / 身份无法确认时都不采集、不清空已有结果；验证码与风控后该账号退避一小时。调度默认关闭，时段为上海时间 08:00–23:00，间隔按站点阶段（15 分钟 / 每小时 / 每日）。

只读 MCP 只提供一个工具 `query_rl`，读取快照文件，不打开网页、不执行 SQL：

```bash
pnpm --filter @os/mcp start                 # stdio；读 RL_MONITOR_SNAPSHOT（默认平台路径）
pnpm --filter @os/mcp build                 # 单文件 dist/main.cjs，可不带 node_modules 部署：node dist/main.cjs
```

快照结构与工具入出参以 `docs/design/rl-v1.example.json` 和 `packages/shared/src/rl/` 为准。只保存账号别名、标题、必要摘要、状态、时间、业务 ID 与站内 https 链接；不保存 Cookie、凭据、整页或题目正文。

## 环境变量

全部变量与默认值见 `.env.example`，逐项说明见 `docs/design/01-architecture.md` §4。必需项：`DATABASE_URL`、`ADMIN_PASSWORD`（≥ 12 位）、`COOKIE_SECRET`（≥ 32 字节）；LLM 相关（`LLM_BASE_URL`、`LLM_MODEL_ID`、`LLM_API_KEY` 等）不填则无法自动分析，`LLM_FAKE=true` 可用假模型代替。运行时的业务参数（目标时薪、权重、阈值）在 Web 设置页修改，不走环境变量。

## Webhook

对外集成接口与事件投递（签名验证、payload 示例、接收方实现指引）见 `docs/WEBHOOK.md`。

## 目录结构

```text
apps/
├── server/        # Fastify API + 托管 Web 构建产物
├── web/           # React SPA（商机、来源、任务中心、设置、收益统计）
├── mcp/           # 只读 MCP（query_rl）：事业助理查询 RL 监测快照
└── worker/        # 采集/分析/通知 worker + 采集 CLI + RL 监测 CLI
packages/
├── core/          # 领域模型、评分、Prisma、队列封装
├── shared/        # Zod schema（API、配置、LLM 输出、RL 监测契约）
├── collectors/    # 来源 Adapter（Playwright 采集）
└── skills/        # LLM Skills 提示词
docs/              # PRD、概要设计、分模块设计、WEBHOOK
fixtures/          # 脱敏的页面 Fixture（来源 Adapter 的测试输入）
```

## 当前实现状态

`docs/design/09-tasks.md` 的 T-01 ~ T-21 已全部实现：领域模型与状态机、评分引擎、Agent 分析闭环、手动录入、E2E、Web 各页面（含收益统计）、定时与维护、集成 API 与 Webhook、README 收尾。

**T-13（程序员客栈）与 T-17（猪八戒网）的平台 Adapter 未实现**：需要负责人先用 `pnpm cli source:login` / `source:capture` 提供真实登录态与脱敏 Fixture，之后按 06-collector.md 补 `parseList` / `parseDetail` / `isLoggedIn` / `parseExternalId` / `normalize`。当前可用的来源只有手动录入。
