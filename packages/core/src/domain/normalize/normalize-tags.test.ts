import { describe, expect, it } from 'vitest';

import { MAX_TAGS, normalizeTags } from './normalize-tags';

describe('normalizeTags', () => {
  it('小写、去重、去空', () => {
    expect(normalizeTags(['Node.js', ' node.js', '', 'React', 'NODE.JS', '  '])).toEqual([
      'node.js',
      'react',
    ]);
  });

  it(`最多保留 ${MAX_TAGS} 个`, () => {
    const tags = Array.from({ length: 25 }, (_, i) => `标签${i + 1}`);
    const result = normalizeTags(tags);
    expect(result).toHaveLength(MAX_TAGS);
    expect(result).toEqual(tags.slice(0, MAX_TAGS));
  });
});
