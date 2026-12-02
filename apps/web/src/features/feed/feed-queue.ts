// 机会流（Feed）队列推进纯函数。
// advanceQueue(index, length) 返回下一个要展示的索引；index+1 越界
// （本批看完，含空队列）返回哨兵值 QUEUE_EXHAUSTED，由页面据此切换
// 到"本批已看完"视图。
export const QUEUE_EXHAUSTED = -1;

export function advanceQueue(index: number, length: number): number {
  const next = index + 1;
  return next < length ? next : QUEUE_EXHAUSTED;
}
