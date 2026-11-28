import { describe, expect, it } from 'vitest';

import { isProfileInUseError } from './browser-manager';

// 06 §2：profile 被其他进程占用时给出可读错误。
// 当前 Chromium 对同一 profile 的并发启动不再报 ProcessSingleton（集成环境
// 无法真实复现），因此对错误识别函数做单元测试；识别逻辑与
// chromium.launchPersistentContext 的报错文案保持一致。
describe('profile 占用错误识别', () => {
  it('识别 ProcessSingleton 报错', () => {
    const error = new Error(
      'browserType.launchPersistentContext: Failed to create a ProcessSingleton for your profile directory. ' +
        'This most likely means the profile is already in use by another Chromium instance.',
    );
    expect(isProfileInUseError(error)).toBe(true);
  });

  it('识别 SingletonLock 相关报错', () => {
    expect(
      isProfileInUseError(new Error('Failed to create SingletonLock: profile is in use')),
    ).toBe(true);
    expect(isProfileInUseError(new Error('user data directory is already in use'))).toBe(true);
  });

  it('其他错误不误判', () => {
    expect(isProfileInUseError(new Error('net::ERR_CONNECTION_REFUSED'))).toBe(false);
    expect(isProfileInUseError(new Error('Executable does not exist'))).toBe(false);
    expect(isProfileInUseError('not an error object')).toBe(false);
  });
});
