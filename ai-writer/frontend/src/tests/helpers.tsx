import { QueryClient } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { vi } from 'vitest'
import { AppProviders } from '@/app/providers/AppProviders'
import { routes } from '@/app/router'

export const overviewPayload = {
  data: {
    app_name: 'AI Writer',
    version: '0.1.0',
    environment: 'development',
    api_version: 'v1',
    features: [
      { key: 'documents', available: false, planned_phase: 4 },
      { key: 'ai_writing', available: false, planned_phase: 5 },
    ],
  },
  meta: { request_id: 'req-overview-1' },
}

export const readyPayload = {
  data: { status: 'ready', checks: { database: 'ok' } },
  meta: { request_id: 'req-ready-1' },
}

type Handler = () => Response | Promise<Response>

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Stub fetch with per-path handlers. Unknown paths fail the test loudly. */
export function mockApi(handlers: Record<string, Handler>) {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    const handler = handlers[url.pathname]
    if (!handler) return Promise.reject(new Error(`Unexpected request: ${url.pathname}`))
    return Promise.resolve(handler())
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

export const healthyApi = () =>
  mockApi({
    '/api/v1/workspace/overview': () => jsonResponse(overviewPayload),
    '/api/v1/ready': () => jsonResponse(readyPayload),
  })

export function renderApp(initialPath = '/') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] })
  return render(
    <AppProviders queryClient={queryClient}>
      <RouterProvider router={router} />
    </AppProviders>,
  )
}
