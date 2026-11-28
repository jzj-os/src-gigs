// 偏好/策略读取：db.setting.findUnique({ where: { id: 'default' } })，
// JSON 用 shared 的 PreferenceSchema / ScoringPolicySchema 解析。
import {
  PreferenceSchema,
  ScoringPolicySchema,
  type Preference,
  type ScoringPolicy,
} from '@os/shared';

import { AppError } from '../errors';
import type { Db } from '../db/client';
import type { EventTx } from '../events/outbox';

export interface Settings {
  readonly preference: Preference;
  readonly policy: ScoringPolicy;
}

export async function readSettings(tx: EventTx): Promise<Settings> {
  const row = await tx.setting.findUnique({ where: { id: 'default' } });
  if (row === null) {
    throw new AppError('SETTINGS_NOT_FOUND', '设置行不存在，请先执行种子脚本', {
      httpStatus: 500,
    });
  }
  // 数据库 JSON 列内容视为外部输入，过 Zod 校验（AGENTS.md §4）
  return {
    preference: PreferenceSchema.parse(row.preference),
    policy: ScoringPolicySchema.parse(row.policy),
  };
}

// 07-api.md §3.4：PUT /settings 整体替换（upsert id=default）。
export async function saveSettings(db: Db, settings: Settings): Promise<Settings> {
  await db.setting.upsert({
    where: { id: 'default' },
    create: { id: 'default', preference: settings.preference, policy: settings.policy },
    update: { preference: settings.preference, policy: settings.policy },
  });
  return settings;
}
