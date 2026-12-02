import * as cheerio from 'cheerio';

// 增量采集的翻页支持（设计扩展，2026-11-30）：猪八戒系与客栈列表均用
// Element UI 分页器（button.btn-next，disabled 表示到最后一页）。
// 下一页 URL 不取自 DOM 链接（Element UI 分页按钮无 href），而是把当前
// URL 的 page 查询参数 +1 生成。
export function hasNextPager(html: string): boolean {
  const $ = cheerio.load(html);
  const next = $('.el-pagination button.btn-next');
  return next.length > 0 && next.attr('disabled') === undefined;
}

export function nextPageUrlOf(html: string, pageUrl: string): string | null {
  if (!hasNextPager(html)) {
    return null;
  }
  const url = new URL(pageUrl);
  const current = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
  url.searchParams.set('page', String(Number.isNaN(current) ? 2 : current + 1));
  return url.toString();
}
