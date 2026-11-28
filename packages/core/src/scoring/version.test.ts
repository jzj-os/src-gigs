import { describe, expect, it } from 'vitest';

import { SCORING_CODE_VERSION } from './version';

describe('SCORING_CODE_VERSION', () => {
  it('初始版本为 scoring@1', () => {
    expect(SCORING_CODE_VERSION).toBe('scoring@1');
  });
});
