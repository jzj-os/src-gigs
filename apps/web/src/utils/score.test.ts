import { describe, expect, it } from 'vitest';

import { scoreBadgeClass } from './score';

// 08-web.md §3.2：分数徽章配色（≥80 绿 65–79 蓝 50–64 黄 <50 灰）
describe('scoreBadgeClass', () => {
  it.each([
    [95, 'bg-green-100', 'text-green-700'],
    [80, 'bg-green-100', 'text-green-700'],
    [79, 'bg-blue-100', 'text-blue-700'],
    [65, 'bg-blue-100', 'text-blue-700'],
    [64, 'bg-yellow-100', 'text-yellow-700'],
    [50, 'bg-yellow-100', 'text-yellow-700'],
    [49, 'bg-neutral-100', 'text-neutral-600'],
    [0, 'bg-neutral-100', 'text-neutral-600'],
  ])('分数 %i → %s %s', (score, bg, text) => {
    const cls = scoreBadgeClass(score);
    expect(cls).toContain(bg);
    expect(cls).toContain(text);
  });
});
