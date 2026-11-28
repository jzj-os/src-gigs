import { expect, test } from '@playwright/test';

import { login } from './login-helpers';

// 08-web.md §5 用例 2：粘贴文本录入 → 自动分析 → 详情页出现分数和评分明细
test.describe('用例 2：文本录入与自动分析', () => {
  test('录入后跳转详情，分析完成出现总分与评分明细', async ({ page }) => {
    test.setTimeout(60_000);
    await login(page);

    await page.goto('/opportunities/new');
    // 默认"粘贴文本"Tab
    await expect(page.getByRole('button', { name: '粘贴文本' })).toHaveClass(/text-blue-600/);
    await page
      .getByPlaceholder(/粘贴完整需求文本/)
      .fill('开发一个客户管理小程序\n需要客户录入、跟进记录和数据导出功能，预算 8000 元。');
    // "录入后立即分析"默认勾选
    await expect(page.getByRole('checkbox')).toBeChecked();
    await page.getByRole('button', { name: '提交' }).click();

    await page.waitForURL(/\/opportunities\/[0-9a-f-]{36}$/);
    // 详情页右栏出现总分（分析中每 3 秒轮询，FakeLlm 分析很快）
    await expect(page.getByText(/置信度/).first()).toBeVisible({ timeout: 45_000 });
    // 评分明细分区可见，展开第一个维度的证据
    await page
      .getByRole('button', { name: /证据（/ })
      .first()
      .click();
    await expect(page.getByText('AI 判断').first()).toBeVisible();
  });
});
