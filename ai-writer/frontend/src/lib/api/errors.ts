export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly requestId: string | null

  constructor(status: number, code: string, message: string, requestId: string | null = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.requestId = requestId
  }
}

const KNOWN_ERROR_CODES = [
  'NETWORK_ERROR',
  'SERVICE_UNAVAILABLE',
  'INVALID_RESPONSE',
  'INTERNAL_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'REVISION_CONFLICT',
  'RATE_LIMITED',
  'UPSTREAM_ERROR',
  'VALIDATION_ERROR',
  'AI_KEY_REJECTED',
  'AI_MODEL_NOT_FOUND',
  'AI_QUOTA_EXCEEDED',
  'AI_UNAVAILABLE',
  'SEARCH_KEY_REJECTED',
  'SEARCH_QUOTA_EXCEEDED',
  'FILE_TOO_LARGE',
  'UNSUPPORTED_FILE_TYPE',
  'INVALID_FILE',
] as const
export type KnownErrorCode = (typeof KNOWN_ERROR_CODES)[number]

/** Translation key for an error: known API codes get a specific message, others a generic one. */
export function errorMessageKey(error: unknown): `errors.${KnownErrorCode}` | 'errors.unknown' {
  if (error instanceof ApiError) {
    const code = KNOWN_ERROR_CODES.find((known) => known === error.code)
    if (code) return `errors.${code}`
  }
  return 'errors.unknown'
}
