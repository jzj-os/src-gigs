// 07-api.md §1：统一响应信封
export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta?: { total: number; page: number; pageSize: number };
}

export interface ApiError {
  success: false;
  error: { code: string; message: string; details?: unknown };
}

export function apiSuccess<T>(data: T, meta?: ApiSuccess<T>['meta']): ApiSuccess<T> {
  return meta === undefined ? { success: true, data } : { success: true, data, meta };
}

export function apiError(code: string, message: string, details?: unknown): ApiError {
  return details === undefined
    ? { success: false, error: { code, message } }
    : { success: false, error: { code, message, details } };
}
