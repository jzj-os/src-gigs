import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  createSkillsLoader,
  parseFrontMatter,
  resolveSkillsDir,
  type SkillId,
} from './skills-loader';

const SKILL_MD = `---
name: test-skill
version: 2.3.4
---

# Test Skill

正文
`;

describe('parseFrontMatter', () => {
  it('解析 name 与 version', () => {
    const { name, version } = parseFrontMatter(SKILL_MD);
    expect(name).toBe('test-skill');
    expect(version).toBe('2.3.4');
  });

  it('缺少 front matter 时抛出 SKILL_INVALID', () => {
    expect(() => parseFrontMatter('没有 front matter')).toThrowError(/SKILL_INVALID/);
  });

  it('缺少 name 或 version 时抛出 SKILL_INVALID', () => {
    expect(() => parseFrontMatter('---\nname: test-skill\n---\n\n正文')).toThrowError(
      /SKILL_INVALID/,
    );
  });
});

describe('createSkillsLoader', () => {
  it('从真实 packages/skills 目录加载 classify', () => {
    const loader = createSkillsLoader();
    const skill = loader.loadSkill('classify');
    expect(skill.name).toBe('classify');
    expect(skill.version).toBe('1.0.0');
    expect(skill.skillVersion).toBe('classify@1.0.0');
  });

  it('system 提示词按 system.md + SKILL.md + rubric.md 顺序拼接', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'skills-'));
    try {
      mkdirSync(path.join(dir, '_shared'), { recursive: true });
      mkdirSync(path.join(dir, 'project-scout'), { recursive: true });
      writeFileSync(path.join(dir, '_shared', 'system.md'), '系统规则');
      writeFileSync(path.join(dir, 'project-scout', 'SKILL.md'), SKILL_MD);
      writeFileSync(path.join(dir, 'project-scout', 'rubric.md'), '评分标准');
      const skill = createSkillsLoader(dir).loadSkill('project-scout');
      expect(skill.systemPrompt).toBe(['系统规则', SKILL_MD.trim(), '评分标准'].join('\n\n'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('没有 rubric.md 时 system 只含 system.md + SKILL.md', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'skills-'));
    try {
      mkdirSync(path.join(dir, '_shared'), { recursive: true });
      mkdirSync(path.join(dir, 'classify'), { recursive: true });
      writeFileSync(path.join(dir, '_shared', 'system.md'), '系统规则');
      writeFileSync(path.join(dir, 'classify', 'SKILL.md'), SKILL_MD);
      const skill = createSkillsLoader(dir).loadSkill('classify');
      expect(skill.systemPrompt.endsWith('正文')).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skills 目录不存在时抛出 SKILL_INVALID', () => {
    expect(() => createSkillsLoader('/nonexistent/skills').loadSkill('classify')).toThrowError(
      /SKILL_INVALID/,
    );
  });

  it('resolveSkillsDir 返回包含 classify 的真实目录', () => {
    const dir = resolveSkillsDir();
    expect(dir).toContain('packages/skills');
  });
});

describe('SKILL_ID 覆盖三个技能', () => {
  it.each(['classify', 'project-scout', 'automation-scout'] satisfies readonly SkillId[])(
    '%s 能从默认目录加载',
    (id) => {
      const skill = createSkillsLoader().loadSkill(id);
      expect(skill.name).toBe(id);
      expect(skill.systemPrompt.length).toBeGreaterThan(0);
    },
  );
});
