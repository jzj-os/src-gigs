import { z } from 'zod';

import { PreferenceSchema } from '../schemas/preference';
import { ScoringPolicySchema } from '../schemas/scoring-policy';

// 07-api.md §3.4：设置 API。PUT 为整体替换，两部分分别校验。
export const SettingsPayloadSchema = z.object({
  preference: PreferenceSchema,
  policy: ScoringPolicySchema,
});
export type SettingsPayload = z.infer<typeof SettingsPayloadSchema>;
