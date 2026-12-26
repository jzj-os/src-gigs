# Order Scout V1 详细设计

- 版本：V1.1-DD（2026-11-28，简化版）
- 输入：`../Order-Scout-V1-PRD.md`、`../Order-Scout-V1-概要设计.md`（下称 HLD）
- 读者：实现者（人或编码 Agent）与项目负责人

本目录是 V1 的实现依据。PRD 定义"做什么"，本设计定义"怎么做"。HLD 与本设计冲突时以本设计为准。不要从 PRD 或 HLD 中自行补充本设计没有提到的功能。研发流程和编码规则见 [../../AGENTS.md](../../AGENTS.md)。

## 文档索引

| 文件 | 内容 |
| --- | --- |
| [01-architecture.md](01-architecture.md) | 进程、技术栈、目录结构、配置、日志 |
| [02-data-model.md](02-data-model.md) | Prisma Schema（10 张表）、种子、保留策略 |
| [03-domain.md](03-domain.md) | 状态机、标准化、去重、预筛、处理流程、事件、队列 |
| [04-scoring.md](04-scoring.md) | 评分维度、报价与收益公式、推荐规则 |
| [05-agent.md](05-agent.md) | LLM 调用（pi-ai）、Skill 文件、Prompt、输出 Schema |
| [06-collector.md](06-collector.md) | 浏览器、Adapter 接口、限速、安全停止、CLI |
| [07-api.md](07-api.md) | REST 端点、认证、Webhook |
| [08-web.md](08-web.md) | 页面与交互 |
| [09-tasks.md](09-tasks.md) | 21 个实施任务，按顺序执行 |
| [10-rl-monitor.md](10-rl-monitor.md) | 战机哨 RL 数据源扩展（提案） |

## 相对 HLD 的调整

每项给出原因，负责人可以推翻。

| # | HLD 方案 | 本设计 | 原因 |
| --- | --- | --- | --- |
| D1 | Redis + BullMQ | pg-boss（基于 PostgreSQL 的队列） | 单用户、低吞吐，少一个有状态服务；持久化、重试、cron、单例键都内置 |
| D2 | web / api / collector / agent / scheduler 五个应用 | server 和 worker 两个进程；后端代码合并为 `core`、`collectors`、`shared` 三个包 | 个人项目，少包少进程。模块边界靠 `core` 内的目录和 lint 规则保持 |
| D3 | Next.js | Vite + React SPA，由 Fastify 托管 | 工作台不需要 SSR；同源部署，免 CORS |
| D4 | 单个 `status` 混合分析进度与决策 | 拆成 `status`（人工决策）和 `analysisStatus`（分析进度） | 原状态机要求先分析才能跟进，且缺少 PRD 的"暂缓观察" |
| D5 | Pi Agent Runtime + 工具 | 用 `@mariozechner/pi-ai` 做无工具的单轮调用，输出 JSON 后用 Zod 校验 | 分析所需数据都由系统提供，不需要工具。不给工具是对 Prompt 注入最直接的防护 |
| D6 | LLM 输出报价和收益 | 报价、收益、时薪全部由代码计算；LLM 只给工时、覆盖率和各维度等级 | PRD 4.5 要求报价按工作量、风险缓冲、目标时薪计算 |
| D7 | 浏览器跑在 Docker 内 | worker 在宿主机运行，Docker 只跑 PostgreSQL | 人工登录需要有界面的浏览器 |
| D8 | 跨平台去重由应用层进一步判断 | 只做精确指纹匹配，标记重复，不自动合并 | 模糊去重误判代价高，V1 数据量小 |
| D9 | 规则 + LLM 分类，混合型双路分析 | 关键词规则分类，不确定时调用一次 LLM 分类；不做双路分析 | 双路分析成本翻倍 |
| D10 | Web 端人工登录入口 | CLI 命令打开浏览器登录 | 浏览器开在 worker 所在机器上 |
| D11 | 多用户表、Session 表、API Token 表、Webhook 订阅表 | 单个管理员密码和一个集成 Token 放在环境变量；一个 Webhook 目标 | V1 只有一个用户、一个 OpenClaw 接收方 |
| D12 | jobs 表、原始数据表、修正记录表、评分策略版本表 | 不建。任务中心直接读 collection_tasks、analyses、outbox_events；原始正文存在商机表；每个 Score 保存计算时的设置快照 | 这些表在 V1 只是重复记录 |

## 设计假设（负责人未确认前按此实现）

| # | 假设 | 影响 |
| --- | --- | --- |
| A1 | 部署在负责人的 macOS 电脑上常驻运行，server 只监听 `127.0.0.1` | 01、07 |
| A2 | 只有一个用户 | 07 |
| A3 | LLM 通过 pi-ai 支持的任一提供商接入，模型由环境变量配置 | 05 |
| A4 | 默认目标时薪 200 元/小时、最低预算 1000 元、风险缓冲 20%，平台费率程序员客栈 10%、猪八戒 20%，都可在设置页修改 | 04 |
| A5 | 两个平台的页面结构未知。负责人登录后用 `source:capture` 保存页面 HTML，实现者基于这些 Fixture 编写解析器 | 06、09 |
| A6 | 定时采集默认关闭，负责人核实平台规则后手动开启 | 06 |
| A7 | 货币只有人民币，金额以"分"为单位的整数存储 | 02、04 |
