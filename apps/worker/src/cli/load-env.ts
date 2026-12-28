import fs from 'node:fs';

// CLI 入口加载仓库根目录的 .env。README 的约定是「填好 .env 后直接 pnpm cli …」，
// 而配置只读 process.env——不加载的话新终端里第一条命令就会报「环境变量校验失败」。
// 已经在环境里设置的变量优先；空值不写入，让程序用自己的默认值。

const ASSIGNMENT = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;
const COMMENT_PREFIX = '#';
const COMMENT_MARKER = ' #';

export function loadEnvFile(
  filePath: string,
  env: NodeJS.ProcessEnv = process.env,
): 'loaded' | 'missing' {
  if (!fs.existsSync(filePath)) return 'missing';
  const lines = fs.readFileSync(filePath, 'utf8').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '' || line.startsWith(COMMENT_PREFIX)) continue;
    const matched = ASSIGNMENT.exec(line);
    const key = matched?.[1];
    if (key === undefined || env[key] !== undefined) continue;
    const value = parseValue(matched?.[2] ?? '');
    if (value !== '') env[key] = value;
  }
  return 'loaded';
}

// 引号包裹的原样取引号内（保留空格）；未加引号的去掉行尾注释
function parseValue(raw: string): string {
  const trimmed = raw.trim();
  const quote = trimmed[0];
  if ((quote === '"' || quote === "'") && trimmed.length >= 2 && trimmed.endsWith(quote)) {
    return trimmed.slice(1, -1);
  }
  const commentAt = trimmed.indexOf(COMMENT_MARKER);
  return (commentAt === -1 ? trimmed : trimmed.slice(0, commentAt)).trim();
}
