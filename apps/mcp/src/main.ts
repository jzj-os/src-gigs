import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { loadSnapshotFile } from '@os/core/rl';

import { loadMcpEnv } from './env';
import { createRlMcpServer } from './server';

// 10-rl-monitor.md「只读 MCP 契约 v1」：stdio 入口。
// stdout 只写 MCP 协议数据；启动失败只写 stderr（变量名），不带路径或文件内容。
async function main(): Promise<void> {
  const env = loadMcpEnv(process.env);
  const server = createRlMcpServer({
    // 每次调用重新读取文件：采集器原子替换快照后，下一次查询即读到新版本
    loadSnapshot: () => loadSnapshotFile(env.snapshotPath),
    now: env.now,
  });
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`[gigs-mcp] 启动失败：${message}\n`);
  process.exit(1);
});
