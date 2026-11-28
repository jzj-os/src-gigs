import { describe, expect, it } from 'vitest';

import { cleanText } from './clean-text';

describe('cleanText', () => {
  it('去除 HTML 标签，保留文本', () => {
    expect(cleanText('<p>开发一个管理系统</p>')).toBe('开发一个管理系统');
  });

  it('<br> 与块级闭合标签转换为换行', () => {
    const input = '<p>第一段</p><p>第二段</p><br>第三行';
    expect(cleanText(input)).toBe('第一段\n第二段\n第三行');
  });

  it('NFKC 规范化全角字符', () => {
    expect(cleanText('ＡＢＣ１２３')).toBe('ABC123');
  });

  it('合并连续空白', () => {
    expect(cleanText('开发  一个\t系统')).toBe('开发 一个 系统');
  });

  it('解码常见 HTML 实体', () => {
    expect(cleanText('<p>A &amp; B&nbsp;C</p>')).toBe('A & B C');
  });

  it('截断到 50000 字', () => {
    expect(cleanText('a'.repeat(60000))).toHaveLength(50000);
  });
});
