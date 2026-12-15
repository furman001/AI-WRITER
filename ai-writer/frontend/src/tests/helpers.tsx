import { QueryClient } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { vi } from 'vitest'
import { AppProviders } from '@/app/providers/AppProviders'
import { routes } from '@/app/router'
import type { AuthClient, AuthSession } from '@/lib/auth/types'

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

export const mePayload = {
  data: {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'appwrite01@gmail.com',
    display_name: null,
    created_at: '2026-12-10T00:00:00Z',
    settings: { ui_language: 'en', theme: 'system', is_customized: false },
  },
  meta: { request_id: 'req-me-1' },
}

export const testSession: AuthSession = {
  email: 'appwrite01@gmail.com',
  accessToken: 'test-access-token',
}

/** An in-memory AuthClient. Pass `null` for a signed-out visitor. */
export function fakeAuthClient(
  initial: AuthSession | null = testSession,
  signInImpl?: (email: string, password: string) => Promise<void>,
): AuthClient & { signInCalls: [string, string][] } {
  let current = initial
  const listeners = new Set<(session: AuthSession | null) => void>()
  const notify = () => listeners.forEach((listener) => listener(current))
  const signInCalls: [string, string][] = []
  return {
    signInCalls,
    getSession: () => Promise.resolve(current),
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async signIn(email, password) {
      signInCalls.push([email, password])
      if (signInImpl) await signInImpl(email, password)
      current = { ...testSession, email }
      notify()
    },
    signOut() {
      current = null
      notify()
      return Promise.resolve()
    },
  }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Stub fetch with per-path handlers. Unknown paths fail the test loudly. */
export function mockApi(handlers: Record<string, Handler>) {
  const all: Record<string, Handler> = {
    '/api/v1/me': () => jsonResponse(mePayload),
    '/api/v1/me/settings': () => jsonResponse(mePayload),
    '/api/v1/documents': () => jsonResponse({ data: [], meta: { request_id: 'req-docs-1' } }),
    ...handlers,
  }
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    const handler = all[url.pathname]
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

export async function renderApp(
  initialPath = '/',
  authClient: AuthClient | null = fakeAuthClient(),
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] })
  const result = render(
    <AppProviders queryClient={queryClient} authClient={authClient}>
      <RouterProvider router={router} />
    </AppProviders>,
  )
  // Let the (fake) auth provider report the session, so the first screen is the real one.
  await act(async () => {
    await Promise.resolve()
  })
  return result
}
