import { z } from 'zod';

// 07-api.md §2、§3.6：认证相关请求 schema，前后端共用
export const LoginRequestSchema = z.object({
  password: z.string().min(1),
});

export type LoginRequest = z.infer<typeof LoginRequestSchema>;
