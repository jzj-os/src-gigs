import fs from 'node:fs';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpError, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { parseSnapshotText } from '@os/core/rl';
import { QUERY_RL_INPUT_JSON_SCHEMA, QUERY_RL_TOOL_NAME, RlQueryResultSchema } from '@os/shared';
import { describe, expect, it } from 'vitest';

import { createRlMcpServer, type RlMcpDeps } from './server';

// 10-rl-monitor.md「只读 MCP 契约 v1」：stdio MCP 只提供 query_rl；
// 非法入参按协议错误拒绝；快照失败不伪装成功；输出经过出参契约校验。
// 这里用内存传输测试 server 逻辑（无 I/O）；真实 stdio 进程见 main.int.test.ts。
const EXAMPLE = fs.readFileSync(
  new URL('../../../docs/design/rl-v1.example.json', import.meta.url),
  'utf8',
);
const NOW = new Date('2026-12-26T14:30:00+08:00');

function sampleDeps(overrides: Partial<RlMcpDeps> = {}): RlMcpDeps {
  return {
    loadSnapshot: async () => parseSnapshotText(EXAMPLE),
    now: () => NOW,
    ...overrides,
  };
}

async function connect(deps: RlMcpDeps): Promise<Client> {
  const server = createRlMcpServer(deps);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

interface ToolOutput {
  readonly isError: boolean;
  readonly parsed: unknown;
  readonly text: string;
}

async function callJson(client: Client, args: Record<string, unknown> = {}): Promise<ToolOutput> {
  // 未传 compat 时 SDK 的返回类型是新旧协议的联合；本 server 只产出新协议结果
  const result = (await client.callTool({
    name: QUERY_RL_TOOL_NAME,
    arguments: args,
  })) as CallToolResult;
  const text = result.content
    .flatMap((content) => (content.type === 'text' ? [content.text] : []))
    .join('\n');
  return { isError: result.isError === true, parsed: JSON.parse(text), text };
}

function isInvalidParams(error: unknown): boolean {
  return error instanceof McpError && error.code === -32602;
}

describe('RL 只读 MCP server', () => {
  it('初始化后只暴露一个工具 query_rl，带描述、入参 schema 与只读标注', async () => {
    const client = await connect(sampleDeps());

    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual(['query_rl']);
    const [tool] = tools;
    if (tool === undefined) throw new Error('应当有工具');
    expect(tool.inputSchema).toEqual(QUERY_RL_INPUT_JSON_SCHEMA);
    expect(tool.description).toContain('只读');
    expect(tool.description).toContain('不会');
    expect(tool.description).toContain('不可信');
    expect(tool.annotations?.readOnlyHint).toBe(true);
  });

  it('无参数调用返回 overview：样例的全部栏目与今日事件', async () => {
    const client = await connect(sampleDeps());

    const { isError, parsed } = await callJson(client);

    expect(isError).toBe(false);
    expect(parsed).toMatchObject({ status: 'ok', view: 'overview', site: null });
    expect((parsed as { channels: unknown[] }).channels).toHaveLength(4);
    expect((parsed as { events: unknown[] }).events).toHaveLength(2);
  });

  it('入参透传给查询：只看 TalentsAI 通知', async () => {
    const client = await connect(sampleDeps());

    const { parsed } = await callJson(client, { view: 'notices', site: 'talents_ai' });

    const keys = (parsed as { channels: { site: string; channel: string }[] }).channels.map(
      (channel) => `${channel.site}/${channel.channel}`,
    );
    expect(keys).toEqual(['talents_ai/notices']);
  });

  it('输出经过出参契约校验', async () => {
    const client = await connect(sampleDeps());

    const { parsed } = await callJson(client, { view: 'changes' });

    expect(RlQueryResultSchema.safeParse(parsed).success).toBe(true);
  });

  it('时钟由进程注入：超过检查周期时输出带 stale', async () => {
    const client = await connect(
      sampleDeps({ now: () => new Date(NOW.getTime() + 31 * 60 * 1000) }),
    );

    const { parsed } = await callJson(client);

    const warnings = (parsed as { warnings: { code: string }[] }).warnings;
    expect(warnings.map((warning) => warning.code)).toEqual(['stale']);
  });

  it.each<[string, Record<string, unknown>]>([
    ['未知参数', { foo: 'bar' }],
    ['非法 site', { site: 'nope' }],
    ['since 用于非 changes 视图', { view: 'overview', since: '2026-12-26T00:00:00+08:00' }],
  ])('非法入参按协议错误拒绝（InvalidParams）：%s', async (_label, args) => {
    const client = await connect(sampleDeps());

    await expect(client.callTool({ name: QUERY_RL_TOOL_NAME, arguments: args })).rejects.toSatisfy(
      isInvalidParams,
    );
  });

  it('未知工具名按协议错误拒绝', async () => {
    const client = await connect(sampleDeps());

    await expect(client.callTool({ name: 'query_rl_write', arguments: {} })).rejects.toSatisfy(
      isInvalidParams,
    );
  });

  it.each([
    ['unavailable', '快照不可用：采集器尚未导出，或文件不可读'],
    ['unsupported_version', '不支持的快照版本：2（本工具只支持 1）'],
    ['invalid_snapshot', '快照结构与契约 v1 不符'],
  ] as const)('快照 %s：返回失败结果（isError），不是成功的空集', async (status, message) => {
    const client = await connect(
      sampleDeps({ loadSnapshot: async () => ({ ok: false, status, message }) }),
    );

    const { isError, parsed } = await callJson(client);

    expect(isError).toBe(true);
    expect(parsed).toEqual({ status, message, warnings: [] });
  });

  it('读取快照时抛出异常：返回 unavailable，且不透传异常信息', async () => {
    const client = await connect(
      sampleDeps({
        loadSnapshot: async () => {
          throw new Error('EACCES: /Users/someone/private/latest.json');
        },
      }),
    );

    const { isError, text, parsed } = await callJson(client);

    expect(isError).toBe(true);
    expect((parsed as { status: string }).status).toBe('unavailable');
    expect(text).not.toContain('/Users/someone');
    expect(text).not.toContain('EACCES');
  });
});
