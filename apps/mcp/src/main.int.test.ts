import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Stream } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { QUERY_RL_TOOL_NAME, RlQueryResultSchema } from '@os/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// 10-rl-monitor.md「只读 MCP 契约 v1」验收：用 rl-v1.example.json 跑通 stdio
// 初始化、列工具、查询；拒绝非法输入和损坏快照；进程只向 stdout 写协议数据。
// 启动方式与 `pnpm --filter @os/mcp start` 相同：tsx 直接运行 src/main.ts。
const APP_CWD = fileURLToPath(new URL('../', import.meta.url));
const EXAMPLE = new URL('../../../docs/design/rl-v1.example.json', import.meta.url);
// 测试时钟固定为样例的 generatedAt
const FIXED_NOW = '2026-12-26T14:30:00+08:00';
const SPAWN_ARGS = ['--import', 'tsx', 'src/main.ts'];
const RESPONSE_TIMEOUT_MS = 30_000;

let tmpDir: string;
let samplePath: string;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-mcp-int-'));
  samplePath = path.join(tmpDir, 'latest.json');
  fs.copyFileSync(EXAMPLE, samplePath);
});

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function childEnv(extra: Record<string, string | undefined>): Record<string, string> {
  const env: Record<string, string> = {
    RL_MONITOR_SNAPSHOT: samplePath,
    RL_MONITOR_NOW: FIXED_NOW,
    // 默认快照路径按 HOME 推导：指到临时目录，测试不会读到本机真实快照
    HOME: tmpDir,
  };
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

/** 启动后立即开始收集 stderr，避免错过进程快速退出时的输出 */
function collectStream(stream: Stream | null): Promise<string> {
  if (stream === null) return Promise.resolve('');
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.on('error', reject);
  });
}

function launch(env: Record<string, string>) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: SPAWN_ARGS,
    cwd: APP_CWD,
    env,
    stderr: 'pipe',
  });
  return {
    transport,
    client: new Client({ name: 'int-test', version: '0.0.0' }),
    stderr: collectStream(transport.stderr),
  };
}

async function callText(client: Client, args: Record<string, unknown>): Promise<string> {
  // 未传 compat 时 SDK 的返回类型是新旧协议的联合；本 server 只产出新协议结果
  const result = (await client.callTool({ name: QUERY_RL_TOOL_NAME, arguments: args })) as {
    isError?: boolean;
    content: { type: string; text?: string }[];
  };
  return result.content
    .flatMap((content) => (content.type === 'text' ? [content.text ?? ''] : []))
    .join('');
}

describe('gigs MCP（stdio 进程）', () => {
  it('初始化、列工具、查询样例快照', async () => {
    const { transport, client } = launch(childEnv({}));

    await client.connect(transport);
    try {
      expect(client.getServerVersion()?.name).toBe('gigs');

      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual(['query_rl']);

      const parsed = RlQueryResultSchema.parse(
        JSON.parse(await callText(client, { view: 'notices', site: 'talents_ai' })),
      );

      expect(parsed.status).toBe('ok');
      expect(
        parsed.status === 'ok' &&
          parsed.channels.map((channel) => `${channel.site}/${channel.channel}`),
      ).toEqual(['talents_ai/notices']);
      expect(parsed.warnings).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it('stdout 每一行都是 JSON-RPC（进程只向 stdout 写协议数据）', async () => {
    const child = spawn(process.execPath, SPAWN_ARGS, {
      cwd: APP_CWD,
      env: childEnv({}),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    try {
      const lines = await exchange(child, [
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-06-18',
            capabilities: {},
            clientInfo: { name: 'raw', version: '0' },
          },
        },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      ]);
      const messages = lines.map((line) => JSON.parse(line) as JsonRpcMessage);

      expect(messages.every((message) => message.jsonrpc === '2.0')).toBe(true);
      expect(messages.find((message) => message.id === 1)?.result).toMatchObject({
        serverInfo: { name: 'gigs' },
      });
      expect(messages.find((message) => message.id === 2)?.result).toMatchObject({
        tools: [{ name: 'query_rl' }],
      });
    } finally {
      child.kill();
    }
  });

  it('快照文件不存在：返回 unavailable（isError），不是成功的空集', async () => {
    const { transport, client } = launch(
      childEnv({ RL_MONITOR_SNAPSHOT: path.join(tmpDir, 'missing.json') }),
    );

    await client.connect(transport);
    try {
      const text = await callText(client, {});

      expect(text).toContain('"status": "unavailable"');
      expect(text).not.toContain('"channels"');
    } finally {
      await client.close();
    }
  });

  it('损坏的快照文件：返回 invalid_snapshot，且不透传文件内容', async () => {
    const broken = path.join(tmpDir, 'broken.json');
    fs.writeFileSync(broken, '{"schemaVersion":1,"secret":"do-not-leak"');
    const { transport, client } = launch(childEnv({ RL_MONITOR_SNAPSHOT: broken }));

    await client.connect(transport);
    try {
      const text = await callText(client, {});

      expect(text).toContain('"status": "invalid_snapshot"');
      expect(text).not.toContain('do-not-leak');
    } finally {
      await client.close();
    }
  });

  it('未设置 RL_MONITOR_SNAPSHOT：使用平台默认路径，读不到时返回 unavailable', async () => {
    const { transport, client } = launch(childEnv({ RL_MONITOR_SNAPSHOT: undefined }));

    await client.connect(transport);
    try {
      const text = await callText(client, {});

      expect(text).toContain('"status": "unavailable"');
    } finally {
      await client.close();
    }
  });

  it('RL_MONITOR_SNAPSHOT 是相对路径：进程启动失败，stderr 只提示变量名', async () => {
    const { transport, client, stderr } = launch(
      childEnv({ RL_MONITOR_SNAPSHOT: 'secret-place/latest.json' }),
    );

    await expect(client.connect(transport)).rejects.toThrow();

    const output = await stderr;
    expect(output).toContain('RL_MONITOR_SNAPSHOT');
    expect(output).not.toContain('secret-place');
  });
});

interface JsonRpcMessage {
  readonly jsonrpc: string;
  readonly id?: number;
  readonly result?: unknown;
}

/** 写入若干 JSON-RPC 消息，读回直到收到最后一个 id 的响应为止的 stdout 行 */
function exchange(child: ChildProcess, messages: unknown[]): Promise<string[]> {
  const lastId = Math.max(...messages.map((m) => (m as { id?: number }).id ?? 0));
  return new Promise((resolve, reject) => {
    const lines: string[] = [];
    let buffer = '';
    let settled = false;
    const timer = setTimeout(() => finish(new Error('等待响应超时')), RESPONSE_TIMEOUT_MS);
    function finish(error?: Error): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error === undefined) resolve(lines);
      else reject(error);
    }
    child.stdout?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const parts = buffer.split('\n');
      buffer = parts.pop() ?? '';
      for (const line of parts) {
        if (line.trim() === '') continue;
        lines.push(line);
        if ((JSON.parse(line) as JsonRpcMessage).id === lastId) finish();
      }
    });
    child.on('error', (error) => finish(error));
    child.on('exit', (code) => {
      if (!settled) finish(new Error(`进程提前退出（exit=${code}）`));
    });
    for (const message of messages) child.stdin?.write(`${JSON.stringify(message)}\n`);
  });
}
