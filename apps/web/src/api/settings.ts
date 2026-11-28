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
