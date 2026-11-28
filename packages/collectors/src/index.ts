// 采集包：BrowserManager、SafeContext、Adapter 注册表、模拟站点。
// 见 docs/design/06-collector.md。
export type { SourceAdapter, RawListItem, RawDetail } from './types';
export { registerAdapter, getAdapter, resetAdapters } from './adapters';
export {
  createBrowserManager,
  SOURCE_IN_USE,
  ADAPTER_NOT_FOUND,
  type BrowserManager,
  type BrowserManagerOptions,
  type WithContextOptions,
} from './browser/browser-manager';
export { createSafeContext, type SafeContext } from './browser/safe-context';
export {
  ACCESS_RESTRICTED,
  CHALLENGE_DETECTED,
  SOURCE_UNAVAILABLE,
  SESSION_EXPIRED,
  UNEXPECTED_REDIRECT,
  CHALLENGE_KEYWORDS,
  evaluateGuards,
  hostOf,
} from './browser/guards';
export { PAGE_LIMIT_REACHED as PAGE_LIMIT_REACHED_CODE } from './browser/rate-limit';
export { PAGE_STRUCTURE_CHANGED, PAUSING_ERROR_CODES } from './codes';
export { startTestSite, type TestSite, type TestSiteState } from './test-site/server';
export { createTestSiteAdapter, TEST_SITE_SELECTORS } from './test-site/adapter';
