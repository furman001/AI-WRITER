import type { z } from 'zod'
import { getApiBaseUrl } from './config'
import { ApiError } from './errors'
import { envelopeSchema, errorEnvelopeSchema } from './schemas'

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

/**
 * GET a JSON resource from the backend and validate it against `schema`.
 * Throws ApiError for HTTP errors, network failures and responses that break the contract.
 */
export async function apiGet<S extends z.ZodType>(
  path: string,
  schema: S,
  options: { signal?: AbortSignal } = {},
): Promise<z.output<S>> {
  let response: Response
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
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
