import { describe, expect, it } from 'vitest';

import { matchSourceUrl, parseExternalId } from './source-urls';

describe('source-urls（06-collector.md §8）', () => {
  it('programmer_inn 的订单 URL 解析出来源与外部 ID', () => {
    const match = matchSourceUrl('https://www.proginn.com/task/detail/123456');
    expect(match).toEqual({ sourceCode: 'programmer_inn', externalId: '123456' });
  });

  it('zbj 的订单 URL 解析出来源与外部 ID', () => {
    const match = matchSourceUrl('https://task.zbj.com/1412345.html');
    expect(match).toEqual({ sourceCode: 'zbj', externalId: '1412345' });
  });

  it.each(['https://example.com/items/123456', 'https://zbj.com/', '不是 URL 的文本'])(
    '无法识别的 URL 返回 null：%s',
    (url) => {
      expect(matchSourceUrl(url)).toBeNull();
    },
  );

  it('parseExternalId 指定来源匹配时返回外部 ID', () => {
    expect(parseExternalId('programmer_inn', 'https://www.proginn.com/task/detail/668899')).toBe(
      '668899',
    );
  });

  it('parseExternalId 来源不符或 URL 不含 ID 时返回 null', () => {
    expect(parseExternalId('programmer_inn', 'https://task.zbj.com/1412345.html')).toBeNull();
    expect(parseExternalId('zbj', 'https://zbj.com/about')).toBeNull();
  });
});
