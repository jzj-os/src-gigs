import { describe, expect, it } from 'vitest';

import { stripUnsafeCharacters } from './text';

// 10-rl-monitor.md「数据边界」：平台页面文本进入数据库、终端或工具输出之前，
// 先去掉换行与控制字符（含整段终端转义序列）——它们对「文本写了什么」没有信息量，
// 却能伪造报告里的一行、操控终端，或在 JSON 之外被解释成别的含义。
describe('stripUnsafeCharacters', () => {
  it('整段去掉 CSI 转义序列，不留残余', () => {
    expect(stripUnsafeCharacters('示例\x1b[31m项目\x1b[0m')).toBe('示例项目');
  });

  it('整段去掉 OSC 序列（如设置终端标题）', () => {
    expect(stripUnsafeCharacters('a\x1b]0;title\x07b')).toBe('ab');
    expect(stripUnsafeCharacters('a\x1b]8;;http://x\x1b\\b')).toBe('ab');
  });

  it('换行、制表与 C1 控制字符折成空格', () => {
    expect(stripUnsafeCharacters('示例\n项目\t题\u0085目')).toBe('示例 项目 题 目');
  });

  it('普通文本（含中文、表情、全角标点）原样保留', () => {
    const text = '示例项目 A：数据标注（第一批）🔥 ［可接］';
    expect(stripUnsafeCharacters(text)).toBe(text);
  });
});
