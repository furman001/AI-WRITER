import { z } from 'zod'
import { apiDownload, apiGet, apiRequest } from './client'
import {
  aiResultSchema,
  answerResultSchema,
  checkpointSchema,
  deletedDocumentSchema,
  deletedFileSchema,
  deletedFolderSchema,
  documentSchema,
  documentSummarySchema,
  fileSchema,
  folderSchema,
  imageSchema,
  meSchema,
  readinessSchema,
  searchOutputSchema,
  versionSchema,
  versionSummarySchema,
  workspaceOverviewSchema,
} from './schemas'
import type { AiAction, SettingsUpdate } from './schemas'

export type CheckpointReason = 'auto' | 'manual' | 'ai_accepted'

export const getWorkspaceOverview = (signal?: AbortSignal) =>
  apiGet('/workspace/overview', workspaceOverviewSchema, { signal })

export const getReadiness = (signal?: AbortSignal) => apiGet('/ready', readinessSchema, { signal })

export const getMe = (signal?: AbortSignal) => apiGet('/me', meSchema, { signal })

export const updateMySettings = (changes: SettingsUpdate) =>
  apiRequest('PATCH', '/me/settings', meSchema, { body: changes })

export type DocumentSort = 'updated' | 'created' | 'title'

export interface DocumentListOptions {
  trashed: boolean
  query?: string
  sort?: DocumentSort
  /** Only documents in this folder. */
  folderId?: string
  /** Only documents that are in no folder (ignored when `folderId` is set). */
  unfiled?: boolean
}

export const listDocuments = (
  { trashed, query, sort, folderId, unfiled }: DocumentListOptions,
  signal?: AbortSignal,
) => {
  const params = new URLSearchParams()
  if (trashed) params.set('trashed', 'true')
  if (query) params.set('q', query)
  if (sort && sort !== 'updated') params.set('sort', sort)
  if (folderId) params.set('folder_id', folderId)
  else if (unfiled) params.set('unfiled', 'true')
  const suffix = params.size > 0 ? `?${params.toString()}` : ''
  return apiGet(`/documents${suffix}`, z.array(documentSummarySchema), { signal })
}

export const duplicateDocument = (id: string, title: string) =>
  apiRequest('POST', `/documents/${id}/duplicate`, documentSchema, { body: { title } })

export const getDocument = (id: string, signal?: AbortSignal) =>
  apiGet(`/documents/${id}`, documentSchema, { signal })

export const createDocument = (title = '', folderId?: string) =>
  apiRequest('POST', '/documents', documentSchema, {
    body: folderId ? { title, folder_id: folderId } : { title },
  })

export const moveDocument = (id: string, folderId: string | null) =>
  apiRequest('PUT', `/documents/${id}/folder`, documentSummarySchema, {
    body: { folder_id: folderId },
  })

export const listFolders = (signal?: AbortSignal) =>
  apiGet('/folders', z.array(folderSchema), { signal })

export const createFolder = (name: string) =>
  apiRequest('POST', '/folders', folderSchema, { body: { name } })

export const renameFolder = (id: string, name: string) =>
  apiRequest('PATCH', `/folders/${id}`, folderSchema, { body: { name } })

export const deleteFolder = (id: string) =>
  apiRequest('DELETE', `/folders/${id}`, deletedFolderSchema)

export interface DocumentSave {
  base_revision: number
  title?: string
  content?: Record<string, unknown>
}

export const saveDocument = (id: string, changes: DocumentSave) =>
  apiRequest('PATCH', `/documents/${id}`, documentSchema, { body: changes })

export const trashDocument = (id: string) =>
  apiRequest('DELETE', `/documents/${id}`, documentSummarySchema)

export const restoreDocument = (id: string) =>
  apiRequest('POST', `/documents/${id}/restore`, documentSummarySchema)

export const deleteDocumentForever = (id: string) =>
  apiRequest('DELETE', `/documents/${id}/permanent`, deletedDocumentSchema)

export const transformText = (action: AiAction, text: string) =>
  apiRequest('POST', '/ai/transform', aiResultSchema, { body: { action, text } })

export const searchWeb = (query: string) =>
  apiRequest('POST', '/research/search', searchOutputSchema, { body: { query } })

export const answerFromSources = (
  question: string,
  sources: { title: string; url: string; snippet: string }[],
) => apiRequest('POST', '/research/answer', answerResultSchema, { body: { question, sources } })

export const listVersions = (documentId: string, signal?: AbortSignal) =>
  apiGet(`/documents/${documentId}/versions`, z.array(versionSummarySchema), { signal })

export const getVersion = (documentId: string, versionId: string, signal?: AbortSignal) =>
  apiGet(`/documents/${documentId}/versions/${versionId}`, versionSchema, { signal })

export const createVersion = (documentId: string, reason: CheckpointReason) =>
  apiRequest('POST', `/documents/${documentId}/versions`, checkpointSchema, { body: { reason } })

export const restoreVersion = (documentId: string, versionId: string, baseRevision: number) =>
  apiRequest('POST', `/documents/${documentId}/versions/${versionId}/restore`, documentSchema, {
    body: { base_revision: baseRevision },
  })

export const listFiles = (signal?: AbortSignal) => apiGet('/files', z.array(fileSchema), { signal })

export const uploadFile = (file: File) => apiRequest('POST', '/files', fileSchema, { file })

/** Sends the file to the AI provider to read its text (OCR). Only called after the owner agrees. */
export const readFileWithAi = (id: string) => apiRequest('POST', `/files/${id}/ocr`, fileSchema)

export const deleteFile = (id: string) => apiRequest('DELETE', `/files/${id}`, deletedFileSchema)

export const downloadFile = (id: string) => apiDownload(`/files/${id}/download`)

export const uploadImage = (image: File) =>
  apiRequest('POST', '/images', imageSchema, { binary: image })

/** The picture as a Blob (an <img> cannot send the sign-in header, so it is fetched here). */
export const fetchImage = (id: string) => apiDownload(`/images/${encodeURIComponent(id)}`)
