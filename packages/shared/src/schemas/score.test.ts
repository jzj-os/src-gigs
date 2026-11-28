import { describe, expect, it } from 'vitest';

import {
  DimensionJudgementSchema,
  EconomicsSchema,
  RecommendationSchema,
  ScoreBreakdownSchema,
  ScoreOutputSchema,
} from './score';

describe('RecommendationSchema', () => {
  it.each(['strong_yes', 'yes', 'maybe', 'no'] as const)('接受 %s', (value) => {
    expect(RecommendationSchema.parse(value)).toBe(value);
  });

  it('拒绝未知等级', () => {
    expect(() => RecommendationSchema.parse('excellent')).toThrow();
  });
});

describe('DimensionJudgementSchema', () => {
  it('接受合法等级与置信度', () => {
    const judgement = DimensionJudgementSchema.parse({
      level: 4,
      confidence: 0.8,
      evidence: ['客户预算明确'],
    });
    expect(judgement).toEqual({ level: 4, confidence: 0.8, evidence: ['客户预算明确'] });
  });

  it('level 可为 null（信息不足）', () => {
    expect(
      DimensionJudgementSchema.parse({ level: null, confidence: 0.2, evidence: ['未提及'] }).level,
    ).toBeNull();
  });

  it('level 超出 0-5 时拒绝', () => {
    expect(() =>
      DimensionJudgementSchema.parse({ level: 6, confidence: 0.5, evidence: ['x'] }),
    ).toThrow();
  });

  it('evidence 至少 1 条、至多 5 条', () => {
    expect(() =>
      DimensionJudgementSchema.parse({ level: 1, confidence: 0.5, evidence: [] }),
    ).toThrow();
    expect(() =>
      DimensionJudgementSchema.parse({
        level: 1,
        confidence: 0.5,
        evidence: ['1', '2', '3', '4', '5', '6'],
      }),
    ).toThrow();
  });
});

describe('ScoreBreakdownSchema', () => {
  it('解析完整明细并剥离未知字段', () => {
    const parsed = ScoreBreakdownSchema.parse({
      category: 'development',
      dimensions: [
        {
          key: 'techMatch',
          label: '技术匹配',
          weight: 20,
          score: 80,
          confidence: 0.9,
          unknown: false,
          source: 'llm',
          evidence: ['使用 TypeScript'],
        },
      ],
      unknownCount: 0,
      missingInformation: ['未提供部署环境'],
      vetoReasons: [],
      penalties: [],
      // LLM 不允许输出的字段（04-scoring.md §1）
      totalScore: 99,
    });
    expect(parsed).not.toHaveProperty('totalScore');
    expect(parsed.dimensions).toHaveLength(1);
  });

  it('拒绝未知分类', () => {
    expect(() =>
      ScoreBreakdownSchema.parse({
        category: 'other',
        dimensions: [],
        unknownCount: 0,
        missingInformation: [],
        vetoReasons: [],
        penalties: [],
      }),
    ).toThrow();
  });
});

describe('EconomicsSchema', () => {
  it('bufferedHours 与 price 是可选字段（仅开发项目）', () => {
    const economics = EconomicsSchema.parse({
      currency: 'CNY',
      humanHours: 10,
      externalCostCents: 0,
      feeRate: 0.1,
      revenueBasisCents: null,
      revenueBasisSource: null,
      netIncomeCents: null,
      hourlyNetCents: null,
      assumptions: [],
      flags: [],
    });
    expect(economics.bufferedHours).toBeUndefined();
    expect(economics.price).toBeUndefined();
  });

  it('price 包含三档报价', () => {
    const economics = EconomicsSchema.parse({
      currency: 'CNY',
      humanHours: 10,
      externalCostCents: 0,
      feeRate: 0,
      revenueBasisCents: 200000,
      revenueBasisSource: 'budget',
      netIncomeCents: 200000,
      hourlyNetCents: 20000,
      price: { floorCents: 100000, recommendedCents: 120000, highCents: 160000 },
      assumptions: [],
      flags: [],
    });
    expect(economics.price).toEqual({
      floorCents: 100000,
      recommendedCents: 120000,
      highCents: 160000,
    });
  });
});

describe('ScoreOutputSchema', () => {
  it('解析完整评分输出', () => {
    const output = ScoreOutputSchema.parse({
      totalScore: 82,
      confidence: 0.71,
      recommendation: 'strong_yes',
      breakdown: {
        category: 'development',
        dimensions: [],
        unknownCount: 0,
        missingInformation: [],
        vetoReasons: [],
        penalties: [],
      },
      economics: {
        currency: 'CNY',
        humanHours: 10,
        externalCostCents: 0,
        feeRate: 0.1,
        revenueBasisCents: 200000,
        revenueBasisSource: 'budget',
        netIncomeCents: 180000,
        hourlyNetCents: 18000,
        assumptions: [],
        flags: [],
      },
      scoringVersion: 'scoring@1',
    });
    expect(output.recommendation).toBe('strong_yes');
  });
});
