// 05-agent.md §2/§4.1：读取 packages/skills/ 下的 SKILL.md 与 rubric.md，解析 front matter。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { AppError } from '../errors';

export type SkillId = 'classify' | 'project-scout' | 'automation-scout';

export const SKILL_IDS: readonly SkillId[] = ['classify', 'project-scout', 'automation-scout'];

export type LoadedSkill = {
  name: string;
  version: string;
  // 05-agent.md §4.3：<name>@<version>
  skillVersion: string;
  // system.md + SKILL.md + rubric.md（若有）拼接
  systemPrompt: string;
};

// 设计未覆盖：skills 目录定位。采用从本文件向上查找 packages/skills，
// 可通过 createSkillsLoader(skillsDir) 注入覆盖。
export function resolveSkillsDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  // 深度上限 8 层，防止死循环
  for (let i = 0; i < 8; i += 1) {
    const candidate = join(dir, 'packages', 'skills');
    if (existsSync(candidate)) {
      return resolve(candidate);
    }
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  throw new AppError('SKILL_INVALID', 'SKILL_INVALID: 未找到 packages/skills 目录');
}

const FRONT_MATTER_PATTERN = /^---\n([\s\S]*?)\n---/;

// 解析 SKILL.md front matter 中的 name 与 version
export function parseFrontMatter(markdown: string): { name: string; version: string } {
  const match = FRONT_MATTER_PATTERN.exec(markdown);
  if (match === null) {
    throw new AppError('SKILL_INVALID', 'SKILL_INVALID: SKILL.md 缺少 front matter');
  }
  const fields = new Map<string, string>();
  for (const line of match[1]?.split('\n') ?? []) {
    const idx = line.indexOf(':');
    if (idx > 0) {
      fields.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
    }
  }
  const name = fields.get('name');
  const version = fields.get('version');
  if (name === undefined || name === '' || version === undefined || version === '') {
    throw new AppError('SKILL_INVALID', 'SKILL_INVALID: front matter 缺少 name 或 version');
  }
  return { name, version };
}

function readOrThrow(dir: string, file: string): string {
  const full = join(dir, file);
  if (!existsSync(full)) {
    throw new AppError('SKILL_INVALID', `SKILL_INVALID: 缺少文件 ${file}`);
  }
  return readFileSync(full, 'utf8');
}

export type SkillsLoader = {
  loadSkill: (id: SkillId) => LoadedSkill;
};

export function createSkillsLoader(skillsDir: string = resolveSkillsDir()): SkillsLoader {
  const loadSkill = (id: SkillId): LoadedSkill => {
    const dir = join(skillsDir, id);
    const shared = readOrThrow(skillsDir, join('_shared', 'system.md'));
    const markdown = readOrThrow(dir, 'SKILL.md');
    const rubricPath = join(dir, 'rubric.md');
    const rubric = existsSync(rubricPath) ? readFileSync(rubricPath, 'utf8') : null;
    const { name, version } = parseFrontMatter(markdown);
    const body = rubric === null ? markdown.trim() : `${markdown.trim()}\n\n${rubric.trim()}`;
    return {
      name,
      version,
      skillVersion: `${name}@${version}`,
      systemPrompt: `${shared.trim()}\n\n${body}`,
    };
  };
  return { loadSkill };
}
