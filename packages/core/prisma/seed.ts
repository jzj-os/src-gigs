import { PreferenceSchema, ScoringPolicySchema, SourceConfigSchema } from '@os/shared';
import type { Db } from '../src/db/index.js';
import { createDb } from '../src/db/index.js';

// 02-data-model.md §3：幂等种子（upsert），可重复执行。
export async function seedDatabase(db: Db): Promise<void> {
  const sourceConfig = SourceConfigSchema.parse({});

  // T-13 / 八戒兼职：真实平台列表页 URL。
  // 新建来源时带入；已存在的来源不覆盖（负责人可在来源管理页修改）。
  const listUrls: Record<string, string[]> = {
    programmer_inn: ['https://job.proginn.com/job/'],
    zbj_jianzhi: [
      'https://jianzhi.zbj.com/search.html?keyword=AI',
      'https://jianzhi.zbj.com/search.html?keyword=配音',
      'https://jianzhi.zbj.com/search.html?keyword=文案',
    ],
  };

  const sources = [
    { code: 'programmer_inn', name: '程序员客栈', enabled: false },
    { code: 'zbj_jianzhi', name: '八戒兼职', enabled: false },
    { code: 'manual', name: '手动录入', enabled: true },
  ] as const;

  for (const source of sources) {
    const urls = listUrls[source.code];
    const config = urls === undefined ? sourceConfig : SourceConfigSchema.parse({ listUrls: urls });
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
