import { describe, expect, it } from 'vitest';

import { PreferenceSchema, ScoringPolicySchema } from '@os/shared';

import {
  formValuesToPreference,
  formValuesToPolicy,
  preferenceToFormValues,
  policyToFormValues,
} from './settings-form';

// 08-web.md §3.7：设置页——偏好与评分策略的表单字符串 ↔ schema 值互转

describe('preferenceToFormValues / formValuesToPreference', () => {
  it('默认偏好转成表单字符串（金额转元）', () => {
    const values = preferenceToFormValues(PreferenceSchema.parse({}));
    expect(values.targetHourlyYuan).toBe('200');
    expect(values.minBudgetYuan).toBe('1000');
    expect(values.skillsStrong).toContain('TypeScript');
    expect(values.platformFeeRates['programmer_inn']).toBe('0.1');
    expect(values.qualifiedThreshold).toBe('75');
  });

  it('表单值转回偏好：元转分', () => {
    const values = preferenceToFormValues(PreferenceSchema.parse({}));
    const updated = { ...values, targetHourlyYuan: '150', minBudgetYuan: '500' };
    const result = formValuesToPreference(updated);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.preference.targetHourlyCents).toBe(15000);
      expect(result.preference.minBudgetCents).toBe(50000);
    }
  });

  it('金额非法返回 ok:false', () => {
    const values = preferenceToFormValues(PreferenceSchema.parse({}));
    const result = formValuesToPreference({ ...values, targetHourlyYuan: 'abc' });
    expect(result.ok).toBe(false);
  });

  it('平台费率超出 0-0.5 返回 ok:false', () => {
    const values = preferenceToFormValues(PreferenceSchema.parse({}));
    const result = formValuesToPreference({
      ...values,
      platformFeeRates: { ...values.platformFeeRates, zbj: '0.8' },
    });
    expect(result.ok).toBe(false);
  });

  it('profileText 往返保留：偏好表单保存不丢个人画像文本', () => {
    const values = preferenceToFormValues(
      PreferenceSchema.parse({ profileText: '十年后端经验，擅长爬虫与自动化' }),
    );
    expect(values.profileText).toBe('十年后端经验，擅长爬虫与自动化');
    const result = formValuesToPreference(values);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.preference.profileText).toBe('十年后端经验，擅长爬虫与自动化');
    }
  });
});

describe('policyToFormValues / formValuesToPolicy', () => {
  it('默认策略转成表单字符串（报价取整转元）', () => {
    const values = policyToFormValues(ScoringPolicySchema.parse({}));
    expect(values.developmentWeights.commercialValue).toBe('25');
    expect(values.priceRoundingYuan).toBe('100');
    expect(values.timeReturnCurve).toEqual([
      { ratio: '0', score: '0' },
      { ratio: '0.5', score: '25' },
      { ratio: '1', score: '75' },
      { ratio: '1.5', score: '100' },
    ]);
  });

  it('表单值转回策略：报价取整元转分', () => {
    const values = policyToFormValues(ScoringPolicySchema.parse({}));
    const updated = { ...values, priceRoundingYuan: '50' };
    const result = formValuesToPolicy(updated);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.policy.priceRoundingCents).toBe(5000);
      expect(result.policy.weights.development.commercialValue).toBe(25);
    }
  });

  it('未知维度分超出 0-100 返回 ok:false', () => {
    const values = policyToFormValues(ScoringPolicySchema.parse({}));
    const result = formValuesToPolicy({ ...values, unknownDimensionScore: '120' });
    expect(result.ok).toBe(false);
  });

  it('时间收益曲线点非法数字返回 ok:false', () => {
    const values = policyToFormValues(ScoringPolicySchema.parse({}));
    const curve = values.timeReturnCurve.map((point, index) =>
      index === 0 ? { ratio: 'x', score: '0' } : point,
    );
    const result = formValuesToPolicy({ ...values, timeReturnCurve: curve });
    expect(result.ok).toBe(false);
  });
});
