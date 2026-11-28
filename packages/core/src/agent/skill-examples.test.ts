import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { AutomationAnalysisSchema, ClassificationSchema, ProjectAnalysisSchema } from '@os/shared';

import { resolveSkillsDir } from './skills-loader';

const SKILLS_DIR = resolveSkillsDir();

function readJsonBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  for (const match of markdown.matchAll(/```json\n([\s\S]*?)```/g)) {
    const raw = match[1];
    if (raw !== undefined) {
      blocks.push(raw);
    }
  }
  return blocks;
}

function readInlineJsonLines(markdown: string): string[] {
  const lines: string[] = [];
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      lines.push(trimmed);
    }
  }
  return lines;
}

describe('SKILL.md 示例与 schema 一致', () => {
  it('classify 的 ```json 示例块能通过 ClassificationSchema', () => {
    const markdown = readFileSync(join(SKILLS_DIR, 'classify', 'SKILL.md'), 'utf8');
    const blocks = readJsonBlocks(markdown);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(() => ClassificationSchema.parse(JSON.parse(block))).not.toThrow();
    }
  });

  it('project-scout 的 ```json 示例块能通过 ProjectAnalysisSchema', () => {
    const markdown = readFileSync(join(SKILLS_DIR, 'project-scout', 'SKILL.md'), 'utf8');
    const blocks = readJsonBlocks(markdown);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(() => ProjectAnalysisSchema.parse(JSON.parse(block))).not.toThrow();
    }
  });

  it('automation-scout 的 ```json 示例块能通过 AutomationAnalysisSchema', () => {
    const markdown = readFileSync(join(SKILLS_DIR, 'automation-scout', 'SKILL.md'), 'utf8');
    const blocks = readJsonBlocks(markdown);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(() => AutomationAnalysisSchema.parse(JSON.parse(block))).not.toThrow();
    }
  });

  it('classify examples.md 的单行 JSON 示例能通过 ClassificationSchema', () => {
    const markdown = readFileSync(join(SKILLS_DIR, 'classify', 'examples.md'), 'utf8');
    const lines = readInlineJsonLines(markdown);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const parsed: unknown = JSON.parse(line);
      expect(() => ClassificationSchema.parse(parsed)).not.toThrow();
    }
  });
});
