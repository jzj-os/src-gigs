import { describe, expect, it } from 'vitest';

import { advanceQueue, QUEUE_EXHAUSTED } from './feed-queue';

// 机会流队列推进语义：advanceQueue(index, length) 返回下一个要展示的索引；
// index+1 越界（本批看完）返回哨兵值 QUEUE_EXHAUSTED（-1），由页面据此显示
// "本批已看完" 并提供获取下一批入口。
describe('advanceQueue', () => {
  it.each([
    { description: '第一条（length=3）推进到第二条', index: 0, length: 3, expected: 1 },
    { description: '中间一条推进到下一条', index: 1, length: 3, expected: 2 },
  ])('$description', ({ index, length, expected }) => {
    expect(advanceQueue(index, length)).toBe(expected);
  });

  it('最后一条推进后越界，返回 QUEUE_EXHAUSTED', () => {
    expect(advanceQueue(2, 3)).toBe(QUEUE_EXHAUSTED);
  });

  it('队列只有一条时，推进后即越界', () => {
    expect(advanceQueue(0, 1)).toBe(QUEUE_EXHAUSTED);
  });

  it('空队列（length=0）直接越界', () => {
    expect(advanceQueue(0, 0)).toBe(QUEUE_EXHAUSTED);
  });
});
