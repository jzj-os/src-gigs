import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { RL_MAX_EVENTS, RlSnapshotSchema } from '@os/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  clearTables,
  createDb,
  makeRlFailedBatch,
  makeRlNoticeItem,
  makeRlNoticesBatch,
  makeRlProjectItem,
  makeRlProjectsBatch,
  TEST_DATABASE_URL,
  type Db,
} from '../../testing';
import { AppError } from '../../errors';
import { buildRlSnapshot, writeRlSnapshot } from './export';
import { queryRlSnapshot } from './query';
import { RL_MAX_SNAPSHOT_BYTES } from './snapshot-source';
import { ingestRlBatch } from './ingest';

// 10-rl-monitor.md T-23：原子导出与 rl-v1.example.json 同一契约；首版只导出文件，不投递提醒。
const T1430 = '2026-12-26T14:30:00+08:00';
const NOW = new Date('2026-12-26T14:35:00+08:00');

describe('RL 快照导出（集成）', () => {
  let db: Db;
  let tmpDir: string;
  let filePath: string;

  beforeAll(async () => {
    db = createDb(TEST_DATABASE_URL);
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-export-int-'));
    filePath = path.join(tmpDir, 'RLMonitor', 'latest.json');
  });

  beforeEach(async () => {
    await clearTables(db);
    await db.rlAccount.create({ data: { site: 'talents_ai', account: 'main', enabled: true } });
  });

  afterAll(async () => {
    await db.$disconnect();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const project = (id: string, overrides: Partial<Parameters<typeof makeRlProjectItem>[0]> = {}) =>
    makeRlProjectItem({ id, title: `项目 ${id}`, ...overrides });

  it('导出结果与样例同一契约：通过 RlSnapshotSchema 校验，时间窗为上海最近 7 天', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1430, items: [project('A')] }));

    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(RlSnapshotSchema.safeParse(snapshot).success).toBe(true);
    expect(snapshot).toMatchObject({
      schemaVersion: 1,
      generatedAt: '2026-12-26T14:35:00+08:00',
      historyFrom: '2026-12-20T00:00:00+08:00',
    });
  });

  it('双站场景：成功栏目带当前列表与检查时间；未登录栏目无条目、从未成功', async () => {
    await db.rlAccount.create({ data: { site: 'siriser', account: 'main', enabled: true } });
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: T1430,
        items: [
          project('demo-p', {
            title: '示例项目 A',
            rawState: '可报名',
            url: 'https://www.talents-ai.com/',
          }),
        ],
      }),
    );
    await ingestRlBatch(
      db,
      makeRlNoticesBatch({
        checkedAt: T1430,
        items: [makeRlNoticeItem({ id: 'demo-n', title: '示例招募通知' })],
      }),
    );
    await ingestRlBatch(
      db,
      makeRlFailedBatch('projects', 'login_required', { site: 'siriser', checkedAt: T1430 }),
    );
    await ingestRlBatch(
      db,
      makeRlFailedBatch('notices', 'login_required', { site: 'siriser', checkedAt: T1430 }),
    );

    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(snapshot.channels).toMatchObject([
      {
        site: 'talents_ai',
        account: 'main',
        channel: 'projects',
        scope: 'all-v1',
        checkedAt: T1430,
        lastSuccessAt: T1430,
        status: 'ok',
        coverage: 'complete',
        items: [
          {
            id: 'demo-p',
            title: '示例项目 A',
            url: 'https://www.talents-ai.com/',
            state: 'open',
            rawState: '可报名',
            deadline: null,
          },
        ],
      },
      {
        site: 'talents_ai',
        channel: 'notices',
        status: 'ok',
        items: [{ id: 'demo-n', unread: true }],
      },
      {
        site: 'siriser',
        channel: 'projects',
        status: 'login_required',
        coverage: 'none',
        lastSuccessAt: null,
        items: [],
      },
      {
        site: 'siriser',
        channel: 'notices',
        status: 'login_required',
        coverage: 'none',
        lastSuccessAt: null,
        items: [],
      },
    ]);
  });

  it('失败栏目保留上次成功的完整列表', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1430, items: [project('A')] }));
    await ingestRlBatch(
      db,
      makeRlFailedBatch('projects', 'network_error', { checkedAt: '2026-12-26T14:45:00+08:00' }),
    );

    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(snapshot.channels[0]).toMatchObject({
      status: 'network_error',
      checkedAt: '2026-12-26T14:45:00+08:00',
      lastSuccessAt: T1430,
      items: [{ id: 'A' }],
    });
  });

  it('当前列表只含最近一次完整读取里仍在的条目；未见条目不导出', async () => {
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: T1430, items: [project('A'), project('B')] }),
    );
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ checkedAt: '2026-12-26T14:45:00+08:00', items: [project('A')] }),
    );

    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(snapshot.channels[0]?.items.map((item) => item.id)).toEqual(['A']);
  });

  it('只导出已启用的账号；从未检查过的栏目不出现', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1430, items: [project('A')] }));
    await db.rlAccount.create({ data: { site: 'siriser', account: 'main', enabled: true } });
    await db.rlAccount.create({
      data: { site: 'yanyun', account: 'main', enabled: true },
    });
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({ site: 'yanyun', checkedAt: T1430, items: [project('Y1')] }),
    );
    await db.rlAccount.updateMany({ where: { site: 'yanyun' }, data: { enabled: false } });

    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(snapshot.channels.map((channel) => `${channel.site}/${channel.channel}`)).toEqual([
      'talents_ai/projects',
    ]);
  });

  it('事件只含窗口内的，内嵌当时的脱敏条目，eventId 以 ev- 开头', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1430, items: [project('A')] }));
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: '2026-12-26T14:45:00+08:00',
        items: [
          project('A'),
          project('C', { url: 'https://evil.example.com/x', reward: '500 元' }),
        ],
      }),
    );
    await db.rlEvent.updateMany({ data: { at: new Date('2026-12-15T10:00:00+08:00') } });
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: '2026-12-26T15:00:00+08:00',
        items: [project('A'), project('C'), project('D')],
      }),
    );

    const snapshot = await buildRlSnapshot(db, { now: new Date('2026-12-26T15:05:00+08:00') });

    expect(snapshot.events).toHaveLength(1);
    expect(snapshot.events[0]).toMatchObject({
      eventId: expect.stringMatching(/^ev-/),
      kind: 'discovered',
      at: '2026-12-26T15:00:00+08:00',
      item: { id: 'D', title: '项目 D', url: null, deadline: null },
    });
  });

  it('导出读到的是同一时刻的数据库状态：栏目的成功时间与条目来自同一次读取', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1430, items: [project('A')] }));

    // 读到栏目状态之后暂停导出（仅测试使用的钩子），期间提交一次更新的采集批次
    const gate = createGate();
    const exporting = buildRlSnapshot(db, { now: NOW, afterStatesRead: gate.wait });
    await gate.reached;
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: '2026-12-26T14:45:00+08:00',
        items: [project('A'), project('C')],
      }),
    );
    gate.open();

    const snapshot = await exporting;

    // 栏目声称 lastSuccessAt 是 14:30，条目就必须是 14:30 的基线
    expect(snapshot.channels[0]).toMatchObject({ lastSuccessAt: T1430 });
    expect(snapshot.channels[0]?.items.map((item) => item.id)).toEqual(['A']);
    expect(snapshot.events).toEqual([]);
  });

  it('条目链接路径很长时导出照常成功（条目 ID 不超过契约的 200 字符上限）', async () => {
    const longUrl = `https://www.talents-ai.com/project/${'a'.repeat(250)}/detail`;
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: T1430,
        items: [makeRlProjectItem({ id: null, title: '路径很长的项目', url: longUrl })],
      }),
    );

    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(snapshot.channels[0]?.items[0]).toMatchObject({ url: longUrl });
    expect(snapshot.channels[0]?.items[0]?.id.length).toBeLessThanOrEqual(200);
  });

  it('原子写入：生成目标文件，目录 0700、文件 0600，不留临时文件', async () => {
    const snapshot = await buildRlSnapshot(db, { now: NOW });

    const outcome = await writeRlSnapshot(filePath, snapshot);

    expect(outcome).toBe('written');
    const content = fs.readFileSync(filePath, 'utf8');
    expect(RlSnapshotSchema.parse(JSON.parse(content))).toEqual(snapshot);
    expect(fs.statSync(filePath).mode & 0o777).toBe(0o600);
    expect(fs.statSync(path.dirname(filePath)).mode & 0o777).toBe(0o700);
    expect(fs.readdirSync(path.dirname(filePath))).toEqual(['latest.json']);
  });

  it('拒绝旧版本覆盖：已更新的快照不会被更早的导出替换', async () => {
    const newer = await buildRlSnapshot(db, { now: NOW });
    await writeRlSnapshot(filePath, newer);
    const older = { ...newer, generatedAt: '2026-12-26T14:00:00+08:00' };

    const outcome = await writeRlSnapshot(filePath, older);

    expect(outcome).toBe('skipped_older');
    expect(JSON.parse(fs.readFileSync(filePath, 'utf8'))).toEqual(newer);
  });

  it('已有文件损坏时直接覆盖（从数据库重建）', async () => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, 'not json');
    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(await writeRlSnapshot(filePath, snapshot)).toBe('written');
    expect(JSON.parse(fs.readFileSync(filePath, 'utf8'))).toEqual(snapshot);
  });

  it('写入失败时上一次成功的快照保持不变', async () => {
    const snapshot = await buildRlSnapshot(db, { now: NOW });
    await writeRlSnapshot(filePath, snapshot);
    const before = fs.readFileSync(filePath, 'utf8');
    fs.chmodSync(path.dirname(filePath), 0o500);

    try {
      await expect(
        writeRlSnapshot(filePath, { ...snapshot, generatedAt: '2026-12-26T15:00:00+08:00' }),
      ).rejects.toThrow();
      expect(fs.readFileSync(filePath, 'utf8')).toBe(before);
    } finally {
      fs.chmodSync(path.dirname(filePath), 0o700);
    }
  });

  it('导出不投递：待发送提醒保持 pending，数量不变', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1430, items: [project('A')] }));
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: '2026-12-26T14:45:00+08:00',
        items: [project('A'), project('C')],
      }),
    );
    const before = await db.rlReminder.findMany();

    await writeRlSnapshot(filePath, await buildRlSnapshot(db, { now: NOW }));

    const after = await db.rlReminder.findMany();
    expect(after.map((row) => [row.kind, row.status])).toEqual(
      before.map((row) => [row.kind, row.status]),
    );
    expect(after.every((row) => row.status === 'pending')).toBe(true);
  });

  it('没有任何已启用账号：导出空的合法快照', async () => {
    await db.rlAccount.updateMany({ data: { enabled: false } });

    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(RlSnapshotSchema.safeParse(snapshot).success).toBe(true);
    expect(snapshot.channels).toEqual([]);
    expect(snapshot.events).toEqual([]);
  });

  it('通知事件内嵌通知条目快照（id、标题、链接、未读）', async () => {
    await ingestRlBatch(
      db,
      makeRlNoticesBatch({ checkedAt: T1430, items: [makeRlNoticeItem({ id: 'N1' })] }),
    );
    await ingestRlBatch(
      db,
      makeRlNoticesBatch({
        checkedAt: '2026-12-26T14:45:00+08:00',
        items: [
          makeRlNoticeItem({ id: 'N1' }),
          makeRlNoticeItem({ id: 'N2', title: '示例通知 N2', unread: false }),
        ],
      }),
    );

    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(snapshot.events).toEqual([
      {
        site: 'talents_ai',
        account: 'main',
        channel: 'notices',
        scope: 'all-v1',
        eventId: expect.stringMatching(/^ev-/),
        kind: 'discovered',
        at: '2026-12-26T14:45:00+08:00',
        item: { id: 'N2', title: '示例通知 N2', url: null, unread: false },
      },
    ]);
  });

  it('平台未给出状态时条目状态留空；库里出现未知状态值时导出为 unknown', async () => {
    await ingestRlBatch(
      db,
      makeRlProjectsBatch({
        checkedAt: T1430,
        items: [project('X', { state: null }), project('Y')],
      }),
    );

    const before = await buildRlSnapshot(db, { now: NOW });
    // 同一批次读到的条目按身份键升序
    expect(before.channels[0]?.items).toMatchObject([
      { id: 'X', state: null },
      { id: 'Y', state: 'open' },
    ]);

    await db.rlItem.updateMany({ where: { itemKey: 'Y' }, data: { state: 'weird-value' } });
    const after = await buildRlSnapshot(db, { now: NOW });
    expect(after.channels[0]?.items).toMatchObject([
      { id: 'X', state: null },
      { id: 'Y', state: 'unknown' },
    ]);
  });

  it('平台按交付顺序排列，同一平台多个账号按别名排序', async () => {
    for (const account of ['main', 'alpha']) {
      await db.rlAccount.upsert({
        where: { site_account: { site: 'talents_ai', account } },
        update: {},
        create: { site: 'talents_ai', account, enabled: true },
      });
      await ingestRlBatch(
        db,
        makeRlProjectsBatch({ account, checkedAt: T1430, items: [project(`${account}-1`)] }),
      );
    }
    await db.rlAccount.create({ data: { site: 'siriser', account: 'main', enabled: true } });
    await ingestRlBatch(db, makeRlProjectsBatch({ site: 'siriser', checkedAt: T1430 }));

    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(snapshot.channels.map((channel) => `${channel.site}/${channel.account}`)).toEqual([
      'talents_ai/alpha',
      'talents_ai/main',
      'siriser/main',
    ]);
  });

  it('数据库里出现非法站点、非法筛选范围或从未尝试的行时跳过，不影响其他账号', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1430, items: [project('A')] }));
    // 绕过应用层校验写入的损坏行
    const valid = await db.rlAccount.findUniqueOrThrow({
      where: { site_account: { site: 'talents_ai', account: 'main' } },
    });
    const bogus = await db.rlAccount.create({
      data: { site: 'unknown_site', account: 'main', enabled: true },
    });
    await db.rlChannelState.create({
      data: { accountId: bogus.id, channel: 'projects', scope: 'all-v1' },
    });
    await db.rlChannelState.create({
      data: {
        accountId: valid.id,
        channel: 'notices',
        scope: 'bogus-scope',
        lastAttemptAt: new Date(T1430),
        lastStatus: 'ok',
        lastCoverage: 'complete',
        lastSuccessAt: new Date(T1430),
      },
    });
    await db.rlChannelState.create({
      data: { accountId: valid.id, channel: 'notices', scope: 'all-v1' },
    });

    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(snapshot.channels.map((channel) => `${channel.site}/${channel.scope}`)).toEqual([
      'talents_ai/all-v1',
    ]);
  });

  it('已有文件是合法 JSON 但缺少 generatedAt 时直接覆盖', async () => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, '{"foo":1}');
    const snapshot = await buildRlSnapshot(db, { now: NOW });

    expect(await writeRlSnapshot(filePath, snapshot)).toBe('written');
    expect(JSON.parse(fs.readFileSync(filePath, 'utf8'))).toEqual(snapshot);
  });

  it('上一次写入失败后，下一次导出照常写入', async () => {
    const snapshot = await buildRlSnapshot(db, { now: NOW });
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.chmodSync(path.dirname(filePath), 0o500);
    await expect(writeRlSnapshot(filePath, snapshot)).rejects.toThrow();
    fs.chmodSync(path.dirname(filePath), 0o700);

    expect(await writeRlSnapshot(filePath, snapshot)).toBe('written');
    expect(JSON.parse(fs.readFileSync(filePath, 'utf8'))).toEqual(snapshot);
  });

  // ---------- 跨进程互斥（worker 与 CLI 同时导出） ----------

  // filePath 在 beforeAll 才赋值，所以锁路径按需计算
  const lockPathOf = (): string => path.join(path.dirname(filePath), '.latest.json.lock');
  const freshSnapshot = async () => buildRlSnapshot(db, { now: NOW });
  const filesInDir = () => fs.readdirSync(path.dirname(filePath)).sort();

  it('写入后目录里只有快照本身，不留锁文件与临时文件', async () => {
    await writeRlSnapshot(filePath, await freshSnapshot());

    expect(filesInDir()).toEqual(['latest.json']);
  });

  it('锁被其他进程占用时等待其释放后再写入', async () => {
    await writeRlSnapshot(filePath, await freshSnapshot());
    fs.writeFileSync(lockPathOf(), '');
    let settled = false;
    const writing = writeRlSnapshot(filePath, await freshSnapshot(), {
      lock: { waitMs: 10_000, pollMs: 10 },
    }).then((outcome) => {
      settled = true;
      return outcome;
    });

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(settled).toBe(false);

    // 另一个进程写完释放锁
    await fs.promises.rm(lockPathOf());
    await expect(writing).resolves.toBe('written');
    expect(filesInDir()).toEqual(['latest.json']);
  });

  it('残留的过期锁（进程异常退出）会被打破', async () => {
    await writeRlSnapshot(filePath, await freshSnapshot());
    fs.writeFileSync(lockPathOf(), '');
    const past = new Date(Date.now() - 60_000);
    fs.utimesSync(lockPathOf(), past, past);

    await expect(
      writeRlSnapshot(filePath, await freshSnapshot(), { lock: { staleMs: 5_000, pollMs: 10 } }),
    ).resolves.toBe('written');
    expect(filesInDir()).toEqual(['latest.json']);
  });

  it('锁长时间不释放：放弃并报可重试错误，不改动已有快照也不抢别人的锁', async () => {
    const snapshot = await freshSnapshot();
    await writeRlSnapshot(filePath, snapshot);
    const before = fs.readFileSync(filePath, 'utf8');
    fs.writeFileSync(lockPathOf(), '');

    const attempt = writeRlSnapshot(filePath, snapshot, { lock: { waitMs: 100, pollMs: 10 } });
    await expect(attempt).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError && error.code === 'RL_SNAPSHOT_LOCKED' && error.retryable,
    );
    expect(fs.readFileSync(filePath, 'utf8')).toBe(before);
    expect(fs.existsSync(lockPathOf())).toBe(true);
    fs.rmSync(lockPathOf());
  });

  // ---------- 事件数量上限 ----------

  /** 批量造事件：每个事件一个条目（设为未见，不进栏目列表），全部属于 talents_ai/main */
  async function seedBulkEvents(
    groups: Record<string, number>,
    titleFactory: (index: number) => string = (index) => `批量项目 ${index}`,
  ): Promise<void> {
    const account = await db.rlAccount.findUniqueOrThrow({
      where: { site_account: { site: 'talents_ai', account: 'main' } },
    });
    let index = 0;
    for (const [at, count] of Object.entries(groups)) {
      for (let offset = 0; offset < count; offset += 500) {
        const size = Math.min(500, count - offset);
        const rows = Array.from({ length: size }, () => {
          index += 1;
          return { id: randomUUID(), key: `bulk-${index}`, title: titleFactory(index) };
        });
        await db.rlItem.createMany({
          data: rows.map((row) => ({
            id: row.id,
            accountId: account.id,
            channel: 'projects' as const,
            scope: 'all-v1',
            itemKey: row.key,
            keyKind: 'id',
            title: row.title,
            firstSeenAt: new Date(at),
            lastSeenAt: new Date(at),
            missStreak: 1,
          })),
        });
        await db.rlEvent.createMany({
          data: rows.map((row) => ({
            itemId: row.id,
            accountId: account.id,
            channel: 'projects' as const,
            scope: 'all-v1',
            itemKey: row.key,
            seq: 1,
            kind: 'discovered' as const,
            at: new Date(at),
            item: {
              id: row.key,
              title: row.title,
              url: null,
              state: 'open',
              rawState: null,
              deadline: null,
            },
          })),
        });
      }
    }
  }

  it('窗口内事件超过上限时按时间边界截断，并如实收紧 historyFrom', async () => {
    await seedBulkEvents({
      '2026-12-21T10:00:00+08:00': 3,
      '2026-12-22T10:00:00+08:00': RL_MAX_EVENTS,
    });

    const snapshot = await buildRlSnapshot(db, { now: NOW });

    // 最早那 3 条与第 5001 条同刻：整组丢弃，起点收紧到 12-22 10:00
    expect(snapshot.events).toHaveLength(RL_MAX_EVENTS);
    expect(snapshot.historyFrom).toBe('2026-12-22T10:00:00+08:00');
    const earlier = queryRlSnapshot(
      snapshot,
      { view: 'changes', since: '2026-12-21T10:00:00+08:00' },
      NOW,
    );
    expect(earlier.warnings.map((warning) => warning.code)).toEqual(['history_truncated']);
    const fromBoundary = queryRlSnapshot(
      snapshot,
      { view: 'changes', since: '2026-12-22T10:00:00+08:00' },
      NOW,
    );
    expect(fromBoundary.warnings).toEqual([]);
    expect(fromBoundary.events).toHaveLength(RL_MAX_EVENTS);
  });

  // ---------- 导出体积上限（与读取端同一个上限） ----------

  it('导出体积超过上限时裁掉最早的事件，文件仍是读取端能读的合法快照', async () => {
    // 5000 条事件、每条标题 300 个汉字：约 6 MB，超过读取端 4 MiB 上限
    await seedBulkEvents(
      {
        '2026-12-23T10:00:00+08:00': RL_MAX_EVENTS / 2,
        '2026-12-24T10:00:00+08:00': RL_MAX_EVENTS / 2,
      },
      (index) => `批量项目${index}${'长'.repeat(300)}`,
    );
    await writeRlSnapshot(filePath, await buildRlSnapshot(db, { now: NOW }));

    const bytes = fs.statSync(filePath).size;
    expect(bytes).toBeLessThanOrEqual(RL_MAX_SNAPSHOT_BYTES);
    const snapshot = RlSnapshotSchema.parse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    expect(snapshot.events).toHaveLength(RL_MAX_EVENTS / 2);
    expect(snapshot.historyFrom).toBe('2026-12-24T10:00:00+08:00');
    expect(snapshot.events.every((event) => event.at.startsWith('2026-12-24'))).toBe(true);
  });

  it('没有事件可裁剪时超限报错，保留上一次成功的快照', async () => {
    await ingestRlBatch(db, makeRlProjectsBatch({ checkedAt: T1430, items: [project('A')] }));
    const snapshot = await buildRlSnapshot(db, { now: NOW });
    await writeRlSnapshot(filePath, snapshot);
    const before = fs.readFileSync(filePath, 'utf8');

    await expect(writeRlSnapshot(filePath, snapshot, { maxBytes: 100 })).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'RL_SNAPSHOT_TOO_LARGE',
    );
    expect(fs.readFileSync(filePath, 'utf8')).toBe(before);
    expect(filesInDir()).toEqual(['latest.json']);
  });

  // ---------- 已有文件的可信度 ----------

  it('已有文件结构损坏但带未来时间戳：直接覆盖，不被永久阻塞', async () => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, '{"generatedAt":"2999-01-01T00:00:00+08:00","broken":true}');
    const snapshot = await freshSnapshot();

    expect(await writeRlSnapshot(filePath, snapshot)).toBe('written');
    expect(JSON.parse(fs.readFileSync(filePath, 'utf8'))).toEqual(snapshot);
  });

  it('已有合法快照的时间戳远在未来（时钟异常）：视为不可信，直接覆盖', async () => {
    const snapshot = await freshSnapshot();
    await writeRlSnapshot(filePath, {
      ...snapshot,
      generatedAt: '2999-01-01T00:00:00+08:00',
      historyFrom: '2998-12-25T00:00:00+08:00',
    });

    expect(await writeRlSnapshot(filePath, snapshot)).toBe('written');
  });
});

/** 测试用闸门：wait 在 open 之前一直挂起；reached 在 wait 被调用时兑现 */
function createGate(): { wait: () => Promise<void>; open: () => void; reached: Promise<void> } {
  let release: () => void = () => undefined;
  let announce: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reached = new Promise<void>((resolve) => {
    announce = resolve;
  });
  return {
    wait: async () => {
      announce();
      await released;
    },
    open: release,
    reached,
  };
}
