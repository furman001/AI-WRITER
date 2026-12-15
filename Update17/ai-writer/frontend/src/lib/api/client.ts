import type { z } from 'zod'
import { getAccessToken } from './auth-token'
import { getApiBaseUrl } from './config'
import { ApiError } from './errors'
import { envelopeSchema, errorEnvelopeSchema } from './schemas'

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

interface RequestOptions {
  signal?: AbortSignal
  /** JSON body for PATCH/POST requests. */
  body?: unknown
  /** A file sent as the raw request body (uploads). The name travels in a header, not the URL. */
  file?: File
  /** Raw bytes sent as the body with no file name (pictures for documents). */
  binary?: Blob
}

/**
 * Call the backend and validate the JSON response against `schema`. Sends the signed-in user's
 * access token (if any) in the Authorization header.
 * Throws ApiError for HTTP errors, network failures and responses that break the contract.
 */
export async function apiRequest<S extends z.ZodType>(
  method: 'GET' | 'PATCH' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  schema: S,
  options: RequestOptions = {},
): Promise<z.output<S>> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  const token = await getAccessToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options.file) {
    headers['Content-Type'] = 'application/octet-stream'
    headers['X-Filename'] = encodeURIComponent(options.file.name)
  }

  if (options.binary) headers['Content-Type'] = 'application/octet-stream'

  let response: Response
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method,
      headers,
      body:
        options.file ??
        options.binary ??
        (options.body === undefined ? undefined : JSON.stringify(options.body)),
      signal: options.signal,
    })
  } catch (error) {
    if (isAbortError(error)) throw error
    throw new ApiError(0, 'NETWORK_ERROR', 'Unable to reach the server.')
  }

  const payload: unknown = await response.json().catch(() => null)

  if (!response.ok) {
    const parsedError = errorEnvelopeSchema.safeParse(payload)
    if (parsedError.success) {
      const { code, message, request_id } = parsedError.data.error
      throw new ApiError(response.status, code, message, request_id ?? null)
    }
    // A gateway/proxy failure (no JSON error envelope) means the API itself is unreachable.
    const gatewayFailure = [502, 503, 504].includes(response.status)
    throw new ApiError(
      response.status,
      gatewayFailure ? 'NETWORK_ERROR' : 'HTTP_ERROR',
      `Request failed with ${response.status}.`,
    )
  }

  const parsed = envelopeSchema(schema).safeParse(payload)
  if (!parsed.success) {
    throw new ApiError(response.status, 'INVALID_RESPONSE', 'Unexpected response shape.')
  }
  return (parsed.data as { data: z.output<S> }).data
}

export const apiGet = <S extends z.ZodType>(
  path: string,
  schema: S,
  options: { signal?: AbortSignal } = {},
) => apiRequest('GET', path, schema, options)

/** Download a protected file as a Blob (the browser cannot add the sign-in header to a link). */
export async function apiDownload(path: string): Promise<Blob> {
  const headers: Record<string, string> = {}
  const token = await getAccessToken()
  if (token) headers.Authorization = `Bearer ${token}`
  let response: Response
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, { headers })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Unable to reach the server.')
  }
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null)
    const parsed = errorEnvelopeSchema.safeParse(payload)
    if (parsed.success) {
      const { code, message, request_id } = parsed.data.error
      throw new ApiError(response.status, code, message, request_id ?? null)
    }
    throw new ApiError(response.status, 'HTTP_ERROR', `Request failed with ${response.status}.`)
  }
  return response.blob()
}
