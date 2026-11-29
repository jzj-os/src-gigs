import { describe, expect, it } from 'vitest';

import { matchSourceUrl, parseExternalId } from './source-urls';

// T-13/T-17：规则已用真实平台 URL 校正（原为占位规则）。
describe('source-urls（06-collector.md §8）', () => {
  it('programmer_inn 的职位 URL（/d/<hex>）解析出来源与外部 ID', () => {
    const match = matchSourceUrl('https://job.proginn.com/d/5af3107aa273');
    expect(match).toEqual({ sourceCode: 'programmer_inn', externalId: '5af3107aa273' });
  });

  it('programmer_inn 的职位 URL（/job/detail/<hex>）同样解析', () => {
    expect(parseExternalId('programmer_inn', 'https://job.proginn.com/job/detail/5af3107aa273')).toBe(
      '5af3107aa273',
    );
  });

  it('zbj 的需求详情 URL（/xq/<base62>.html）解析出来源与外部 ID', () => {
    const match = matchSourceUrl('https://www.zbj.com/xq/CM0BgC7LTHfBsPeB.html');
    expect(match).toEqual({ sourceCode: 'zbj', externalId: 'CM0BgC7LTHfBsPeB' });
  });

  it.each([
    'https://example.com/items/123456',
    'https://www.zbj.com/xq/wzkf/',
    'https://www.zbj.com/about',
    'https://www.proginn.com/task/detail/123456',
    'https://task.zbj.com/1412345.html',
    '不是 URL 的文本',
  ])('无法识别的 URL 返回 null：%s', (url) => {
    expect(matchSourceUrl(url)).toBeNull();
  });

  it('parseExternalId 指定来源匹配时返回外部 ID', () => {
    expect(parseExternalId('zbj', 'https://www.zbj.com/xq/aoBuO3yXP5PS8lwD.html')).toBe(
      'aoBuO3yXP5PS8lwD',
    );
  });

  it('parseExternalId 来源不符或 URL 不含 ID 时返回 null', () => {
    expect(parseExternalId('programmer_inn', 'https://www.zbj.com/xq/CM0BgC7LTHfBsPeB.html')).toBeNull();
    expect(parseExternalId('zbj', 'https://www.zbj.com/xq/wzkf/')).toBeNull();
    expect(parseExternalId('programmer_inn', 'https://job.proginn.com/job/')).toBeNull();
  });
});
