import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';

import { PreferenceSchema, ScoringPolicySchema } from '@os/shared';

import { createDb, clearTables, TEST_DATABASE_URL, type Db } from '../testing';
import { appendEvent } from './outbox';

describe('appendEvent（集成）', () => {
  let db: Db;

  beforeAll(async () => {
    db = createDb(TEST_DATABASE_URL);
  });

  beforeEach(async () => {
    await clearTables(db);
    await db.setting.create({
      data: {
        id: 'default',
        preference: PreferenceSchema.parse({}),
        policy: ScoringPolicySchema.parse({}),
      },
    });
  });

  afterAll(async () => {
    await clearTables(db);
    await db.$disconnect();
  });

  it('写入 pending 事件，payload 为事件信封（eventId 与记录 id 一致）', async () => {
    const event = await appendEvent(
      db,
      'opportunity.created',
      '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4a',
      {
        opportunityId: '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4a',
        sourceCode: 'manual',
        title: '开发小程序',
        budgetText: '5000',
        url: 'https://example.com/1',
      },
    );

    const row = await db.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(row.eventType).toBe('opportunity.created');
    expect(row.status).toBe('pending');
    expect(row.payload).toEqual({
      eventId: row.id,
      eventType: 'opportunity.created',
      occurredAt: row.occurredAt.toISOString(),
      data: {
        opportunityId: row.entityId,
        sourceCode: 'manual',
        title: '开发小程序',
        budgetText: '5000',
        url: 'https://example.com/1',
      },
    });
  });

  it('不同事件写入不同 id', async () => {
    const entityId = '01933d2e-8f26-7a2a-b3d4-9f8e7d6c5b4b';
    const a = await appendEvent(db, 'opportunity.created', entityId, {});
    const b = await appendEvent(db, 'opportunity.qualified', entityId, {});
    expect(a.id).not.toBe(b.id);
  });
});
