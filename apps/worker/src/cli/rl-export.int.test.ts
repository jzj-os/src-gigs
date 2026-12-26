import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { RlSnapshotSchema } from '@os/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  clearTables,
  createDb,
  makeRlProjectItem,
  makeRlProjectsBatch,
  TEST_DATABASE_URL,
  type Db,
} from '@os/core/testing';

import { exportRlSnapshot } from './rl-export';

// 10-rl-monitor.md「本机汇总」：`pnpm cli rl:export` 从数据库导出快照并原子写入。
describe('exportRlSnapshot（集成）', () => {
  let db: Db;
  let tmpDir: string;
  let filePath: string;

  beforeAll(async () => {
    db = createDb(TEST_DATABASE_URL);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-export-cli-int-'));
    filePath = path.join(tmpDir, 'latest.json');
  });

  beforeEach(async () => {
    await clearTables(db);
    await db.rlAccount.create({ data: { site: 'talents_ai', account: 'main', enabled: true } });
  });

  afterAll(async () => {
    await db.$disconnect();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('导出当前数据库状态为合法快照文件', async () => {
    const { ingestRlBatch } = await import('@os/core');
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: '2026-12-26T14:30:00+08:00',
        items: [makeRlProjectItem({ id: 'A', title: '项目 A' })],
      }),
    );

    const outcome = await exportRlSnapshot(db, {
      now: new Date('2026-12-26T14:35:00+08:00'),
      filePath,
    });

    expect(outcome).toBe('written');
    const snapshot = RlSnapshotSchema.parse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    expect(snapshot.channels[0]?.items.map((item) => item.id)).toEqual(['A']);
  });
});
