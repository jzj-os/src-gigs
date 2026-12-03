import { PreferenceSchema, ScoringPolicySchema, SourceConfigSchema } from '@os/shared';
import type { SourceConfig } from '@os/shared';
import type { Db } from '../src/db/index.js';
import { createDb } from '../src/db/index.js';

// 02-data-model.md §3：幂等种子（upsert），可重复执行。
export async function seedDatabase(db: Db): Promise<void> {
  const sourceConfig = SourceConfigSchema.parse({});

  // T-13 / 八戒兼职 / Boss直聘兼职：真实平台列表页 URL。
  // 新建来源时带入；已存在的来源不覆盖（负责人可在来源管理页修改）。
  const sourceConfigs: Record<string, SourceConfig> = {
    programmer_inn: SourceConfigSchema.parse({
      listUrls: ['https://job.proginn.com/job/'],
    }),
    zbj_jianzhi: SourceConfigSchema.parse({
      listUrls: [
        'https://jianzhi.zbj.com/search.html?keyword=AI',
        'https://jianzhi.zbj.com/search.html?keyword=配音',
        'https://jianzhi.zbj.com/search.html?keyword=文案',
      ],
    }),
    // CDP 搭车模式：连接用户手动启动的真实 Chrome（--remote-debugging-port=9222），
    // 不自行启动浏览器。minIntervalMs 降低到 5s：列表 + 详情点击都受限速，
    // 8s 默认会让单轮 15 条详情采完超过 3 分钟。
    boss_zhipin: SourceConfigSchema.parse({
      // 多精准关键词（2026-12-03）：泛"兼职"搜出来的是店员/客服类，全部被
      // 分类淘汰；换成软件/AI 相关兼职搜索词（仿 zbj_jianzhi 多关键词模式）
      listUrls: [
        'https://www.zhipin.com/web/geek/jobs?city=101020100&query=兼职%20开发',
        'https://www.zhipin.com/web/geek/jobs?city=101020100&query=Python%20兼职',
        'https://www.zhipin.com/web/geek/jobs?city=101020100&query=AI%20兼职',
      ],
      cdpEndpoint: 'http://127.0.0.1:9222',
      minIntervalMs: 5000,
    }),
  };

  const sources = [
    { code: 'programmer_inn', name: '程序员客栈', enabled: false },
    { code: 'zbj_jianzhi', name: '八戒兼职', enabled: false },
    { code: 'boss_zhipin', name: 'Boss直聘兼职', enabled: false },
    { code: 'manual', name: '手动录入', enabled: true },
  ] as const;

  for (const source of sources) {
    const config = sourceConfigs[source.code] ?? sourceConfig;
    await db.source.upsert({
      where: { code: source.code },
      update: {},
      create: {
        code: source.code,
        name: source.name,
        enabled: source.enabled,
        config,
      },
    });
  }

  await db.setting.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      preference: PreferenceSchema.parse({}),
      policy: ScoringPolicySchema.parse({}),
    },
  });
}

const isDirectRun = process.argv[1]?.replace(/\\/g, '/').endsWith('prisma/seed.ts');

if (isDirectRun) {
  // 与 prisma.config.ts 的 datasource 默认值一致：未设置 DATABASE_URL 时落到本地默认库，
  // 保证 README 的从零启动步骤（pnpm db:migrate → pnpm db:seed）无需额外环境变量。
  const databaseUrl =
    process.env.DATABASE_URL ?? 'postgresql://order_scout:change_me@127.0.0.1:5432/order_scout';
  const db = createDb(databaseUrl);
  seedDatabase(db)
    .then(() => {
      console.log('种子数据写入完成');
    })
    .finally(() => db.$disconnect());
}
