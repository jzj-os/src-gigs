import { describe, expect, it } from 'vitest';

import type { RawListItem } from '@os/collectors';

import { groupNewItemsByPage } from './detail-pages';

function item(externalId: string): RawListItem {
  return {
    externalId,
    url: `https://example.com/job_detail/${externalId}.html`,
    title: `岗位${externalId}`,
  };
}

describe('groupNewItemsByPage', () => {
  const items = [item('a'), item('b'), item('c'), item('d')];
  const pageOf = new Map([
    ['a', 'https://example.com/list?query=Python'],
    ['b', 'https://example.com/list?query=Python'],
    ['c', 'https://example.com/list'],
    ['d', 'https://example.com/list?query=Python'],
  ]);

  it('按列表页分组，保持首次出现的顺序', () => {
    const groups = groupNewItemsByPage(items, pageOf, new Set());
    expect(groups.map((g) => g.listUrl)).toEqual([
      'https://example.com/list?query=Python',
      'https://example.com/list',
    ]);
    expect(groups[0]?.items.map((i) => i.externalId)).toEqual(['a', 'b', 'd']);
    expect(groups[1]?.items.map((i) => i.externalId)).toEqual(['c']);
  });

  it('已知条目（recent）被过滤掉', () => {
    const groups = groupNewItemsByPage(items, pageOf, new Set(['a', 'c']));
    expect(groups.map((g) => g.listUrl)).toEqual(['https://example.com/list?query=Python']);
    expect(groups[0]?.items.map((i) => i.externalId)).toEqual(['b', 'd']);
  });

  it('没有页面归属的条目归为 null 组（留在当前页面采集）', () => {
    const groups = groupNewItemsByPage([item('x')], new Map(), new Set());
    expect(groups).toEqual([{ listUrl: null, items: [expect.objectContaining({ externalId: 'x' })] }]);
  });

  it('全部已知时返回空数组', () => {
    const groups = groupNewItemsByPage(items, pageOf, new Set(['a', 'b', 'c', 'd']));
    expect(groups).toEqual([]);
  });
});
