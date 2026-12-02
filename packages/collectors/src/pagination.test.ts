import { describe, expect, it } from 'vitest';

import { hasNextPager, nextPageUrlOf } from './pagination';

describe('列表翻页（Element UI btn-next 模式，增量采集用）', () => {
  const withNext = '<div class="el-pagination"><button type="button" class="btn-next"></button></div>';
  const exhausted =
    '<div class="el-pagination"><button type="button" class="btn-next" disabled></button></div>';

  it('存在未禁用的 btn-next 时，把 page 参数 +1 生成下一页 URL', () => {
    expect(nextPageUrlOf(withNext, 'https://x.com/search?keyword=AI&page=2')).toBe(
      'https://x.com/search?keyword=AI&page=3',
    );
  });

  it('URL 没有 page 参数时追加 page=2', () => {
    expect(nextPageUrlOf(withNext, 'https://x.com/search?keyword=AI')).toBe(
      'https://x.com/search?keyword=AI&page=2',
    );
    expect(nextPageUrlOf(withNext, 'https://x.com/job/')).toBe('https://x.com/job/?page=2');
  });

  it('btn-next 被禁用（已到最后一页）返回 null', () => {
    expect(nextPageUrlOf(exhausted, 'https://x.com/search?keyword=AI&page=5')).toBeNull();
  });

  it('页面没有分页器返回 null', () => {
    expect(nextPageUrlOf('<div>无分页</div>', 'https://x.com/search?keyword=AI')).toBeNull();
  });

  it('hasNextPager 判定分页器状态', () => {
    expect(hasNextPager(withNext)).toBe(true);
    expect(hasNextPager(exhausted)).toBe(false);
    expect(hasNextPager('')).toBe(false);
  });
});
