# 06 采集设计

代码位置：`packages/collectors/src/`。只在 worker 进程（含 cli）中运行。

## 1. 边界

- 两个平台的页面结构、可见字段、是否有官方接口，目前**都未验证**（PRD §9）。本设计只定义框架、接口和安全规则。平台解析器要等负责人提供 Fixture 后再写（09-tasks.md T-13、T-17）。
- 开启定时采集前，负责人需自行确认平台服务条款允许。来源默认 `enabled=false`、`scheduleEnabled=false`。
- 遇到验证码、滑块、风控提示、"访问过于频繁"等页面：**立即停止，不重试，不规避**，来源标记暂停，等待人工处理。
- 采集只读。只做导航、滚动和读取 DOM；不点击投标、联系、收藏等按钮，不提交任何表单。

## 2. 浏览器

`browser/browser-manager.ts`

```typescript
export interface BrowserManager {
  /** 打开来源专属的持久化上下文，fn 结束后关闭。同一来源同时只能有一个。 */
  withContext<T>(sourceCode: string, opts: { headed: boolean }, fn: (ctx: SafeContext) => Promise<T>): Promise<T>;
}
```

- `chromium.launchPersistentContext(\`${BROWSER_PROFILE_DIR}/${sourceCode}\`)`，目录权限 `0700`，每个来源一个 profile，不与本机日常使用的 Chrome 共享。
- 使用 Playwright 默认配置，`locale: 'zh-CN'`、`timezoneId: 'Asia/Shanghai'`。不修改 User-Agent，不注入反检测脚本，不用 stealth 插件。
- 同一来源互斥：进程内用 Map 加锁。CLI 和 worker 之间不加锁。Chromium 本身不允许两个进程打开同一个 profile，第二个启动会报错，报错时提示"该来源正在被使用，请稍后再试"。

### 2.1 SafeContext

Adapter 拿不到原始的 Playwright 对象，只能用这个受限接口：

```typescript
export interface SafeContext {
  /** 导航并返回页面 HTML。依次执行：域名白名单检查 → 等待限速 → goto → 安全检测（§2.3） */
  fetchHtml(url: string, opts?: { scrollToBottom?: boolean }): Promise<{ url: string; html: string }>;
}
```

接口只返回 HTML，所有解析都基于 HTML 字符串用 cheerio 做。在线采集和 Fixture 测试因此共用同一套解析代码。

### 2.2 限速

按来源独立计数：
- 两次导航至少间隔 `config.minIntervalMs`（默认 8000，最小 3000），另加 0–4000ms 随机等待。
- 单次任务最多导航 `config.maxPagesPerRun` 次（默认 30）。达到上限后正常结束，不算失败。

### 2.3 安全检测 `browser/guards.ts`

每次导航后执行：

| 判定 | 错误码 | 可重试 |
| --- | --- | --- |
| HTTP 403、429 | `ACCESS_RESTRICTED` | 否 |
| HTTP 5xx、导航超时 | `SOURCE_UNAVAILABLE` | 是 |
| 页面文本含 `验证码`、`安全验证`、`滑动验证`、`访问过于频繁`、`异常访问`，或 Adapter 的 `challengeSelectors` 命中 | `CHALLENGE_DETECTED` | 否 |
| 当前 URL 匹配 Adapter 的 `loginUrlPattern` | `SESSION_EXPIRED` | 否 |
| 最终 URL 的 host 不在 `allowedHosts` 中 | `UNEXPECTED_REDIRECT` | 否 |

## 3. Adapter 接口

`collectors/types.ts`

```typescript
export interface SourceAdapter {
  readonly sourceCode: string;
  readonly allowedHosts: readonly string[];
  readonly loginUrl: string;
  readonly loginUrlPattern: RegExp;
  readonly challengeSelectors: readonly string[];
  readonly sessionCheckUrl: string;                  // 只有登录后才能正常访问的页面

  /** 以下都是纯函数：输入 HTML，不访问网络 */
  isLoggedIn(html: string): boolean;
  parseList(html: string, pageUrl: string): RawListItem[];
  parseDetail(html: string, pageUrl: string): RawDetail;
  normalize(list: RawListItem | null, detail: RawDetail, now: Date): NormalizedOpportunity;
  parseExternalId(url: string): string | null;       // 非本平台订单 URL 返回 null
}

export type RawListItem = {
  externalId: string; url: string; title: string;
  budgetText?: string; publishedText?: string; tags?: string[]; statusText?: string;
};

export type RawDetail = {
  externalId: string; url: string; title: string;
  descriptionText: string;      // 需求描述
  contentText: string;          // 详情主体全部文本
  budgetText?: string; durationText?: string; deadlineText?: string; publishedText?: string;
  tags?: string[]; statusText?: string;
  sourceClosed: boolean;        // 平台显示已结束、已关闭或已选标
};
```

`NormalizedOpportunity` 定义在 `packages/shared`，字段对应 `opportunities` 表的可写字段，另加 `externalId` 和 `sourceClosed`。

Adapter 只负责 HTML → 数据。导航、限速、错误处理由通用的采集流程负责（§4）。每个 Adapter 都可以完全用 Fixture 测试。

结构异常检测：`parseList` 返回 0 项，或超过一半的项缺少 `externalId`/`title` 时，抛 `PAGE_STRUCTURE_CHANGED`（不可重试）。

每个平台一个目录：

```text
collectors/src/programmer-inn/
├── adapter.ts        # 实现 SourceAdapter
├── selectors.ts      # 全部 CSS 选择器常量
└── adapter.test.ts   # 读取 fixtures/programmer_inn/*.html
```

## 4. 采集流程 `apps/worker/src/handlers/collection.ts`

```text
handleCollection({ sourceCode, trigger, url? })
 1. 读取来源。trigger=schedule 且（未启用 或 已暂停）→ 结束
 2. 插入 collection_task(running)
 3. withContext(sourceCode, headed=false):
    a. fetchHtml(sessionCheckUrl)，isLoggedIn 为 false → SESSION_EXPIRED
       更新 sources.session_status
    b. url 非空（手动录入链接）：fetchHtml(url) → parseDetail → normalize → ingest，结束
    c. 对 config.listUrls 中的每个 URL：fetchHtml → parseList，合并去重，取前 config.maxItemsPerRun 条
    d. 对每个列表项：
         已存在且 lastSeenAt 在 24 小时内 → 只更新 lastSeenAt
         否则 fetchHtml(详情) → parseDetail → normalize → domain.ingestCollected
         单条详情失败：detailFailed++，继续（§2.3 中不可重试的错误除外，直接中止）
 4. 更新 collection_task 的状态和统计：detailFailed>0 → partial
 5. 成功：consecutive_failures=0，last_collected_at=now。失败：按 §6 处理
```

## 5. 来源配置

`packages/shared/src/schemas/source-config.ts`：

```typescript
export const SourceConfigSchema = z.object({
  listUrls: z.array(z.string().url()).max(10).default([]),
  maxItemsPerRun: z.number().int().min(1).max(100).default(20),
  maxPagesPerRun: z.number().int().min(1).max(100).default(30),
  minIntervalMs: z.number().int().min(3000).default(8000),
  scheduleCron: z.string().default('0 9,13,18 * * *'),
});
```

`listUrls` 为空时，启用来源或手动采集返回 409 `SOURCE_NOT_CONFIGURED`。负责人在 T-13/T-17 时提供实际要看的列表 URL。

## 6. 失败与暂停

| 错误码 | 处理 |
| --- | --- |
| `SESSION_EXPIRED` | session_status=logged_out，暂停："登录已失效" |
| `CHALLENGE_DETECTED` | session_status=challenge，暂停："出现验证页面" |
| `ACCESS_RESTRICTED` | 暂停："访问受限（HTTP xxx）" |
| `UNEXPECTED_REDIRECT` | 暂停："跳转到非预期域名" |
| `PAGE_STRUCTURE_CHANGED` | 暂停："页面结构变化，需更新解析器" |
| 其他（可重试） | consecutive_failures++，达到 3 次时暂停："连续失败 3 次" |

暂停 = 设置 `paused_reason`，并在同一事务中写 `collector.failed` 事件。已暂停的来源不执行定时采集，手动采集返回 409 `SOURCE_PAUSED`。

恢复方式：`source:login` 成功后自动恢复，或在来源管理页点"恢复"。

## 7. CLI

`apps/worker/src/cli/`：

| 命令 | 作用 |
| --- | --- |
| `pnpm cli source:login <code>` | headed 打开来源，导航到 `loginUrl`。用户在浏览器里完成登录（含任何验证）后回终端按回车，程序检查登录状态并打印结果；登录成功则清除暂停 |
| `pnpm cli source:capture <code> <url>` | headed 打开 url，用户确认页面加载完整后按回车，保存 HTML 到 `fixtures/<code>/<timestamp>.html`。保存前删除 `<script>` 标签，手机号（`1[3-9]\d{9}`）和邮箱替换为 `***` |
| `pnpm cli source:collect <code>` | 前台执行一次采集并打印统计，不经过队列 |

CLI 不读取、不打印 Cookie。账号密码只在浏览器页面里输入，程序接触不到。

Web 来源管理页对未登录或已暂停的来源显示提示："在运行 worker 的电脑上执行 `pnpm cli source:login <code>`"。

## 8. 手动录入链接

`POST /opportunities { kind: 'url' }`：依次用各 Adapter 的 `parseExternalId` 匹配。匹配到且该来源 `session_status=logged_in` → 入队 `collection { url }`，返回 202。否则返回 422 `URL_NOT_COLLECTABLE`，前端提示改为粘贴文本。

server 不能 import collectors，所以 `parseExternalId` 需要的 URL 规则（每个来源一个正则）放在 `packages/shared/src/source-urls.ts`，Adapter 也引用这份规则。

## 9. 测试

| 类型 | 内容 |
| --- | --- |
| 单元 | 各 Adapter 的 parseList / parseDetail / normalize / parseExternalId / isLoggedIn，基于 Fixture；guards；限速（注入假时钟和假 sleep） |
| 集成 | `collectors/src/test-site/`：一个本地 Fastify 服务模拟平台，提供正常列表、详情、302 跳登录页、403、含"验证码"的页面、空列表。配一个 `TestSiteAdapter`，`allowedHosts=['127.0.0.1']`。逐个场景验证任务状态、错误码和来源暂停 |
| 禁止 | 测试中不访问真实平台 |
