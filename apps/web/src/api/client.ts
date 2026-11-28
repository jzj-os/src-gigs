// 08-web.md §1：fetch 封装，自动加 CSRF 头，解析信封，401 跳登录页
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: unknown };
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'order-scout');
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`/api/v1${path}`, { ...init, headers });

  if (res.status === 401 && !path.startsWith('/auth')) {
    window.location.assign('/login');
    throw new ApiError('UNAUTHORIZED', '未登录', 401);
  }

  let body: ApiEnvelope<T>;
  try {
    body = (await res.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError('INTERNAL_ERROR', `响应不是合法 JSON（HTTP ${res.status}）`, res.status);
  }

  if (!res.ok || !body.success || body.data === undefined) {
    const error = body.error ?? {
      code: 'INTERNAL_ERROR',
      message: `请求失败（HTTP ${res.status}）`,
    };
    throw new ApiError(error.code, error.message, res.status, error.details);
  }
  return body.data;
}

interface ApiEnvelopeWithMeta<T> extends ApiEnvelope<T> {
  meta?: { total: number; page: number; pageSize: number };
}

/** 同 api()，但把信封的 meta（分页信息）一并返回 */
export async function apiWithMeta<T>(
  path: string,
  init: RequestInit = {},
): Promise<{ data: T; meta?: { total: number; page: number; pageSize: number } }> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'order-scout');
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`/api/v1${path}`, { ...init, headers });

  if (res.status === 401 && !path.startsWith('/auth')) {
    window.location.assign('/login');
    throw new ApiError('UNAUTHORIZED', '未登录', 401);
  }

  let body: ApiEnvelopeWithMeta<T>;
  try {
    body = (await res.json()) as ApiEnvelopeWithMeta<T>;
  } catch {
    throw new ApiError('INTERNAL_ERROR', `响应不是合法 JSON（HTTP ${res.status}）`, res.status);
  }

  if (!res.ok || !body.success || body.data === undefined) {
    const error = body.error ?? {
      code: 'INTERNAL_ERROR',
      message: `请求失败（HTTP ${res.status}）`,
    };
    throw new ApiError(error.code, error.message, res.status, error.details);
  }
  return { data: body.data, meta: body.meta };
}
