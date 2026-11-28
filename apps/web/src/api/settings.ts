import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Preference, ScoringPolicy } from '@os/shared';

import { api } from './client';

// 07-api.md §3.4：设置。Web 用 preference.qualifiedThreshold 等渲染指标卡链接。
export interface SettingsDTO {
  preference: Preference;
  policy: ScoringPolicy;
}

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: () => api<SettingsDTO>('/settings'),
  });
}

export function useSaveSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (settings: SettingsDTO) =>
      api('/settings', { method: 'PUT', body: JSON.stringify(settings) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
    },
  });
}

// 08-web.md §3.7：按新设置重算全部（POST /settings/rescore → 202）
export function useRescoreAll() {
  return useMutation({
    mutationFn: () => api<{ queued: boolean }>('/settings/rescore', { method: 'POST' }),
  });
}

// 08-web.md §3.7：发送测试事件（POST /settings/webhook-test，返回响应状态码）
export function useWebhookTest() {
  return useMutation({
    mutationFn: () => api<{ statusCode: number }>('/settings/webhook-test', { method: 'POST' }),
  });
}
