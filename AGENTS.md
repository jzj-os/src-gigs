# AGENTS.md — 研发规则

本文件给实现 Order Scout 的人和编码 Agent 阅读。开始任何任务前，先读完本文件和 `docs/design/README.md`。

## 1. 工作方式

1. 任务来自 `docs/design/09-tasks.md`，按编号顺序执行，一次只做一个任务。
2. 动手前，先读该任务引用的设计章节。设计没写的行为不要自行发明。确实需要决定时，选最简单的方案，并在提交说明中写明"设计未覆盖：xxx，采用 yyy"。
3. 设计与所安装库的实际 API 不一致（pi-ai、pg-boss、Prisma 等）时，以安装版本的类型定义为准，保持设计意图不变，并在提交说明中记录。
4. 不做任务范围以外的重构和功能。

## 2. TDD 流程（强制）

每个行为都按"红 → 绿 → 重构"推进：

1. **红**：先写一个测试，描述一个行为。运行它，**确认它因为预期的原因失败**（断言失败，不是语法错误或 import 失败）。
2. **绿**：写刚好让这个测试通过的最少代码。运行测试，确认通过，且之前的测试没有被破坏。
3. **重构**：在测试保持全绿的前提下整理代码（消除重复、改善命名、拆分函数）。重构不新增行为。
4. 回到第 1 步，写下一个行为的测试。

规则：
- **没有失败的测试，就不写生产代码。** 例外：纯类型声明、配置文件、Prisma schema、Markdown 提示词、样式。
- 一次只写一个失败的测试，不要一次性写完整个文件的测试再实现。
- 设计文档中带"测试"或"用例"字样的表格是测试清单的起点，从这些用例开始写。
- 修 bug 时，先写一个能复现 bug 的失败测试，再修复。
- 测试只描述可观察的行为（输入 → 输出、状态变化、写入的记录、返回的错误码），不断言私有实现细节。
- 不要为了让测试通过而修改测试的期望值。只有测试本身写错时才能改，并在提交说明中说明原因。
- 不允许 `it.skip`、`it.only`、`describe.skip` 进入提交。

### 2.1 测试分层

| 层 | 文件名 | 依赖 | 用途 |
| --- | --- | --- | --- |
| 单元 | `*.test.ts` | 无 I/O | 纯函数：标准化、指纹、预筛、状态机、评分、Prompt 组装、JSON 提取、HTML 解析、签名 |
| 集成 | `*.int.test.ts` | 测试数据库、本地模拟站点、FakeLlm | 领域服务、数据访问、API 路由、worker handler、采集流程、Webhook 投递 |
| E2E | `apps/web/e2e/*.spec.ts` | 完整启动的 server + worker（`LLM_FAKE=true`） | 08-web.md §5 的关键用户流程 |

- 单元测试优先。能用纯函数表达的逻辑，就抽成纯函数做单元测试，不要放到集成测试里测。
- 集成测试使用独立的测试数据库（`DATABASE_URL` 指向 `order_scout_test`），每个测试文件开始时清空相关表。不 mock Prisma。
- 外部依赖通过参数注入，测试中替换：时钟（`now: () => Date`）、随机数、`sleep`、`LlmClient`（FakeLlm）、`fetch`（Webhook）、`BrowserManager`（集成测试中用真实 Chromium 访问本地模拟站点）。
- 测试不访问真实招聘/外包平台，不调用真实 LLM。`pnpm eval` 和 `pnpm try` 脚本例外，它们需要手动运行，不进 CI。

### 2.2 覆盖率

`pnpm test:coverage` 使用 `@vitest/coverage-v8`，阈值写在 vitest 配置中，不达标时命令失败：

| 范围 | 行 / 分支 |
| --- | --- |
| `packages/core/src/scoring/**` | ≥ 95% |
| 其余 `packages/**`、`apps/server/**`、`apps/worker/**` | ≥ 80% |
| `apps/web/**` | 不设阈值，由 E2E 覆盖关键流程 |

### 2.3 测试写法

- 用 `describe` 描述被测对象，`it` 用中文写行为：`it('预算为"面议"时 min 和 max 都为 null')`。
- 表驱动：同一函数的多组输入用 `it.each`。
- 一个测试只验证一个行为，按 Arrange / Act / Assert 组织。
- 测试数据用工厂函数（`packages/core/src/testing/factories.ts`）生成，只覆盖与当前测试有关的字段。
- 快照测试只用于 Prompt 组装，其他地方用显式断言。

## 3. 提交

- 每个任务至少拆成几个提交，推荐每完成一个"红 → 绿 → 重构"循环或一组紧密相关的循环就提交一次。
- 提交前运行 `pnpm check`（= `lint` + `typecheck` + `test`），全部通过才提交。
- 格式（Conventional Commits）：

```text
<type>(T-xx): <简短描述>

<可选正文：实现内容、偏离设计之处、设计未覆盖的决定>
```

`type` 取 `feat`、`fix`、`test`、`refactor`、`chore`、`docs`。示例：`feat(T-07): 解析"5千-1万"格式的预算`。

- 分支：每个任务一个分支 `task/T-xx-<短名>`，完成后合并到 `main`。`main` 上的每个提交都必须通过 `pnpm check`。

## 4. 编码规范

- TypeScript strict，开启 `noUncheckedIndexedAccess`。不使用 `any`、`@ts-ignore`、非空断言 `!`（测试文件除外）。
- 外部输入一律先用 Zod 解析：HTTP 请求、LLM 输出、HTML 解析结果、环境变量、数据库 JSON 列。
- 不可变：不修改入参对象和数组，用展开或 `map`/`filter` 返回新值。导出的常量数组和对象用 `as const` 或 `readonly`。
- 文件 ≤ 400 行，函数 ≤ 50 行，嵌套 ≤ 4 层。
- 不写魔法数字：阈值、超时、上限放到配置、偏好、策略或命名常量中。
- 错误：抛 `AppError`，带错误码和是否可重试。不吞异常：catch 之后要么处理，要么包装后重新抛出。
- 日志用 `createLogger`，不用 `console.log`（CLI 面向用户的输出除外）。
- 数据库访问只放在 `packages/core/src/db/` 和 `packages/core/src/domain/`。路由处理函数里不直接写 Prisma 查询。
- 命名：文件 kebab-case，类型 PascalCase，函数和变量 camelCase，常量 UPPER_SNAKE_CASE。

## 5. 禁止事项

- 不实现自动投标、自动报价提交、自动联系客户、自动接单。
- 浏览器自动化中：不点击会改变平台状态的按钮，不提交表单，不注入反检测脚本，不修改 User-Agent，不尝试绕过验证码或访问限制。检测到挑战页面就停止。
- 日志、错误信息、API 响应、LLM 提示词中不得出现 Cookie、密码、Token、浏览器 profile 路径。
- 不给 LLM 调用传任何工具。
- server 不 import `@os/collectors`，不调用 LLM。
- 不提交 `.env`、`data/`、未脱敏的 Fixture。
- 前端不使用 `dangerouslySetInnerHTML`。

## 6. 任务完成标准

每个任务结束时逐项确认：

- [ ] 任务的验收条件全部满足，且每一条都有对应的自动化测试（标注"手动验证"的除外）
- [ ] `pnpm check` 和 `pnpm test:coverage` 通过
- [ ] 没有遗留的 `TODO`，除非注明了对应的后续任务编号（`TODO(T-xx)`）
- [ ] 提交说明记录了偏离设计和设计未覆盖之处

最终任务 T-21 额外确认：

- [ ] `pnpm test:e2e` 通过
- [ ] 所有 API 路由有 Zod 入参校验
- [ ] 所有状态变更走领域服务，并写入 decision 或 outbox
- [ ] 所有 LLM 输出经过 schema 校验后才使用
- [ ] 来源暂停、worker 未运行、LLM 超预算在 Web 上有可见提示
- [ ] 按 README 可以从零启动
