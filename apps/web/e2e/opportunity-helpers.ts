import type { Page } from '@playwright/test';

import { ADMIN_PASSWORD } from './login-helpers';

// E2E 共用：通过 API 造数（page.request 与页面共享 cookie），UI 只走关键流程
const CSRF = { 'X-Requested-With': 'order-scout' };

export async function apiLogin(page: Page): Promise<void> {
  const res = await page.request.post('/api/v1/auth/login', {
    data: { password: ADMIN_PASSWORD },
    headers: CSRF,
  });
  if (res.status() !== 200) throw new Error(`login failed: ${res.status()}`);
}

export const SAMPLE_TEXT =
  '开发一个企业内部报表系统\n' +
  '需要支持 Excel 数据导入、拖拽配置报表、权限管理和定时导出。\n' +
  '预算 6千-1万，工期 30 天。';

// 创建文本商机（默认立即分析）并等待分析完成，返回 id
export async function createAndAnalyze(page: Page, title: string): Promise<string> {
  const createRes = await page.request.post('/api/v1/opportunities', {
    data: { kind: 'text', text: `${title}\n${SAMPLE_TEXT}` },
    headers: CSRF,
  });
  if (createRes.status() !== 201) throw new Error(`create failed: ${createRes.status()}`);
  const body = (await createRes.json()) as { data: { id: string } };
  const id = body.data.id;

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const res = await page.request.get(`/api/v1/opportunities/${id}`, { headers: CSRF });
    const detail = (await res.json()) as { data: { opportunity: { analysisStatus: string } } };
    if (detail.data.opportunity.analysisStatus === 'done') return id;
    await page.waitForTimeout(500);
  }
  throw new Error('analysis did not finish in 30s');
}
