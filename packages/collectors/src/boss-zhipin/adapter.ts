import * as cheerio from 'cheerio';
import { z } from 'zod';

import { AppError, cleanText, normalizeTags, parseBudget } from '@os/core';

import { PAGE_STRUCTURE_CHANGED } from '../codes';
import type { SafeContext } from '../browser/safe-context';
import type { RawListItem, SourceAdapter } from '../types';

import {
  BOSS_ZHIPIN_SELECTORS,
  BOSS_ZHIPIN_LIST_URL,
  buildKeywordSearchUrl,
  isKeywordSearchUrl,
} from './selectors';

// 职位详情 URL：https://www.zhipin.com/job_detail/<id>.html，
// ID 为字母数字并含 - _（如 86c9ddaae013d5770nJ93d28FVVQ、2d28cd38db05b87003xz2Nu_ElJX）
const JOB_URL_PATTERN = /^https?:\/\/(?:www\.)?zhipin\.com\/job_detail\/([0-9a-zA-Z_-]+)\.html/;

// window._jobInfo：点击 a.job-name 后由页面 JS 写入的全局明文数据。
// 详情采集禁止解码列表页 kanzhun-mix 混淆字体，薪资以 salaryDesc 为准。
const JobInfoSchema = z.object({
  jobName: z.string().min(1),
  salaryDesc: z.string(),
  postDescription: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
  experienceName: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
  degreeName: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
  locationName: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
  address: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
  showSkills: z
    .array(z.string())
    .nullish()
    .transform((v) => v ?? []),
  jobStatusDesc: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
});

type JobInfo = z.infer<typeof JobInfoSchema>;

function parseJobInfo(html: string): JobInfo {
  const trimmed = html.trimStart();
  if (!trimmed.startsWith('{')) {
    // 直接 goto /job_detail/… 会被平台弹回列表，拿到 HTML 而不是交互采集数据
    throw new AppError(
      PAGE_STRUCTURE_CHANGED,
      '详情数据缺失（平台可能弹回了列表页），需走交互式采集',
      { retryable: false },
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed) as unknown;
  } catch {
    throw new AppError(PAGE_STRUCTURE_CHANGED, '详情数据不是预期的 JSON，需更新解析器', {
      retryable: false,
    });
  }
  const result = JobInfoSchema.safeParse(parsed);
  if (!result.success) {
    throw new AppError(PAGE_STRUCTURE_CHANGED, '详情数据缺少必需字段，需更新解析器', {
      retryable: false,
    });
  }
  return result.data;
}

function textOrUndefined(text: string): string | undefined {
  const cleaned = cleanText(text);
  return cleaned === '' ? undefined : cleaned;
}

// 列表卡片的公司与区域补进标签，便于 UI 展示（详情页不再重复采集公司）
function parseListItems($: cheerio.CheerioAPI, pageUrl: string): RawListItem[] {
  const items: RawListItem[] = [];
  $(BOSS_ZHIPIN_SELECTORS.listItemCard).each((_, element) => {
    const card = $(element);
    const href = card.find(BOSS_ZHIPIN_SELECTORS.listItemTitle).attr('href') ?? '';
    const absoluteUrl = new URL(href, pageUrl).toString();
    const externalId = JOB_URL_PATTERN.exec(absoluteUrl)?.[1];
    const title = cleanText(card.find(BOSS_ZHIPIN_SELECTORS.listItemTitle).text());
    if (externalId === undefined || title === '') return;
    const tags = card
      .find(BOSS_ZHIPIN_SELECTORS.listItemTag)
      .map((_i, tag) => cleanText($(tag).text()))
      .get()
      .filter((tag) => tag !== '');
    const bossName = cleanText(card.find(BOSS_ZHIPIN_SELECTORS.listBossName).text());
    const location = cleanText(card.find(BOSS_ZHIPIN_SELECTORS.listCompanyLocation).text());
    if (bossName !== '') tags.push(`公司:${bossName}`);
    if (location !== '') tags.push(`位置:${location}`);
    items.push({ externalId, url: absoluteUrl, title, tags: tags.length > 0 ? tags : undefined });
  });
  return items;
}

// 平台显示已下线/已关闭的文案标记（jobStatusDesc，如"最新"）
const CLOSED_MARKERS = ['已下线', '已关闭', '已结束'] as const;

// 详情键值标签：经验/学历/地点/状态/地址 + 技能数组（06 §4.4 标签透出）
function jobInfoTags(info: JobInfo): string[] {
  const pairs = [
    ['经验', info.experienceName],
    ['学历', info.degreeName],
    ['地点', info.locationName],
    ['状态', info.jobStatusDesc],
    ['地址', info.address],
  ];
  return [
    ...pairs.flatMap(([key, value]) => (value === '' ? [] : [`${key}:${value}`])),
    ...info.showSkills.filter((skill) => cleanText(skill) !== ''),
  ];
}

// 交互式详情：点击卡片里的 a.job-name（点 li 中心不触发）→ 等待
// window._jobInfo 出现且 encryptId 匹配目标条目（面板可能残留上一条的
// 数据）→ 读取 → 返回 JSON 字符串交给 parseDetail。不做面板关闭等
// 会改变页面状态的额外操作，下一次点击自然切换面板。
async function collectJobDetail(ctx: SafeContext, item: RawListItem): Promise<string> {
  await ctx.clickInPage(`a.job-name[href*="${item.externalId}"]`);
  const info = await ctx.waitForPageState((expectedId) => {
    const state = (window as unknown as { _jobInfo?: unknown })._jobInfo;
    if (
      typeof state === 'object' &&
      state !== null &&
      (state as { encryptId?: unknown }).encryptId === expectedId
    ) {
      return state;
    }
    return null;
  }, item.externalId);
  return JSON.stringify(info);
}

// Boss直聘（www.zhipin.com）兼职 Adapter。风控要求用户手动启动的真实
// Chrome（来源 config.cdpEndpoint 指向其调试端口），采集器通过 CDP 搭车；
// 列表页薪资是 kanzhun-mix 混淆字体，禁止解码，预算以详情 salaryDesc 为准。
export function createBossZhipinAdapter(): SourceAdapter {
  return {
    sourceCode: 'boss_zhipin',
    allowedHosts: ['www.zhipin.com', 'zhipin.com'],
    loginUrl: 'https://www.zhipin.com/web/user/?ka=header-login',
    loginUrlPattern: /\/web\/user\//,
    // 同 zbj：无独立验证码选择器，风控关键词由 guards 覆盖
    challengeSelectors: [],
    // 页面只响应受信任事件（合成 el.click() 被忽略），且兼职期望 tab 是
    // 开关式——受信任+合成双重点击会把开关切回（曾导致采集连续超时）
    trustedClicks: true,
    sessionCheckUrl: BOSS_ZHIPIN_LIST_URL,
    // 列表页由前端渲染，fetchHtml 等卡片出现后再取内容；
    // 滚动加载（无翻页 URL），fetchHtml 滚到底部加载全部条目
    readySelector: BOSS_ZHIPIN_SELECTORS.listItemCard,
    scrollForFullList: true,
    // 加载后点击"兼职"期望 tab：泛关键词搜索命中的是店员/客服类兼职，
    // 期望 tab 才是用户求职画像匹配的 AI/软件类兼职（客户端状态，无 URL，
    // 每次加载后都要重新点击）
    afterListReady: async (page) => {
      // 关键词搜索页（?query=…）：搜索本身已过滤到技术岗，不点"兼职"
      // 期望 tab（tab 是期望切换，在关键词页点击会改变过滤状态）
      if (isKeywordSearchUrl(page.url())) {
        return;
      }
      // 会话检查页可能没有该 tab（未登录跳登录页），没有就跳过
      if ((await page.$(BOSS_ZHIPIN_SELECTORS.partTimeExpectTab)) === null) {
        return;
      }
      const alreadyActive = await page.evaluate(
        () => document.querySelector('div.part-time-expect')?.classList.contains('active') === true,
      );
      if (!alreadyActive) {
        await page.click(BOSS_ZHIPIN_SELECTORS.partTimeExpectTab, { trustedOnly: true });
        // 列表异步替换：等 tab 高亮 + 卡片重新渲染
        await page.waitForFunction(
          () =>
            document.querySelector('div.part-time-expect')?.classList.contains('active') === true,
          undefined,
          { polling: 200, timeout: 10000 },
        );
        await page.waitForSelector(BOSS_ZHIPIN_SELECTORS.listItemCard, {
          state: 'attached',
          timeout: 10000,
        });
        await page.waitForTimeout(1000);
      }
    },
    // 公开列表页含职位卡片即视为会话正常（未登录会被拦截看不到卡片）
    isLoggedIn: (html) => BOSS_ZHIPIN_SELECTORS.listItemCardPattern.test(html),
    parseList: (html, pageUrl) => {
      const $ = cheerio.load(html);
      const items = parseListItems($, pageUrl);
      const total = $(BOSS_ZHIPIN_SELECTORS.listItemCard).length;
      // 06 §3：返回 0 项，或超过一半的项缺少 externalId/title 时抛结构变化
      if (items.length === 0 || items.length * 2 < total) {
        throw new AppError(PAGE_STRUCTURE_CHANGED, '页面结构变化，需更新解析器', {
          retryable: false,
        });
      }
      return items;
    },
    parseDetail: (html, pageUrl) => {
      const info = parseJobInfo(html);
      const tags = jobInfoTags(info);
      const closed = CLOSED_MARKERS.some((marker) => info.jobStatusDesc.includes(marker));
      return {
        externalId: JOB_URL_PATTERN.exec(pageUrl)?.[1] ?? info.jobName,
        url: pageUrl,
        title: cleanText(info.jobName),
        descriptionText: info.postDescription,
        contentText: info.postDescription,
        budgetText: textOrUndefined(info.salaryDesc),
        tags: tags.length > 0 ? tags : undefined,
        sourceClosed: closed,
      };
    },
    collectDetail: collectJobDetail,
    // 关键词搜索入口：来源配置 searchKeywords 的每个关键词转成 ?query= URL
    buildSearchUrls: (keywords) => keywords.map((keyword) => buildKeywordSearchUrl(keyword)),
    // 站点不暴露发布时间，now 无需使用（publishedAt 恒为 null）
    normalize: (list, detail) => {
      const budgetText = detail.budgetText ?? list?.budgetText;
      const budget = budgetText === undefined ? null : parseBudget(budgetText);
      return {
        externalId: detail.externalId,
        sourceUrl: detail.url,
        title: detail.title,
        description: detail.descriptionText,
        detailText: detail.contentText,
        budgetMinCents: budget?.minCents ?? null,
        budgetMaxCents: budget?.maxCents ?? null,
        budgetText: budget?.text ?? null,
        durationDays: null,
        publishedAt: null,
        deadlineAt: null,
        tags: normalizeTags([...(list?.tags ?? []), ...(detail.tags ?? [])]),
        sourceClosed: detail.sourceClosed,
      };
    },
    parseExternalId: (url) => JOB_URL_PATTERN.exec(url)?.[1] ?? null,
    // 翻页未探明：列表页 15 卡/页，body 滚动不加载更多；内部滚动容器
    // 是否加载更多待真实验证，首轮只采第一页。
    // TODO(boss-zhipin-pagination)
  };
}

export { BOSS_ZHIPIN_SELECTORS, BOSS_ZHIPIN_LIST_URL };
