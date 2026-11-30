# 负责人操作清单（T-13 / T-17 与上线前验证）

代码已完成 T-01～T-12、T-14～T-21。以下是需要你本人完成的事项。

## 1. LLM 环境变量（T-10 手动验证项）

`.env` 中配置 `LLM_BASE_URL`、`LLM_MODEL_ID`、`LLM_API_KEY`（及可选 `LLM_COST_INPUT_PER_MTOK`/`LLM_COST_OUTPUT_PER_MTOK`，用于每日成本统计），然后验证一次真实模型调用：

```bash
pnpm try "帮我开发一个微信小程序，实现会员管理和积分兑换功能，预算 8000 元，工期 30 天"
```

应输出符合 schema 的 JSON 分析结果。不配置时用 `LLM_FAKE=true` 跑 E2E（已内置 FakeLlm 脚本）。

## 2. 平台 Fixture 与 Adapter（T-13 / T-17，当前阻塞项）

两个平台的页面结构尚未验证，解析器需要你的真实页面快照：

1. 运行 worker 所在的电脑上执行 `pnpm cli source:login programmer_inn`（和 `zbj`），在浏览器里完成登录（含任何验证码），回终端按回车确认。
2. 用 `pnpm cli source:capture <code> "<url>"` 保存：每个平台 ≥2 个列表页、≥5 个详情页（包含已关闭的订单、预算面议的订单）。
3. 把想看的列表 URL 告诉实现者（或直接填进来源管理页的"配置"区 `listUrls`），并提供登录后页面的 URL 特征。
4. 快照就位后，实现者按 `fixtures/` 中的 HTML 编写 `parseList/parseDetail/isLoggedIn/parseExternalId`（全部离线可测），再由你执行 `pnpm cli source:collect <code>` 真实采集验证：第一次应入库，第二次 `itemsCreated=0`。

## 3. 定时采集

默认关闭（`scheduleEnabled=false`）。开启前请自行确认平台服务条款允许自动访问，然后在来源管理页开启（有确认对话框）。`config.minIntervalMs` 默认 8 秒 + 0–4 秒随机抖动，如需更保守可调大。

## 4. 部署常驻

- `docker compose up -d`（或已有 Homebrew postgres）→ `pnpm db:migrate` → `pnpm db:seed`
- `pnpm start:server` 与 `pnpm start:worker` 常驻（建议用 launchd/pm2 包一层；V1 未做开机自启配置）
- `.env` 中务必设置：`ADMIN_PASSWORD`（≥12 位）、`COOKIE_SECRET`（≥32 字节）、`INTEGRATION_TOKEN`（≥32 字节，OpenClaw 对接用）、`WEBHOOK_URL`+`WEBHOOK_SECRET`（如需推送）

## 5. OpenClaw 对接

`docs/WEBHOOK.md` 有事件列表、签名算法和 Node 验签示例；集成接口见 `docs/design/07-api.md` §3.5（Bearer `INTEGRATION_TOKEN`）。集成接口不能标记"已接单"，接单必须在 Web 上确认。

## 6. 已知限制（记录在案）

- 商机列表的"八戒兼职" tab 指向规划中的 `zbj_jianzhi` 来源（jianzhi.zbj.com）：匿名状态下列表抓不到数据，接入采集需要先在弹窗浏览器里登录一次八戒兼职，并确认其 IT 互联网类目里有值得接的活（目前以线下零工为主）。UI 已就位，显示"待接入"提示
- E2E 与集成测试共用 `order_scout_test` 库，不要并行运行 `pnpm test` 和 `pnpm test:e2e`
- 列表"不是重复"按钮未实现（07 未定义清除重复的 API）；筛选中预算区间/发布时间区间未做（API 无对应参数）——均为记录在案的 V1 裁剪

## 7. 2026-11-29 实施更新

- T-13/T-17 已完成：客栈 Adapter 指向 job.proginn.com 兼职招聘（原需求大厅已下线，qinglite.cn 为内容社区）；猪八戒 Adapter 指向需求大厅 /xq/ 类目页。URL 规则已用真实页面校正（原 source-urls.ts 占位规则已删除）
- 猪八戒有 headless 反爬：来源配置 `headedCollection: true` 走有头浏览器（弹窗属预期）；风控验证页出现时需人工过一次（`source:login` 同款流程），通过后会话 cookie 有效期内采集免验证
- guards 对"获取验证码/发送验证码"按钮文本做了误报豁免（zbj 正常页含该文案）；"需求已关闭"占位详情页按跳过处理（DETAIL_CLOSED）
- 来源扫描频率现为每小时整点（`0 * * * *`），列表排序建议用发布时间序（如 `/xq/wzkf/r4/`），默认"综合"排序会浮出 2023 年僵尸单
