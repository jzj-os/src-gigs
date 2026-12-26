# 09 实施任务

按编号顺序执行。所有任务都遵循 `AGENTS.md` §2 的 TDD 流程：每条验收条件先写成失败的测试，再实现。

标记 **[需负责人]** 的任务需要负责人参与。实现者先完成能做的部分，然后停下，说明需要负责人提供什么。

## 阶段 0：工程基线

### T-01 Monorepo 与测试基建
- pnpm workspace；01 §3 中全部 apps 和 packages 的空包（`package.json` + `src/index.ts`），包名 `@os/<name>`。
- 根 `tsconfig.base.json`、ESLint（含 server 禁止 import `@os/collectors` 的规则）、Prettier。
- Vitest workspace：单元测试与集成测试分开运行（`test:unit`、`test:int`），`test` 运行两者；`test:coverage` 带 AGENTS.md §2.2 的阈值。
- 根脚本：`dev`、`build`、`lint`、`typecheck`、`test`、`test:coverage`、`test:e2e`、`check`、`cli`。
- GitHub Actions：push 和 PR 时运行 `pnpm check`，集成测试使用 PostgreSQL service container。
- **验收**：写一个示例单元测试，先看到失败，再让它通过；CI 通过；ESLint 能拦截 server 中的 `import '@os/collectors'`（用一个临时文件手动验证后删除）。

### T-02 配置、日志、错误
- `core/src/config.ts`（01 §4 全部变量）、`logger.ts`（redact）、`errors.ts`（AppError）。`.env.example`。
- **验收（测试）**：缺少必需变量时抛错，错误信息只包含变量名、不包含值；`WEBHOOK_URL` 不合规时抛错；redact 后日志中看不到 password、cookie、token。

### T-03 数据库
- `docker-compose.yml`：`postgres:17`，端口只绑定 `127.0.0.1`，启动时创建 `order_scout` 和 `order_scout_test` 两个库。
- 02 的 Prisma schema、首次迁移、种子脚本。种子依赖的 `PreferenceSchema`、`ScoringPolicySchema`、`SourceConfigSchema` 先写入 `packages/shared/src/schemas/`。
- 测试辅助：`core/src/testing/db.ts`（清表）、`factories.ts`。
- **验收（测试）**：三个 schema 的默认值能通过自身校验；种子执行两次结果相同。

### T-04 Server 骨架与认证
- `buildApp(deps)`、错误处理（信封格式）、CSRF 头检查、`/health`、07 §2 的登录与 session、托管 `apps/web/dist`（SPA fallback）。
- `apps/web`：Vite + React + Router + Query + Tailwind，布局、导航、登录页、路由守卫、`api/client.ts`。
- **验收（测试）**：07 §6 中认证与 CSRF 相关用例；`/health` 返回 ok；未知异常返回 `INTERNAL_ERROR` 且不含堆栈。

### T-05 队列与 Worker 骨架
- `core/src/queue/`：pg-boss 初始化、03 §7 的队列定义与 payload schema、`enqueue()`。
- `apps/worker`：注册 handler（先用空实现）、心跳、定时注册、优雅退出（SIGTERM：停止接新任务，最多等待当前任务 30 秒）。
- **验收（测试）**：入队的 maintenance 任务被 handler 收到；同一 singletonKey 重复入队只执行一次；payload 不合 schema 时 enqueue 抛错；心跳写入 worker_heartbeats。

## 阶段 1：领域与评分（不依赖浏览器和 LLM）

### T-06 标准化、去重、预筛
- 03 §2、§3.2、§3.4 的 hash、§4。全部是纯函数。
- **验收（测试）**：03 §2 表中每种输入格式各一个用例；指纹对空白和标点差异不敏感；预筛四条排除规则与规则分类各有用例。

### T-07 状态机与领域服务
- 03 §1 状态机、§3.1/§3.3 去重入库逻辑、§8 服务函数、`appendEvent`。
- **验收（测试）**：状态机全部合法与非法转换（表驱动）；changeStatus 写 decision；转为 accepted 自动创建执行记录；completed 校验交付状态；updateOpportunityFields 记录 userEditedFields；ingestCollected 的新建、更新、跳过用户修改字段、跨来源重复、预筛排除五种路径；事件写入失败时业务变更回滚。

### T-08 评分引擎
- 04 全部内容。纯函数。
- **验收（测试）**：04 §9 全部用例；覆盖率 ≥ 95%。

### T-09 商机 API
- 07 §3.1（`kind=url` 先返回 422，T-14 实现）、`/settings`、`/dashboard` 的 counts 部分。
- **验收（测试）**：07 §6 中商机相关用例；`kind=text` 的标题提取；PUT /settings 校验失败返回 400。

## 阶段 2：Agent 分析闭环

### T-10 Skills 与 Agent 包
- 05 全部内容：`_shared/system.md`、三个 skill 的 SKILL.md 和 rubric.md、llm-client（pi-ai）、FakeLlm、prompt-builder、extractJson、runStructured、三个输出 schema。
- 先写 schema 和测试，再写 SKILL.md（SKILL.md 中的示例 JSON 必须通过 schema）。
- **验收（测试）**：05 §8 中单元测试全部通过。**手动验证**：`pnpm try "<需求文本>"` 使用真实模型输出结果（需要负责人配置 LLM 环境变量）。

### T-11 分析任务
- 03 §5.2 handler、§5.3 rescore_all、每日成本检查。
- **验收（集成测试，FakeLlm）**：录入 → 分析 → analyses、scores、商机冗余列、analyzed 和 qualified 事件都正确；分类置信度低 → needs_review；schema 三次失败 → needs_review；LLM_UNAVAILABLE 触发重试，重试耗尽 → failed；超预算时不调用 LLM 并置为 failed；qualified 事件每个商机只发一次；rescore 后冗余列更新且不发 qualified。

**里程碑**：负责人手动录入一条真实需求，看到结构化报告和可解释评分（此时详情页可以先直接展示 JSON）。

## 阶段 3：采集

### T-12 浏览器框架与模拟站点
- 06 §2 BrowserManager、SafeContext、限速、安全检测。
- 06 §9 的模拟站点和 TestSiteAdapter；06 §4 collection handler；06 §6 失败与暂停；06 §7 的三个 CLI 命令。
- **验收（测试）**：guards 和限速的单元测试；基于模拟站点的集成测试覆盖 06 §9 的全部场景；暂停时写入 collector.failed 事件；连续 3 次可重试失败后暂停。

### T-13 程序员客栈 Adapter **[需负责人]**
- 负责人：执行 `pnpm cli source:login programmer_inn` 登录；用 `source:capture` 保存至少 2 个列表页、5 个详情页（包含已关闭的订单、预算面议的订单）；提供想看的列表 URL。
- 实现者：以 Fixture 为测试输入，先写 parseList、parseDetail、isLoggedIn、parseExternalId、normalize 的测试，再实现。
- **验收**：Fixture 测试通过。**手动验证**：负责人执行 `pnpm cli source:collect programmer_inn` 采集真实数据入库；再执行一次，`itemsCreated=0`。

### T-14 链接录入
- 07 §3.1 `kind=url`、06 §8。
- **验收（集成测试）**：模拟站点 URL 录入 → 采集详情 → 入库 → 分析；无法识别的 URL 返回 422；来源未登录返回 422。

## 阶段 4：Web 工作台

### T-15 Dashboard 与商机列表
- `/dashboard` 完整实现（含 alerts、top）；08 §3.1、§3.2。
- **验收**：`/dashboard` 的集成测试覆盖每个 alert 的触发条件；E2E 用例 1。

### T-16 商机详情与手动录入
- 08 §3.3、§3.4。
- **验收**：E2E 用例 2、3、4。

### T-17 猪八戒网 Adapter **[需负责人]**
- 同 T-13，来源为 `zbj`。
- **验收**：Fixture 测试通过；用两个来源各一份内容相同的 Fixture 验证跨来源重复标记（集成测试）。**手动验证**：真实采集入库。

### T-18 来源管理、任务中心、设置页
- 07 §3.2、§3.3（analyses、outbox-events 接口）；08 §3.5、§3.6、§3.7。
- **验收**：新增接口的集成测试；来源启用前的确认对话框、恢复按钮有组件测试或 E2E 覆盖。

## 阶段 5：调度与集成

### T-19 定时与维护任务
- 03 §7 定时表、来源 cron 同步、03 §1.4 自动过期、`opportunity.expiring`、02 §5 数据保留。
- **验收（测试，假时钟）**：到期商机被标为 expired 并写 decision；expiring 每个商机只发一次；保留规则只清理指定状态；`scheduleEnabled` 切换后 schedule 被同步。

### T-20 集成 API 与 Webhook
- 07 §3.5、§4；`docs/WEBHOOK.md`（事件列表、payload 示例、验签示例代码）。
- **验收**：07 §6 中集成与 Webhook 相关用例；E2E 用例 5、6。

### T-21 收尾
- 08 §3.8 收益统计（P1）、04 §8。
- `README.md`：环境要求、从 clone 到看到 Dashboard 的步骤、日常启动、登录来源、常见问题。
- **验收**：AGENTS.md §6 的最终检查清单全部满足。

## 依赖关系

```mermaid
flowchart LR
  T01 --> T02 --> T03 --> T04 --> T05
  T03 --> T06 --> T07 --> T09
  T03 --> T08 --> T11
  T04 --> T09
  T05 --> T11
  T10 --> T11
  T09 --> T11
  T05 --> T12 --> T13 --> T14
  T12 --> T17
  T11 --> T15 --> T16 --> T18
  T14 --> T16
  T18 --> T19 --> T20 --> T21
  T17 --> T19
```

## RL 扩展（规划，独立于 V1 验收）

参见 [10 RL 专家平台监测](10-rl-monitor.md)。每项按 AGENTS.md 先写失败用例。

### T-22 只读数据契约与 MCP
- 用 rl-v1.example.json 跑通 stdio 初始化、列工具、查询。验收仅有 query_rl，单站过滤无泄漏，未登录与成功空列表可区分。拒绝非法输入和损坏快照。
### T-23 监测持久化与导出
- 迁移测试库，覆盖账号隔离、栏目独立、乱序重放、消失再现。原子导出同一契约，禁止真实投递。
### T-24 两站采集 [需负责人登录]
- 先核实 TalentsAI 和晓天睿士。手动采集两轮与页面逐项核对。验证未登录、挑战页及部分分页失败不会清空基线。
### T-25 调度和扩面
- 默认关闭调度。验证限流、休眠补查、暂停恢复后逐站启用。Edge 独立验证，跨机只同步脱敏快照。
