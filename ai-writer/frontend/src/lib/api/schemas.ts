import { z } from 'zod'

/** Mirrors backend/app/core/schemas.py. Responses are validated at runtime, not just typed. */
export const metaSchema = z.object({ request_id: z.string().nullish() })

export const envelopeSchema = <T extends z.ZodType>(data: T) => z.object({ data, meta: metaSchema })

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    request_id: z.string().nullish(),
    details: z.array(z.record(z.string(), z.unknown())).nullish(),
  }),
})

export const workspaceOverviewSchema = z.object({
  app_name: z.string(),
  version: z.string(),
  environment: z.string(),
  api_version: z.string(),
  features: z.array(
    z.object({ key: z.string(), available: z.boolean(), planned_phase: z.number().int() }),
  ),
})
export type WorkspaceOverview = z.infer<typeof workspaceOverviewSchema>

export const readinessSchema = z.object({
  status: z.literal('ready'),
  checks: z.record(z.string(), z.literal('ok')),
})
export type Readiness = z.infer<typeof readinessSchema>

export const uiLanguageSchema = z.enum(['en', 'ur'])
export const themeSchema = z.enum(['light', 'dark', 'system'])

export const meSchema = z.object({
  id: z.string(),
  email: z.string(),
  display_name: z.string().nullable(),
  created_at: z.string(),
  settings: z.object({
    ui_language: uiLanguageSchema,
    theme: themeSchema,
    is_customized: z.boolean(),
  }),
})
export type Me = z.infer<typeof meSchema>

export const settingsUpdateSchema = z.object({
  ui_language: uiLanguageSchema.optional(),
  theme: themeSchema.optional(),
})
export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>

export const documentSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  folder_id: z.string().nullable(),
  revision: z.number().int(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
})
export type DocumentSummary = z.infer<typeof documentSummarySchema>

/** ProseMirror (Tiptap) JSON. The backend only guarantees `type: "doc"`. */
export const documentContentSchema = z.object({ type: z.literal('doc') }).passthrough()

export const documentSchema = documentSummarySchema.extend({
  content: documentContentSchema,
  created_at: z.string(),
})
export type DocumentFull = z.infer<typeof documentSchema>

export const deletedDocumentSchema = z.object({ id: z.string() })

export const folderSchema = z.object({
  id: z.string(),
  name: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
})
export type Folder = z.infer<typeof folderSchema>

export const deletedFolderSchema = z.object({ id: z.string() })

export const aiActionSchema = z.enum([
  'improve',
  'summarize',
  'translate_to_urdu',
  'translate_to_english',
  'continue',
])
export type AiAction = z.infer<typeof aiActionSchema>

export const aiResultSchema = z.object({ action: aiActionSchema, suggestion: z.string() })

export const searchOutputSchema = z.object({
  query: z.string(),
  results: z.array(
    z.object({ title: z.string(), url: z.string(), snippet: z.string(), site: z.string() }),
  ),
})
export type SearchOutput = z.infer<typeof searchOutputSchema>
export type SearchResult = SearchOutput['results'][number]

export const answerResultSchema = z.object({ answer: z.string(), used: z.array(z.number().int()) })
export type AnswerResult = z.infer<typeof answerResultSchema>

export const versionReasonSchema = z.enum(['auto', 'manual', 'ai_accepted', 'before_restore'])
export type VersionReason = z.infer<typeof versionReasonSchema>

export const versionSummarySchema = z.object({
  id: z.string(),
  document_id: z.string(),
  reason: versionReasonSchema,
  title: z.string(),
  char_count: z.number().int(),
  created_at: z.string(),
})
export type VersionSummary = z.infer<typeof versionSummarySchema>

export const versionSchema = versionSummarySchema.extend({ content: documentContentSchema })
export type VersionFull = z.infer<typeof versionSchema>

export const checkpointSchema = z.object({
  created: z.boolean(),
  version: versionSummarySchema.nullable(),
})

export const fileStatusSchema = z.enum(['queued', 'processing', 'processed', 'failed', 'needs_ocr'])
export type FileStatus = z.infer<typeof fileStatusSchema>

export const fileSchema = z.object({
  id: z.string(),
  original_name: z.string(),
  kind: z.enum(['text', 'markdown', 'docx', 'pdf', 'image']),
  size_bytes: z.number().int(),
  status: fileStatusSchema,
  error_code: z.string().nullable(),
  page_count: z.number().int().nullable(),
  document_id: z.string().nullable(),
  created_at: z.string(),
  processed_at: z.string().nullable(),
})
export type StoredFile = z.infer<typeof fileSchema>

export const deletedFileSchema = z.object({ id: z.string() })

export const imageSchema = z.object({
  id: z.string(),
  content_type: z.string(),
  size_bytes: z.number().int(),
})
export type StoredImage = z.infer<typeof imageSchema>
