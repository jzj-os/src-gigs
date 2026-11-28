import { sign } from '@fastify/cookie';

import { loadConfig, type AppConfig } from '@os/core';
import { createDb, TEST_DATABASE_URL, type Db } from '@os/core/testing';
import { makeSourceInput, makeOpportunityInput } from '@os/core/testing';

import { CSRF_HEADER, CSRF_HEADER_VALUE, SESSION_COOKIE_NAME, createSessionValue } from './session';

// 07-api.md §6：buildApp + app.inject() + 测试数据库的公共脚手架
export function makeTestConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    DATABASE_URL: TEST_DATABASE_URL,
    ADMIN_PASSWORD: 'a-very-long-password',
    COOKIE_SECRET: 'c'.repeat(32),
    ...overrides,
  });
}

export function sessionCookie(config: AppConfig): Record<string, string> {
  return { [SESSION_COOKIE_NAME]: sign(createSessionValue(new Date()), config.cookieSecret) };
}

export const CSRF_HEADERS = { [CSRF_HEADER]: CSRF_HEADER_VALUE } as const;

export async function createTestDb(): Promise<Db> {
  return createDb(TEST_DATABASE_URL);
}

let sourceSeq = 0;

export async function createSource(
  db: Db,
  overrides: Partial<{ code: string; name: string; enabled: boolean }> = {},
): Promise<string> {
  sourceSeq += 1;
  const input = makeSourceInput({
    code: overrides.code ?? `src_${sourceSeq}`,
    name: overrides.name,
    enabled: overrides.enabled,
  });
  const source = await db.source.create({ data: input });
  return source.id;
}

export type OpportunitySeedFields = Partial<{
  title: string;
  description: string;
  category: 'development' | 'automation' | 'other' | 'unknown';
  status:
    | 'new'
    | 'following'
    | 'watching'
    | 'accepted'
    | 'rejected'
    | 'expired'
    | 'completed';
  analysisStatus: 'none' | 'queued' | 'running' | 'done' | 'failed' | 'needs_review' | 'skipped';
  budgetMinCents: number | null;
  budgetMaxCents: number | null;
  budgetText: string | null;
  publishedAt: Date | null;
  deadlineAt: Date | null;
  latestScore: number | null;
  latestRecommendation: 'strong_yes' | 'yes' | 'maybe' | 'no' | null;
  latestHourlyCents: number | null;
  latestScoreId: string | null;
  analyzedContentHash: string | null;
  prefilterReason: string | null;
  duplicateOfId: string | null;
  detailText: string | null;
  tags: string[];
}>;

// 列表/详情测试需要的部分状态（评分冗余列等）没有领域服务入口，
// 按任务约定"服务 + 直接 update 组合"构造：create 打底，update 覆盖测试相关字段。
export async function seedOpportunity(
  db: Db,
  sourceId: string,
  fields: OpportunitySeedFields = {},
): Promise<{ id: string; title: string }> {
  const base = makeOpportunityInput(sourceId, {
    title: fields.title,
    description: fields.description,
  });
  const created = await db.opportunity.create({ data: base });
  const rest: OpportunitySeedFields = { ...fields };
  delete rest.title;
  delete rest.description;
  if (Object.keys(rest).length > 0) {
    await db.opportunity.update({ where: { id: created.id }, data: { ...rest } });
  }
  return { id: created.id, title: created.title };
}
