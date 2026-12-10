import { apiGet, apiRequest } from './client'
import { meSchema, readinessSchema, workspaceOverviewSchema } from './schemas'
import type { SettingsUpdate } from './schemas'

export const getWorkspaceOverview = (signal?: AbortSignal) =>
  apiGet('/workspace/overview', workspaceOverviewSchema, { signal })

export const getReadiness = (signal?: AbortSignal) => apiGet('/ready', readinessSchema, { signal })

export const getMe = (signal?: AbortSignal) => apiGet('/me', meSchema, { signal })

export const updateMySettings = (changes: SettingsUpdate) =>
  apiRequest('PATCH', '/me/settings', meSchema, { body: changes })
