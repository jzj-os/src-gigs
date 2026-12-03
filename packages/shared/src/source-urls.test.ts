import { describe, expect, it } from 'vitest';

import { matchSourceUrl, parseExternalId } from './source-urls';

// T-13：规则已用真实平台 URL 校正（原为占位规则）。
// 猪八戒开发任务来源已删除；八戒兼职（zbj_jianzhi）接入时再补规则。
describe('source-urls（06-collector.md §8）', () => {
  it('programmer_inn 的职位 URL（/d/<hex>）解析出来源与外部 ID', () => {
    const match = matchSourceUrl('https://job.proginn.com/d/5af3107aa273');
    expect(match).toEqual({ sourceCode: 'programmer_inn', externalId: '5af3107aa273' });
  });

  it('programmer_inn 的职位 URL（/job/detail/<hex>）同样解析', () => {
    expect(
      parseExternalId('programmer_inn', 'https://job.proginn.com/job/detail/5af3107aa273'),
    ).toBe('5af3107aa273');
  });

  it.each([
    'https://example.com/items/123456',
    'https://www.zbj.com/xq/CM0BgC7LTHfBsPeB.html',
    'https://www.zbj.com/xq/wzkf/',
    'https://www.zbj.com/about',
    'https://task.zbj.com/1412345.html',
    '不是 URL 的文本',
  ])('无法识别的 URL 返回 null：%s', (url) => {
    expect(matchSourceUrl(url)).toBeNull();
  });

  it('parseExternalId 来源不符或 URL 不含 ID 时返回 null', () => {
    expect(
      parseExternalId('programmer_inn', 'https://www.zbj.com/xq/CM0BgC7LTHfBsPeB.html'),
    ).toBeNull();
    expect(parseExternalId('programmer_inn', 'https://job.proginn.com/job/')).toBeNull();
  });
});

describe('zbj_jianzhi（八戒兼职）URL 规则', () => {
  it('岗位详情 URL 解析出来源与外部 ID', () => {
    const match = matchSourceUrl('https://jianzhi.zbj.com/gangwei/105065.html');
    expect(match).toEqual({ sourceCode: 'zbj_jianzhi', externalId: '105065' });
  });

  it('搜索列表页与非岗位 URL 返回 null', () => {
    expect(matchSourceUrl('https://jianzhi.zbj.com/search.html?keyword=AI')).toBeNull();
    expect(parseExternalId('zbj_jianzhi', 'https://jianzhi.zbj.com/gangwei/105065.html')).toBe(
      '105065',
    );
    expect(parseExternalId('zbj_jianzhi', 'https://job.proginn.com/d/5af3107aa273')).toBeNull();
  });
});

describe('boss_zhipin（Boss直聘）URL 规则', () => {
  it.each([
    [
      'https://www.zhipin.com/job_detail/86c9ddaae013d5770nJ93d28FVVQ.html',
      '86c9ddaae013d5770nJ93d28FVVQ',
    ],
    [
      'https://www.zhipin.com/job_detail/2d28cd38db05b87003xz2Nu_ElJX.html',
      '2d28cd38db05b87003xz2Nu_ElJX',
    ],
    ['https://www.zhipin.com/job_detail/abc123.html?from=list', 'abc123'],
    ['http://zhipin.com/job_detail/abcd1234.html', 'abcd1234'],
  ])('职位详情 URL %s 解析出来源与外部 ID', (url, expected) => {
    expect(matchSourceUrl(url)).toEqual({ sourceCode: 'boss_zhipin', externalId: expected });
  });

  it.each([
    'https://www.zhipin.com/web/geek/jobs?city=101020100&query=兼职',
    'https://www.zhipin.com/job_detail/86c9ddaae013d5770nJ93d28FVVQ/', // 缺 .html 后缀
    'https://example.com/job_detail/abcd1234.html',
    'not-a-url',
  ])('非职位详情 URL 返回 null：%s', (url) => {
    expect(matchSourceUrl(url)).toBeNull();
  });

  it('parseExternalId 按来源匹配，其他来源的 URL 返回 null', () => {
    expect(parseExternalId('boss_zhipin', 'https://www.zhipin.com/job_detail/abcd1234.html')).toBe(
      'abcd1234',
    );
    expect(parseExternalId('zbj_jianzhi', 'https://www.zhipin.com/job_detail/abcd1234.html')).toBe(
      null,
    );
  });
});
