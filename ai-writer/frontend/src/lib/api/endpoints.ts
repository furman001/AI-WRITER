import { apiGet } from './client'
import { readinessSchema, workspaceOverviewSchema } from './schemas'

export const getWorkspaceOverview = (signal?: AbortSignal) =>
  apiGet('/workspace/overview', workspaceOverviewSchema, { signal })

export const getReadiness = (signal?: AbortSignal) => apiGet('/ready', readinessSchema, { signal })
