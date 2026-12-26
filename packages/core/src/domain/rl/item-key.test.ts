import { describe, expect, it } from 'vitest';

import { itemIdentity } from './item-key';

// 10-rl-monitor.md「数据与变化判定」：条目优先用业务 ID，再用稳定详情路径，
// 最后用规范化标题、方向、批次或发布时间组合；名额、倒计时、排序和未读标记不参与身份判定。
describe('itemIdentity（条目身份键）', () => {
  it('有业务 ID 时直接用 ID，即使同时有链接', () => {
    expect(itemIdentity({ id: 'P-100', title: '任意标题', url: 'https://x/y' })).toEqual({
      itemKey: 'P-100',
      keyKind: 'id',
    });
  });

  it('没有业务 ID 时用稳定详情路径：忽略查询参数与锚点', () => {
    const withQuery = itemIdentity({
      id: null,
      title: 't',
      url: 'https://www.talents-ai.com/project/detail/8?utm_source=x&ts=1#top',
    });
    const plain = itemIdentity({
      id: null,
      title: '另一标题',
      url: 'https://www.talents-ai.com/project/detail/8',
    });

    // 路径键是定长摘要：完整路径存在条目的 url 字段里，键不需要可读，
    // 也不能随路径长度无限变长（契约对条目 ID 有 200 字符上限）
    expect(withQuery).toMatchObject({ keyKind: 'path' });
    expect(withQuery.itemKey).toMatch(/^path:[0-9a-f]{16}$/);
    expect(withQuery.itemKey).toBe(plain.itemKey);
  });

  it('超长路径的键仍在契约的 200 字符上限内，且不同路径得到不同的键', () => {
    const longPath = `/project/${'a'.repeat(400)}/detail`;
    const keyOf = (path: string): string =>
      itemIdentity({ id: null, title: 't', url: `https://www.talents-ai.com${path}` }).itemKey;

    expect(keyOf(longPath).length).toBeLessThanOrEqual(200);
    expect(keyOf('/project/1')).not.toBe(keyOf('/project/2'));
    expect(keyOf(longPath)).toBe(keyOf(`${longPath}?from=list`));
  });

  it('既无 ID 也无路径时用规范化标题组合：忽略空白、标点与大小写', () => {
    const a = itemIdentity({ id: null, title: '  示例项目 A：数据标注（第一批） ', url: null });
    const b = itemIdentity({ id: null, title: '示例项目a 数据标注 第一批', url: null });

    expect(a.keyKind).toBe('title');
    expect(a.itemKey).toMatch(/^title:[0-9a-f]{16}$/);
    expect(a.itemKey).toBe(b.itemKey);
  });

  it('标题组合包含方向与发布时间：任一不同即视为不同条目', () => {
    const base = { id: null, title: '示例项目', url: null };
    const key = (extra: Record<string, string | null>): string =>
      itemIdentity({ ...base, ...extra }).itemKey;

    expect(key({ direction: null, publishedAt: null })).not.toBe(
      key({ direction: '计算机', publishedAt: null }),
    );
    expect(key({ direction: null, publishedAt: null })).not.toBe(
      key({ direction: null, publishedAt: '2026-12-26T10:00:00+08:00' }),
    );
    // 发布时间只精确到秒：等价写法得到同一个键
    expect(key({ publishedAt: '2026-12-26T10:00:00+08:00' })).toBe(
      key({ publishedAt: '2026-12-26T02:00:00Z' }),
    );
  });

  it('不同标题得到不同的键', () => {
    const a = itemIdentity({ id: null, title: '示例项目 A', url: null });
    const b = itemIdentity({ id: null, title: '示例项目 B', url: null });

    expect(a.itemKey).not.toBe(b.itemKey);
  });

  it('链接不是合法 URL 时退回标题组合', () => {
    expect(itemIdentity({ id: null, title: '示例项目', url: '不是链接' })).toMatchObject({
      keyKind: 'title',
    });
  });

  it('标题只含符号或表情时不会坍缩成同一个身份', () => {
    const keyOf = (title: string): string => itemIdentity({ id: null, title, url: null }).itemKey;

    expect(keyOf('🔥')).not.toBe(keyOf('⭐'));
    expect(keyOf('！！！')).not.toBe(keyOf('……'));
    expect(keyOf('🔥')).toBe(keyOf('🔥'));
  });

  it('空串的 ID 与链接按缺失处理', () => {
    expect(itemIdentity({ id: '', title: '示例项目', url: '' }).keyKind).toBe('title');
  });
});
