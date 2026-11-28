import { describe, expect, it } from 'vitest';

import { apiError, apiSuccess } from './envelope';

describe('API 响应信封', () => {
  it('apiSuccess 返回 success:true 和 data', () => {
    const result = apiSuccess({ id: 'o-1' });

    expect(result).toEqual({ success: true, data: { id: 'o-1' } });
  });

  it('apiSuccess 可携带分页 meta', () => {
    const result = apiSuccess([], { total: 42, page: 2, pageSize: 20 });

    expect(result.meta).toEqual({ total: 42, page: 2, pageSize: 20 });
  });

  it('apiError 返回 success:false 和错误码、信息', () => {
    const result = apiError('NOT_FOUND', '商机不存在');

    expect(result).toEqual({
      success: false,
      error: { code: 'NOT_FOUND', message: '商机不存在' },
    });
  });

  it('apiError 未传 details 时不包含 details 字段', () => {
    const result = apiError('NOT_FOUND', '商机不存在');

    expect(result.error).not.toHaveProperty('details');
  });

  it('apiError 携带可选 details', () => {
    const details = [{ path: ['title'], message: '必填' }];
    const result = apiError('VALIDATION_ERROR', '参数不合法', details);

    expect(result.error.details).toEqual(details);
  });
});
