import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getMe, getReadiness, getWorkspaceOverview, updateMySettings } from './endpoints'

export const queryKeys = {
  overview: ['workspace', 'overview'] as const,
  readiness: ['health', 'ready'] as const,
  me: ['me'] as const,
}

export const useWorkspaceOverview = () =>
  useQuery({
    queryKey: queryKeys.overview,
    queryFn: ({ signal }) => getWorkspaceOverview(signal),
  })

export const useReadiness = () =>
  useQuery({
    queryKey: queryKeys.readiness,
    queryFn: ({ signal }) => getReadiness(signal),
    refetchInterval: 30_000,
  })

export const useMe = () =>
  useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => getMe(signal),
    retry: false,
  })

/** Saves preferences on the server. Failures are ignored: the choice is also kept in the browser. */
export function useSaveSettings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: updateMySettings,
    onSuccess: (me) => queryClient.setQueryData(queryKeys.me, me),
  })
}
