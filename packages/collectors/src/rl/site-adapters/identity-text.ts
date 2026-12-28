import * as cheerio from 'cheerio';

// 账号识别点的通用读法：取页面里某个选择器下的文字（压掉多余空白）。
// 没有该元素、或文字为空时返回 null（调用方按「读不到身份」处理，不采集）。

const squash = (value: string): string => value.replace(/\s+/g, ' ').trim();

export function textOf(html: string, selector: string): string | null {
  const found = cheerio.load(html)(selector).first().text();
  const text = squash(found);
  return text === '' ? null : text;
}
