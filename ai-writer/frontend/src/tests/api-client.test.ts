import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { apiGet } from '@/lib/api/client'
import { ApiError, errorMessageKey } from '@/lib/api/errors'
import { jsonResponse, mockApi } from './helpers'

const schema = z.object({ value: z.number() })

describe('apiGet', () => {
  it('returns validated data from the success envelope', async () => {
    mockApi({
      '/api/v1/thing': () => jsonResponse({ data: { value: 7 }, meta: { request_id: 'r1' } }),
    })

    await expect(apiGet('/thing', schema)).resolves.toEqual({ value: 7 })
  })

  it('maps the error envelope to ApiError with code and request id', async () => {
    mockApi({
      '/api/v1/thing': () =>
        jsonResponse(
          { error: { code: 'SERVICE_UNAVAILABLE', message: 'down', request_id: 'req-9' } },
          503,
        ),
    })

    const error = await apiGet('/thing', schema).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE', requestId: 'req-9' })
  })

  it('reports network failures as NETWORK_ERROR', async () => {
    mockApi({})

    const error = await apiGet('/thing', schema).catch((caught: unknown) => caught)

    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' })
  })

  it('rejects responses that break the contract', async () => {
    mockApi({ '/api/v1/thing': () => jsonResponse({ data: { value: 'not a number' }, meta: {} }) })

    const error = await apiGet('/thing', schema).catch((caught: unknown) => caught)

    expect(error).toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it('treats a non-JSON gateway failure (502/503/504) as the API being unreachable', async () => {
    mockApi({ '/api/v1/thing': () => new Response('Bad gateway', { status: 502 }) })

    const error = await apiGet('/thing', schema).catch((caught: unknown) => caught)

    expect(error).toMatchObject({ status: 502, code: 'NETWORK_ERROR' })
  })

  it('keeps other non-JSON errors as HTTP_ERROR', async () => {
    mockApi({ '/api/v1/thing': () => new Response('<html>oops</html>', { status: 500 }) })

    const error = await apiGet('/thing', schema).catch((caught: unknown) => caught)

    expect(error).toMatchObject({ status: 500, code: 'HTTP_ERROR' })
  })
})

describe('errorMessageKey', () => {
  it('uses specific keys for known codes and a generic key otherwise', () => {
    expect(errorMessageKey(new ApiError(0, 'NETWORK_ERROR', 'x'))).toBe('errors.NETWORK_ERROR')
    expect(errorMessageKey(new ApiError(418, 'TEAPOT', 'x'))).toBe('errors.unknown')
    expect(errorMessageKey(new Error('boom'))).toBe('errors.unknown')
  })
})
