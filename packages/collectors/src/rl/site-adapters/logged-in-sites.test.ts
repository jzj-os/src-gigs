import { describe, expect, it } from 'vitest';

import { textOf } from './identity-text';
import { parseSiriserProjects, readSiriserIdentity } from './siriser-parser';
import { createTalentsAiAdapter } from './talents-ai';

// 2026-12-28 两站登录后的现场核对（只读勘测，未点击任何按钮）得到的账号识别点与页面结构。
// 测试片段是照着结构手写的脱敏模拟内容，姓名全部虚构。

describe('账号识别点（登录后可见的页面身份标识）', () => {
  const TALENTS_HEADER =
    '<header class="expert-header"><div class="header-user-tray"><div class="user-info">' +
    '<span class="el-dropdown"><span class="user-name el-tooltip__trigger">示例专家</span></span>' +
    '</div></div></header>';

  it('TalentsAI：工作台页头的用户名', () => {
    const read = createTalentsAiAdapter().identity?.read;
    if (read === undefined) throw new Error('应当有账号识别点');

    expect(read(`<html><body>${TALENTS_HEADER}</body></html>`)).toBe('示例专家');
    // 页头上没有用户名（比如被带回登录页）：读不到
    expect(read('<html><body><div class="login">登录</div></body></html>')).toBeNull();
  });

  it('晓天睿士：工作台问候语「你好，××」里的名字；类名哈希会随版本变，只按前缀匹配', () => {
    const html =
      '<html><body><div class="_userInfoCard_1a2b3c"><div class="_basic_9z8y7"><div class="_name_2qpg8_54">' +
      '<span>你好，</span><span>示例专家</span></div></div></div></body></html>';

    expect(readSiriserIdentity(html)).toBe('示例专家');
    expect(readSiriserIdentity('<html><body><div>请登录</div></body></html>')).toBeNull();
  });
});

describe('parseSiriserProjects（项目中心）', () => {
  it('明确的空态原文 → 空集（平台是定向邀约制，没有符合领域的项目是常态）', () => {
    const html =
      '<html><body><div class="ant-table"><div class="ant-empty">目前暂无符合您擅长领域的项目，请您耐心等待。' +
      '平台项目均采用<span>一对一定向邀约制</span>。一旦有合适的项目，我们会第一时间联系您。</div></div></body></html>';

    expect(parseSiriserProjects(html, 'https://www.siriser.com/siriser/market')).toEqual({ kind: 'empty' });
  });

  it('空态原文只认页面自己的短文案：出现在长篇正文里不算', () => {
    const html = `<html><body><p>${'平台介绍。'.repeat(40)}目前暂无符合您擅长领域的项目${'更多说明。'.repeat(60)}</p></body></html>`;

    expect(parseSiriserProjects(html, 'https://www.siriser.com/siriser/market').kind).toBe('unknown');
  });

  it('不是空态、也没有核对过的卡片结构：报告未知并说明可能出现了项目', () => {
    const html = '<html><body><div class="ant-table"><div class="ant-table-row">某个项目</div></div></body></html>';
    const parsed = parseSiriserProjects(html, 'https://www.siriser.com/siriser/market');

    expect(parsed.kind).toBe('unknown');
    if (parsed.kind === 'unknown') expect(parsed.detail).toContain('待现场核对');
  });

  it('骨架屏 / 空页面：报告未知', () => {
    expect(parseSiriserProjects('<html><body><div class="skeleton"></div></body></html>', 'x').kind).toBe('unknown');
  });
});

describe('textOf', () => {
  it('读取选择器下的文字并压掉多余空白；没有该元素返回 null', () => {
    const html = '<div class="a"><span>  甲\n  乙 </span></div>';

    expect(textOf(html, '.a span')).toBe('甲 乙');
    expect(textOf(html, '.missing')).toBeNull();
    expect(textOf(html, '.a')).toBe('甲 乙');
  });
});
