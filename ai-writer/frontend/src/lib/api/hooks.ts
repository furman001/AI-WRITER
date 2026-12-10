import { useQuery } from '@tanstack/react-query'
import { getReadiness, getWorkspaceOverview } from './endpoints'

export const queryKeys = {
  overview: ['workspace', 'overview'] as const,
  readiness: ['health', 'ready'] as const,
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
