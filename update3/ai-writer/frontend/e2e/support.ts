import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

export const SUPABASE_URL = 'http://supabase.test'
export const TEST_EMAIL = 'appwrite01@gmail.com'
export const TEST_PASSWORD = 'e2e-password'

/** The e2e suite mocks the API so it runs without a backend or database. */
export async function mockApi(page: Page) {
  await page.route('**/api/v1/workspace/overview', (route) =>
    route.fulfill({
      json: {
        data: {
          app_name: 'AI Writer',
          version: '0.1.0',
          environment: 'development',
          api_version: 'v1',
          features: [{ key: 'documents', available: false, planned_phase: 4 }],
        },
        meta: { request_id: 'e2e-overview' },
      },
    }),
  )
  await page.route('**/api/v1/ready', (route) =>
    route.fulfill({
      json: {
        data: { status: 'ready', checks: { database: 'ok' } },
        meta: { request_id: 'e2e-ready' },
      },
    }),
  )
}

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
}

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

/** Fakes the Supabase Auth endpoints. `wrongPassword` makes sign-in fail like a bad login. */
export async function mockSupabase(page: Page, options: { wrongPassword?: boolean } = {}) {
  await page.route(`${SUPABASE_URL}/**`, async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: CORS_HEADERS })
    }
    const url = new URL(request.url())
    if (url.pathname.endsWith('/token')) {
      if (options.wrongPassword) {
        return route.fulfill({
          status: 400,
          headers: CORS_HEADERS,
          json: {
            code: 'invalid_credentials',
            error_code: 'invalid_credentials',
            msg: 'Invalid login credentials',
          },
        })
      }
      const now = Math.floor(Date.now() / 1000)
      const jwt = [
        base64url({ alg: 'ES256', typ: 'JWT' }),
        base64url({ sub: 'u1', email: TEST_EMAIL, aud: 'authenticated', exp: now + 3600 }),
        'signature',
      ].join('.')
      return route.fulfill({
        headers: CORS_HEADERS,
        json: {
          access_token: jwt,
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: now + 3600,
          refresh_token: 'e2e-refresh',
          user: {
            id: '11111111-1111-4111-8111-111111111111',
            aud: 'authenticated',
            role: 'authenticated',
            email: TEST_EMAIL,
            app_metadata: {},
            user_metadata: {},
            created_at: '2026-12-10T00:00:00Z',
          },
        },
      })
    }
    return route.fulfill({ status: 204, headers: CORS_HEADERS })
  })
  await page.route('**/api/v1/me**', (route) =>
    route.fulfill({
      json: {
        data: {
          id: '11111111-1111-4111-8111-111111111111',
          email: TEST_EMAIL,
          display_name: null,
          created_at: '2026-12-10T00:00:00Z',
          settings: { ui_language: 'en', theme: 'system', is_customized: false },
        },
        meta: { request_id: 'e2e-me' },
      },
    }),
  )
}

/** Sign in through the real form (Supabase is mocked). The session persists across reloads. */
export async function signIn(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
  await page.getByLabel('Email address').fill(TEST_EMAIL)
  await page.getByLabel('Password').fill(TEST_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
}
