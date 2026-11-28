import { describe, expect, it } from 'vitest';

import { extractJson } from './json-extract';

describe('extractJson', () => {
  it('提取最后一个 ```json 代码块', () => {
    const text = '前置说明\n```json\n{"a": 1}\n```\n中间文字\n```json\n{"a": 2}\n```\n结尾';
    expect(extractJson(text)).toEqual({ a: 2 });
  });

  it('没有 ```json 块时提取最后一个 ``` 代码块', () => {
    const text = '```text\n{"a": 1}\n```\n```ts\n{"a": 2}\n```';
    expect(extractJson(text)).toEqual({ a: 2 });
  });

  it('优先取 ```json 块而非更靠后的普通 ``` 块', () => {
    const text = '```json\n{"a": 1}\n```\n```ts\n{"a": 2}\n```';
    expect(extractJson(text)).toEqual({ a: 1 });
  });

  it('没有任何代码块时取首个 { 到最后一个 } 之间的内容', () => {
    const text = '结果如下：{"a": 1, "b": {"c": 2}} 以上。';
    expect(extractJson(text)).toEqual({ a: 1, b: { c: 2 } });
  });

  it('JSON 解析失败时返回 undefined', () => {
    expect(extractJson('```json\n{a: 1}\n```')).toBeUndefined();
  });

  it('无代码块且没有大括号时返回 undefined', () => {
    expect(extractJson('无法输出 JSON')).toBeUndefined();
  });

  it('代码块内容带前后空白时能解析', () => {
    expect(extractJson('```json\n\n  {"a": 1}  \n\n```')).toEqual({ a: 1 });
  });

  it('大括号回退方式解析失败时返回 undefined', () => {
    expect(extractJson('{不是 JSON}')).toBeUndefined();
  });

  it('返回数组形式的 JSON', () => {
    expect(extractJson('```json\n[1, 2, 3]\n```')).toEqual([1, 2, 3]);
  });
});
