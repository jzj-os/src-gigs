// 04-scoring.md §7：评分纯函数的数值工具。

export type ScoreCurve = ReadonlyArray<readonly [number, number]>;

// 分段线性插值；x 超出曲线范围时取对应端点值。曲线锚点按 x 升序。
export function interpolate(curve: ScoreCurve, x: number): number {
  const first = curve[0];
  const last = curve[curve.length - 1];
  if (first === undefined || last === undefined) {
    throw new RangeError('曲线至少需要一个锚点');
  }
  if (x <= first[0]) {
    return first[1];
  }
  if (x >= last[0]) {
    return last[1];
  }
  let lower = first;
  for (const anchor of curve) {
    const [anchorX, anchorY] = anchor;
    if (anchorX <= x) {
      lower = anchor;
      continue;
    }
    // anchor 是第一个 x 右侧的锚点
    const [lowerX, lowerY] = lower;
    if (anchorX === lowerX) {
      return anchorY;
    }
    return lowerY + ((anchorY - lowerY) * (x - lowerX)) / (anchorX - lowerX);
  }
  return last[1];
}

// 金额向上取整到 step 的整数倍（如报价取整到 100 元）。
export function ceilTo(cents: number, step: number): number {
  return Math.ceil(cents / step) * step;
}

// 保留两位小数（总置信度）。
export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
