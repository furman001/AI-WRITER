import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, mePayload, renderApp } from './helpers'

interface FakeFile {
  id: string
  original_name: string
  kind: 'text' | 'markdown' | 'docx' | 'pdf' | 'image'
  size_bytes: number
  status: 'queued' | 'processing' | 'processed' | 'failed' | 'needs_ocr'
  error_code: string | null
  page_count: number | null
  document_id: string | null
  created_at: string
  processed_at: string | null
}

const makeFile = (overrides: Partial<FakeFile> = {}): FakeFile => ({
  id: 'file-1',
  original_name: 'Report.docx',
  kind: 'docx',
  size_bytes: 2048,
  status: 'processed',
  error_code: null,
  page_count: null,
  document_id: 'doc-9',
  created_at: '2026-12-14T10:00:00Z',
  processed_at: '2026-12-14T10:00:02Z',
  ...overrides,
})

const ok = (data: unknown, status = 200) =>
  jsonResponse({ data, meta: { request_id: 'req-test' } }, status)

interface Call {
  method: string
  path: string
  headers: Record<string, string>
  body: unknown
}

function fakeBackend(
  initial: FakeFile[],
  options: { uploadFails?: string; ocrFails?: string } = {},
) {
  const files = [...initial]
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://localhost')
      const method = init?.method ?? 'GET'
      calls.push({
        method,
        path: url.pathname,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body,
      })
      const path = url.pathname.replace('/api/v1', '')
      if (path === '/me') return Promise.resolve(jsonResponse(mePayload))
      if (path === '/documents') return Promise.resolve(ok([]))
      if (path === '/files' && method === 'GET') return Promise.resolve(ok([...files].reverse()))
      if (path === '/files' && method === 'POST') {
        if (options.uploadFails) {
          return Promise.resolve(
            jsonResponse(
              { error: { code: options.uploadFails, message: 'x', request_id: 'r' } },
              415,
            ),
          )
        }
        const sent = init?.body as File
        const created = makeFile({
          id: `file-${files.length + 1}`,
          original_name: sent.name,
          status: 'queued',
          document_id: null,
          processed_at: null,
        })
        files.push(created)
        return Promise.resolve(ok(created, 201))
      }
      const ocrMatch = /^\/files\/([^/]+)\/ocr$/.exec(path)
      if (ocrMatch && method === 'POST') {
        if (options.ocrFails) {
          return Promise.resolve(
            jsonResponse({ error: { code: options.ocrFails, message: 'x', request_id: 'r' } }, 503),
          )
        }
        const target = files.find((f) => f.id === ocrMatch[1])!
        target.status = 'queued'
        target.error_code = null
        return Promise.resolve(ok(target))
      }
      const deleteMatch = /^\/files\/([^/]+)$/.exec(path)
      if (deleteMatch && method === 'DELETE') {
        const index = files.findIndex((f) => f.id === deleteMatch[1])
        files.splice(index, 1)
        return Promise.resolve(ok({ id: deleteMatch[1] }))
      }
      return Promise.resolve(jsonResponse({ error: { code: 'NOT_FOUND', message: 'x' } }, 404))
    }),
  )
  return { calls, files }
}

afterEach(() => vi.unstubAllGlobals())

describe('files page', () => {
  it('lists files with their state and a link to the document made from them', async () => {
    fakeBackend([
      makeFile(),
      makeFile({
        id: 'file-2',
        original_name: 'scan.pdf',
        kind: 'pdf',
        status: 'failed',
        error_code: 'NO_TEXT',
        document_id: null,
      }),
    ])
    await renderApp('/files')

    const list = await screen.findByRole('list', { name: 'Uploaded files' })
    const ready = within(list).getByText('Report.docx').closest('li')!
    expect(within(ready).getByText('Ready')).toBeInTheDocument()
    expect(within(ready).getByRole('link', { name: 'Open document' })).toHaveAttribute(
      'href',
      '/documents/doc-9',
    )
    const failed = within(list).getByText('scan.pdf').closest('li')!
    expect(within(failed).getByText('Failed')).toBeInTheDocument()
    expect(within(failed).getByRole('alert')).toHaveTextContent('No readable text was found')
    expect(within(failed).queryByRole('link', { name: 'Open document' })).toBeNull()
  })

  it('shows an empty state', async () => {
    fakeBackend([])
    await renderApp('/files')
    expect(await screen.findByText('No files yet.')).toBeInTheDocument()
  })

  it('uploads a file as the raw body with the name in a header', async () => {
    const { calls } = fakeBackend([])
    await renderApp('/files')
    await screen.findByText('No files yet.')

    const file = new File(['hello'], 'My notes اردو.txt', { type: 'text/plain' })
    await userEvent.upload(screen.getByTestId('file-input'), file)

    expect(await screen.findByText('My notes اردو.txt')).toBeInTheDocument()
    expect(screen.getByText('Waiting')).toBeInTheDocument()
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/v1/files')!
    expect(post.body).toBe(file)
    expect(post.path).not.toContain('notes') // the name is not in the URL
    expect(post.headers['X-Filename']).toBe(encodeURIComponent('My notes اردو.txt'))
    expect(post.headers['Content-Type']).toBe('application/octet-stream')
  })

  it('rejects unsupported types and big files before sending anything', async () => {
    const { calls } = fakeBackend([])
    await renderApp('/files')
    await screen.findByText('No files yet.')

    const input = screen.getByTestId('file-input')
    await userEvent.upload(input, new File(['x'], 'tool.exe'), { applyAccept: false })
    expect(await screen.findByRole('alert')).toHaveTextContent('tool.exe: is not a supported type')

    const big = new File(['x'], 'big.txt')
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 })
    await userEvent.upload(input, big)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('big.txt: is larger'))
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('explains a server refusal', async () => {
    fakeBackend([], { uploadFails: 'UNSUPPORTED_FILE_TYPE' })
    await renderApp('/files')
    await screen.findByText('No files yet.')
    await userEvent.upload(screen.getByTestId('file-input'), new File(['x'], 'a.txt'))
    expect(await screen.findByRole('alert')).toHaveTextContent('This file type is not supported')
  })

  it('deletes a file only after confirmation', async () => {
    const { files } = fakeBackend([makeFile()])
    const confirm = vi.spyOn(window, 'confirm')
    await renderApp('/files')
    await screen.findByText('Report.docx')

    confirm.mockReturnValueOnce(false)
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(files).toHaveLength(1)

    confirm.mockReturnValueOnce(true)
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(files).toHaveLength(0))
    expect(await screen.findByText('No files yet.')).toBeInTheDocument()
    confirm.mockRestore()
  })

  const scan = (overrides: Partial<FakeFile> = {}) =>
    makeFile({
      id: 'file-5',
      original_name: 'scan.pdf',
      kind: 'pdf',
      status: 'needs_ocr',
      error_code: 'NO_TEXT',
      document_id: null,
      processed_at: null,
      ...overrides,
    })

  it('offers AI reading for a scan and sends nothing until the owner confirms', async () => {
    const { calls, files } = fakeBackend([scan()])
    await renderApp('/files')
    const row = (await screen.findByText('scan.pdf')).closest('li')!
    expect(within(row).getByText('Needs AI reading')).toBeInTheDocument()
    expect(within(row).getByText(/No selectable text was found/)).toBeInTheDocument()

    await userEvent.click(within(row).getByRole('button', { name: 'Read text with AI' }))
    const notice = within(row).getByRole('group', { name: 'Send this file to Google?' })
    expect(notice).toHaveTextContent('sent over the internet to Google Gemini')
    expect(calls.some((c) => c.path.endsWith('/ocr'))).toBe(false)

    await userEvent.click(within(notice).getByRole('button', { name: 'Cancel' }))
    expect(calls.some((c) => c.path.endsWith('/ocr'))).toBe(false)
    expect(within(row).queryByRole('group')).toBeNull()

    await userEvent.click(within(row).getByRole('button', { name: 'Read text with AI' }))
    await userEvent.click(screen.getByRole('button', { name: 'Send and read' }))
    await waitFor(() =>
      expect(
        calls.filter((c) => c.method === 'POST' && c.path === '/api/v1/files/file-5/ocr'),
      ).toHaveLength(1),
    )
    expect(files[0]?.status).toBe('queued')
  })

  it('shows why the last AI reading failed and lets the owner try again', async () => {
    fakeBackend([scan({ error_code: 'OCR_RATE_LIMITED' })])
    await renderApp('/files')
    const row = (await screen.findByText('scan.pdf')).closest('li')!
    expect(within(row).getByRole('alert')).toHaveTextContent('usage limit was reached')
    expect(within(row).getByRole('button', { name: 'Read text with AI' })).toBeInTheDocument()
  })

  it('explains when AI is not configured', async () => {
    fakeBackend([scan()], { ocrFails: 'SERVICE_UNAVAILABLE' })
    await renderApp('/files')
    const row = (await screen.findByText('scan.pdf')).closest('li')!
    await userEvent.click(within(row).getByRole('button', { name: 'Read text with AI' }))
    await userEvent.click(screen.getByRole('button', { name: 'Send and read' }))
    expect(await within(row).findByRole('alert')).toHaveTextContent('not ready')
  })

  it('accepts pictures in the upload picker', async () => {
    fakeBackend([])
    await renderApp('/files')
    await screen.findByText('No files yet.')
    expect(screen.getByTestId('file-input')).toHaveAttribute(
      'accept',
      expect.stringContaining('.webp'),
    )
  })
})
