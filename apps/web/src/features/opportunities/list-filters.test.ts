import { describe, expect, it } from 'vitest';

import { DEFAULT_FILTERS, filtersToSearchParams, parseFilters } from './list-filters';

// 08-web.md §1/§3.2：列表筛选条件同步到 URL query，刷新和分享链接后保持
describe('parseFilters', () => {
  it('空参数返回默认值', () => {
    expect(parseFilters(new URLSearchParams(''))).toEqual({
      ...DEFAULT_FILTERS,
      status: ['new', 'following', 'watching'],
    });
  });

  it('解析重复参数为数组（?status=new&status=accepted）', () => {
    const filters = parseFilters(new URLSearchParams('status=new&status=accepted'));
    expect(filters.status).toEqual(['new', 'accepted']);
  });

  it('过滤掉非法枚举值', () => {
    const filters = parseFilters(
      new URLSearchParams('sort=weird&category=development&category=bogus'),
    );
    expect(filters.sort).toBe('priority');
    expect(filters.category).toEqual(['development']);
  });

  it('解析 q、scoreMin、includeExcluded、page、pageSize', () => {
    const filters = parseFilters(
      new URLSearchParams('q=爬虫&scoreMin=65&includeExcluded=true&page=2&pageSize=50'),
    );
    expect(filters.q).toBe('爬虫');
    expect(filters.scoreMin).toBe(65);
    expect(filters.includeExcluded).toBe(true);
    expect(filters.page).toBe(2);
    expect(filters.pageSize).toBe(50);
  });

  it('scoreMin 非数字时忽略', () => {
    expect(parseFilters(new URLSearchParams('scoreMin=abc')).scoreMin).toBeNull();
  });
});

describe('filtersToSearchParams', () => {
  it('parse(filtersToSearchParams(f)) 与 f 相同（round-trip）', () => {
    const filters = {
      q: '爬虫',
      source: ['programmer_inn'],
      category: ['development', 'automation'],
      status: ['new'],
      analysisStatus: ['done'],
      recommendation: ['strong_yes'],
      scoreMin: 80,
      includeExcluded: true,
      sort: 'score',
      page: 2,
      pageSize: 50,
    } as const;
    const parsed = parseFilters(filtersToSearchParams({ ...filters }));
    expect(parsed).toEqual(filters);
  });

  it('默认值不写入 URL', () => {
    const params = filtersToSearchParams({ ...DEFAULT_FILTERS });
    expect(params.toString()).toBe('');
  });
});
