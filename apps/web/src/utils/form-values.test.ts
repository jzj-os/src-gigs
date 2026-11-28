import { describe, expect, it } from 'vitest';

import { isoToLocalInput, localInputToIso, yuanToCents } from './form-values';

describe('表单值转换（审查修复回归）', () => {
  it.each([
    ['19.9', 1990], // 19.9*100 = 1989.999…，必须四舍五入
    ['123.45', 12345],
    ['5000', 500000],
    ['0', 0],
  ])('yuanToCents(%s) = %i（无浮点误差）', (input, expected) => {
    expect(yuanToCents(input)).toBe(expected);
  });

  it('yuanToCents 空串或非法输入返回 null', () => {
    expect(yuanToCents('')).toBeNull();
    expect(yuanToCents('abc')).toBeNull();
    expect(yuanToCents('1e999')).toBeNull();
  });

  it('isoToLocalInput 输出 datetime-local 格式（YYYY-MM-DDTHH:mm）', () => {
    const input = isoToLocalInput('2026-03-01T02:00:00.000Z');
    expect(input).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it('UTC ISO → 本地 input → ISO 往返一致（时区不漂移）', () => {
    const iso = '2026-03-01T02:00:00.000Z';
    expect(localInputToIso(isoToLocalInput(iso))).toBe(iso);
  });

  it('当前实现（UTC 字符串直接当本地时间）会漂移，此用例锁定修复', () => {
    // 修复前：iso.slice(0,16) 把 UTC 时间当本地时间回填，保存时漂移一个时区偏移
    const iso = '2026-03-01T02:00:00.000Z';
    const localInput = isoToLocalInput(iso);
    const backToDate = new Date(localInput);
    expect(backToDate.getTime()).toBe(new Date(iso).getTime());
  });

  it('localInputToIso 空串返回 null', () => {
    expect(localInputToIso('')).toBeNull();
    expect(localInputToIso('garbage')).toBeNull();
  });
});
