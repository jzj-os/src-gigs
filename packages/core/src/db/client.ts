import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../generated/client';

export type Db = PrismaClient;

// 02-data-model.md §4：连接串由环境变量提供（prisma.config.ts 同源）。
export function createDb(databaseUrl: string): Db {
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  return new PrismaClient({ adapter });
}
