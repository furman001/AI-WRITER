import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

export const SUPABASE_URL = 'http://supabase.test'
export const TEST_EMAIL = 'appwrite01@gmail.com'
export const TEST_PASSWORD = 'e2e-password'

interface StoredDocument {
  id: string
  title: string
  folder_id: string | null
  revision: number
  updated_at: string
  deleted_at: string | null
  created_at: string
  content: unknown
}

/** An in-memory /documents API (kept per page, so a reload still finds the saved data). */
async function mockDocuments(page: Page) {
  const docs = new Map<string, StoredDocument>()
  let counter = 0
  const envelope = (data: unknown) => ({ data, meta: { request_id: 'e2e-docs' } })
  const summary = (d: StoredDocument) => ({
    id: d.id,
    title: d.title,
    folder_id: d.folder_id,
    revision: d.revision,
    updated_at: d.updated_at,
    deleted_at: d.deleted_at,
  })

  const folders = new Map<string, { id: string; name: string }>()
  const folderOut = (f: { id: string; name: string }) => ({
    ...f,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  })
  await page.route('**/api/v1/folders**', async (route) => {
    const request = route.request()
    const method = request.method()
    const id = new URL(request.url()).pathname.split('/')[4]
    const body = request.postDataJSON() as Record<string, unknown> | null
    if (method === 'GET')
      return route.fulfill({ json: envelope([...folders.values()].map(folderOut)) })
    if (method === 'POST') {
      counter += 1
      const created = { id: `e2e-folder-${counter}`, name: String(body?.name ?? '') }
      folders.set(created.id, created)
      return route.fulfill({ status: 201, json: envelope(folderOut(created)) })
    }
    const target = folders.get(id ?? '')
    if (!target)
      return route.fulfill({
        status: 404,
        json: { error: { code: 'NOT_FOUND', message: 'x', request_id: 'e2e' } },
      })
    if (method === 'PATCH') target.name = String(body?.name ?? '')
    else {
      folders.delete(target.id)
      for (const d of docs.values()) if (d.folder_id === target.id) d.folder_id = null
      return route.fulfill({ json: envelope({ id: target.id }) })
    }
    return route.fulfill({ json: envelope(folderOut(target)) })
  })

  // Files (Phase 7): a small in-memory list; an upload is "processed" at once.
  const files: Record<string, unknown>[] = []
  await page.route('**/api/v1/files**', async (route) => {
    const request = route.request()
    const reply = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({ data, meta: { request_id: 'req-e2e' } }),
      })
    const ocr = /\/files\/([^/]+)\/ocr$/.exec(request.url())
    if (request.method() === 'POST' && ocr) {
      const target = files.find((f) => f.id === ocr[1])
      if (!target) return reply({}, 404)
      Object.assign(target, { status: 'processed', error_code: null, document_id: 'doc-from-ocr' })
      return reply(target)
    }
    if (request.method() === 'POST') {
      const name = decodeURIComponent(request.headers()['x-filename'] ?? 'file.txt')
      const isPicture = /\.(png|jpe?g|webp)$/i.test(name)
      const created = {
        id: `file-${files.length + 1}`,
        original_name: name,
        kind: isPicture ? 'image' : 'text',
        size_bytes: 5,
        status: isPicture ? 'needs_ocr' : 'processed',
        error_code: null,
        page_count: null,
        document_id: null,
        created_at: '2026-12-14T10:00:00Z',
        processed_at: '2026-12-14T10:00:01Z',
      }
      files.push(created)
      return reply(created, 201)
    }
    return reply([...files].reverse())
  })

  // Pictures (Phase 7): upload returns an id; viewing returns a 1x1 PNG.
  const onePixelPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  await page.route('**/api/v1/images**', async (route) => {
    if (route.request().method() === 'POST') {
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            id: '0b9c6c52-3f43-4a0e-9d6a-1c1f2a3b4c5d',
            content_type: 'image/png',
            size_bytes: onePixelPng.length,
          },
          meta: { request_id: 'req-e2e' },
        }),
      })
    }
    return route.fulfill({ status: 200, contentType: 'image/png', body: onePixelPng })
  })

  await page.route('**/api/v1/research/search', async (route) => {
    const body = route.request().postDataJSON() as { query: string }
    return route.fulfill({
      json: envelope({
        query: body.query,
        results: [
          {
            title: 'Solar basics',
            url: 'https://one.example/solar',
            snippet: 'Panels turn light into power.',
            site: 'one.example',
          },
        ],
      }),
    })
  })

  await page.route('**/api/v1/research/answer', async (route) =>
    route.fulfill({ json: envelope({ answer: 'Solar is clean [1].', used: [1] }) }),
  )

  await page.route('**/api/v1/ai/transform', async (route) => {
    const body = route.request().postDataJSON() as { action: string; text: string }
    return route.fulfill({
      json: envelope({ action: body.action, suggestion: `Improved: ${body.text}` }),
    })
  })

  await page.route('**/api/v1/documents**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    const path = url.pathname.replace('/api/v1/documents', '')
    const body = request.postDataJSON() as Record<string, unknown> | null
    const now = new Date().toISOString()

    if (path === '' && method === 'GET') {
      const trashed = url.searchParams.get('trashed') === 'true'
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      const items = [...docs.values()]
        .filter((d) => (d.deleted_at !== null) === trashed)
        .filter((d) => d.title.toLowerCase().includes(q))
        .filter(
          (d) =>
            !url.searchParams.get('folder_id') || d.folder_id === url.searchParams.get('folder_id'),
        )
        .filter((d) => url.searchParams.get('unfiled') !== 'true' || d.folder_id === null)
      return route.fulfill({ json: envelope(items.map(summary)) })
    }
    if (path === '' && method === 'POST') {
      counter += 1
      const created: StoredDocument = {
        id: `e2e-doc-${counter}`,
        title: String(body?.title ?? ''),
        folder_id: (body?.folder_id as string | undefined) ?? null,
        revision: 1,
        updated_at: now,
        created_at: now,
        deleted_at: null,
        content: { type: 'doc', content: [{ type: 'paragraph' }] },
      }
      docs.set(created.id, created)
      return route.fulfill({ status: 201, json: envelope(created) })
    }
    const doc = docs.get(path.split('/')[1] ?? '')
    if (!doc) {
      return route.fulfill({
        status: 404,
        json: { error: { code: 'NOT_FOUND', message: 'Document not found.', request_id: 'e2e' } },
      })
    }
    if (method === 'PUT' && path.endsWith('/folder')) {
      doc.folder_id = (body?.folder_id as string | null) ?? null
      return route.fulfill({ json: envelope(summary(doc)) })
    }
    if (method === 'POST' && path.endsWith('/duplicate')) {
      counter += 1
      const copy = {
        ...doc,
        id: `e2e-doc-${counter}`,
        title: String(body?.title ?? ''),
        revision: 1,
      }
      docs.set(copy.id, copy)
      return route.fulfill({ status: 201, json: envelope(copy) })
    }
    if (method === 'GET') return route.fulfill({ json: envelope(doc) })
    if (method === 'PATCH') {
      if (body?.base_revision !== doc.revision) {
        return route.fulfill({
          status: 409,
          json: {
            error: { code: 'REVISION_CONFLICT', message: 'Out of date.', request_id: 'e2e' },
          },
        })
      }
      if (typeof body.title === 'string') doc.title = body.title
      if (body.content) doc.content = body.content
      doc.revision += 1
      doc.updated_at = now
      return route.fulfill({ json: envelope(doc) })
    }
    if (method === 'DELETE' && path.endsWith('/permanent')) {
      docs.delete(doc.id)
      return route.fulfill({ json: envelope({ id: doc.id }) })
    }
    if (method === 'DELETE') doc.deleted_at = now
    if (method === 'POST') doc.deleted_at = null
    return route.fulfill({ json: envelope(summary(doc)) })
  })
}

/** The e2e suite mocks the API so it runs without a backend or database. */
export async function mockApi(page: Page) {
  await mockDocuments(page)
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
