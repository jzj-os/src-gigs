# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 必读文件

- `AGENTS.md` — 研发规则（TDD 流程、测试分层、提交规范、编码规范、禁止事项）。开始任何任务前必须先读它和 `docs/design/README.md`。
- `docs/design/` — 全部设计文档（00–09），任务清单在 `docs/design/09-tasks.md`，按编号顺序执行。设计没写的行为不要自行发明。

## 常用命令

```bash
pnpm dev            # 同时启动 server + worker + web（开发模式）
pnpm check          # lint + typecheck + test，提交前必须全绿
pnpm test           # 全部 vitest 测试
pnpm test:unit      # 仅单元测试
pnpm test:int       # 仅集成测试（需要 order_scout_test 测试数据库）
pnpm test:coverage  # 带覆盖率阈值（scoring ≥95%，其余 ≥80%），不达标即失败
pnpm test:e2e       # Playwright E2E（需完整启动 server + worker，LLM_FAKE=true）
pnpm db:up          # docker compose 启动 Postgres
pnpm db:migrate     # prisma migrate deploy
pnpm db:seed        # prisma db seed
pnpm try "<文本>"   # 手动用真实 LLM 跑一次 project 分析（不进 CI）
```

运行单个测试文件：`pnpm vitest run <path>`；单个用例加 `-t "<用例名>"`。集成测试需要先 `pnpm db:up` 并执行 `pnpm db:migrate:test`。

## 架构

pnpm monorepo，Node ≥22，TypeScript strict（`noUncheckedIndexedAccess`）。

```text
packages/shared    Zod schema、枚举、API envelope（含 LLM 输出 schema，评分和前端共用）
packages/core      Prisma 数据访问（db/）、领域服务（domain/）、评分（scoring/）、
                   LLM agent（agent/，唯一 import pi-ai 的地方是 agent/llm-client.ts）、
                   pg-boss 队列封装（queue/）
packages/collectors 浏览器自动化采集适配器（仅 worker 可用）
packages/skills    LLM 提示词 Markdown（_shared/system.md + 各 skill 的 SKILL.md/rubric.md）
apps/server        Fastify API（不 import @os/collectors，不调用 LLM）
apps/worker        pg-boss worker：采集、分析（调 LLM）、webhook 投递、CLI
apps/web           React + Vite 前端
```

关键流程（商机分析，`apps/worker/src/handlers/analysis.ts`）：
幂等读取 → 置 running → 当日预算检查 → 分类（forceCategory → 用户指定 → 预筛规则 → LLM classify）→ 项目/自动化分析（LLM）→ 评分 → 单一事务落库。每次 LLM 调用在 `analyses` 表写一行（attempts/tokens/cost 累加修复重试）。

状态变更必须走领域服务（`packages/core/src/domain/services/`）并写 decision 或 outbox；数据库访问只放在 `packages/core/src/db/` 和 `domain/`。

## 硬性约束（节选自 AGENTS.md §5，完整版见该文件）

- 不给 LLM 调用传任何工具；所有 LLM 输出必须过 Zod schema 校验后才使用。
- 不实现自动投标/报价/联系客户；浏览器自动化不改变平台状态、不绕过限制。
- 外部输入（HTTP、LLM 输出、HTML、环境变量、DB JSON 列）一律先 Zod 解析。
- 不提交 `.env`、`data/`、未脱敏 fixture；日志/报错/提示词中不得出现 Cookie、密码、Token。
- 不可变数据模式；文件 ≤400 行；禁止 `any`、`@ts-ignore`、非空断言（测试除外）。
