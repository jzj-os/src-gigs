import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { appendExpiringEvents, expireOverdueOpportunities } from './auto-expire';
import { createDomainHarness, type DomainHarness } from '@os/core/testing';
import { makeOpportunityInput } from '@os/core/testing';

// 03-domain.md §1.4：maintenance hourly —— 自动过期与 opportunity.expiring 事件

const DAY_MS = 24 * 60 * 60 * 1000;
const FIXED_NOW = new Date('2026-11-29T04:00:00.000Z');

describe('expireOverdueOpportunities', () => {
  let harness: DomainHarness;
  let sourceIdCache: string | null = null;

  async function sourceId(): Promise<string> {
    sourceIdCache ??= await harness.seedSource('manual');
    return sourceIdCache;
  }

  beforeEach(async () => {
    harness = await createDomainHarness();
    await harness.reset();
    sourceIdCache = null;
  });

  afterEach(async () => {
    await harness.close();
  });

  async function seedOpportunity(overrides: {
    status?: 'new' | 'following' | 'watching' | 'rejected';
    deadlineAt?: Date | null;
  }): Promise<string> {
    const sid = await sourceId();
    const row = await harness.db.opportunity.create({
      data: {
        ...makeOpportunityInput(sid),
        status: overrides.status ?? 'new',
        deadlineAt:
          overrides.deadlineAt !== undefined
            ? overrides.deadlineAt
            : new Date(FIXED_NOW.getTime() - DAY_MS),
      },
    });
    return row.id;
  }

  it('截止时间已过且状态为 new/following/watching → expired，写 system 决策', async () => {
    const id = await seedOpportunity({ status: 'following' });

    const count = await expireOverdueOpportunities({
      db: harness.db,
      boss: null,
      actor: 'system',
      now: () => FIXED_NOW,
    });

    expect(count).toBe(1);
    const opportunity = await harness.db.opportunity.findUniqueOrThrow({ where: { id } });
    expect(opportunity.status).toBe('expired');
    const decision = await harness.db.decision.findFirstOrThrow({
      where: { opportunityId: id },
    });
    expect(decision.fromStatus).toBe('following');
    expect(decision.toStatus).toBe('expired');
    expect(decision.reason).toBe('deadline_passed');
    expect(decision.actor).toBe('system');
  });

  it('未到期或不在活跃状态的不处理', async () => {
    await seedOpportunity({ status: 'new', deadlineAt: new Date(FIXED_NOW.getTime() + DAY_MS) });
    await seedOpportunity({
      status: 'rejected',
      deadlineAt: new Date(FIXED_NOW.getTime() - DAY_MS),
    });
    await seedOpportunity({ status: 'watching', deadlineAt: null });

    const count = await expireOverdueOpportunities({
      db: harness.db,
      boss: null,
      actor: 'system',
      now: () => FIXED_NOW,
    });

    expect(count).toBe(0);
    expect(await harness.db.decision.count()).toBe(0);
  });
});

describe('appendExpiringEvents', () => {
  let harness: DomainHarness;
  let sourceIdCache: string | null = null;

  async function sourceId(): Promise<string> {
    sourceIdCache ??= await harness.seedSource('manual');
    return sourceIdCache;
  }

  beforeEach(async () => {
    harness = await createDomainHarness();
    await harness.reset();
    sourceIdCache = null;
  });

  afterEach(async () => {
    await harness.close();
  });

  /** 活跃状态 + 24 小时内截止 + 最新分达到阈值（默认 75） */
  async function seedQualifiedOpportunity(overrides: {
    status?: 'new' | 'following' | 'watching';
    deadlineAt?: Date;
    latestScore?: number | null;
  }): Promise<string> {
    const sid = await sourceId();
    const row = await harness.db.opportunity.create({
      data: {
        ...makeOpportunityInput(sid),
        status: overrides.status ?? 'new',
        deadlineAt:
          overrides.deadlineAt !== undefined
            ? overrides.deadlineAt
            : new Date(FIXED_NOW.getTime() + 12 * 60 * 60 * 1000),
        latestScore: overrides.latestScore ?? 80,
        latestScoreId:
          overrides.latestScore === null ? null : '00000000-0000-4000-8000-000000000099',
      },
    });
    return row.id;
  }

  it('24 小时内截止且达标的活跃商机写 expiring 事件', async () => {
    const id = await seedQualifiedOpportunity({ status: 'following' });

    const count = await appendExpiringEvents({
      db: harness.db,
      boss: null,
      actor: 'system',
      now: () => FIXED_NOW,
    });

    expect(count).toBe(1);
    const event = await harness.db.outboxEvent.findFirstOrThrow({
      where: { eventType: 'opportunity.expiring', entityId: id },
    });
    expect(event.payload).toMatchObject({
      data: { opportunityId: id, deadlineAt: expect.any(String) },
    });
  });

  it('每个商机最多一次：重复执行不再写', async () => {
    await seedQualifiedOpportunity({});

    await appendExpiringEvents({
      db: harness.db,
      boss: null,
      actor: 'system',
      now: () => FIXED_NOW,
    });
    const second = await appendExpiringEvents({
      db: harness.db,
      boss: null,
      actor: 'system',
      now: () => FIXED_NOW,
    });

    expect(second).toBe(0);
    expect(
      await harness.db.outboxEvent.count({ where: { eventType: 'opportunity.expiring' } }),
    ).toBe(1);
  });

  it('不达标、未截止内或非活跃状态的不写', async () => {
    await seedQualifiedOpportunity({ latestScore: 70 });
    await seedQualifiedOpportunity({ deadlineAt: new Date(FIXED_NOW.getTime() + 2 * DAY_MS) });
    await seedQualifiedOpportunity({ deadlineAt: new Date(FIXED_NOW.getTime() - 1000) });

    const count = await appendExpiringEvents({
      db: harness.db,
      boss: null,
      actor: 'system',
      now: () => FIXED_NOW,
    });

    expect(count).toBe(0);
  });
});
