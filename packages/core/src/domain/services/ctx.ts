// 03-domain.md §8：领域服务上下文。boss 为 null 时跳过入队（纯库测试）。
import type { Boss } from '../../queue';
import type { Db } from '../../db/client';
import type { appendEvent } from '../../events/outbox';

export interface DomainCtx {
  readonly db: Db;
  readonly boss: Boss | null;
  readonly actor: string;
  readonly now: () => Date;
  /** 事件写入函数，默认为真实 appendEvent；测试可注入失败实现验证事务回滚 */
  readonly appendEvent?: typeof appendEvent;
}
