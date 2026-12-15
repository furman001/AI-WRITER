import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, mePayload, renderApp } from './helpers'

interface FakeDoc {
  id: string
  title: string
  folder_id: string | null
  revision: number
  updated_at: string
  deleted_at: string | null
  created_at: string
  content: Record<string, unknown>
}

const emptyContent = { type: 'doc', content: [{ type: 'paragraph' }] }

function makeDoc(overrides: Partial<FakeDoc> = {}): FakeDoc {
  return {
    id: 'doc-1',
    title: 'First draft',
    folder_id: null,
    revision: 1,
    updated_at: '2026-12-12T10:00:00Z',
    deleted_at: null,
    created_at: '2026-12-12T09:00:00Z',
    content: emptyContent,
    ...overrides,
  }
}

const summary = (doc: FakeDoc) => ({
  id: doc.id,
  title: doc.title,
  folder_id: doc.folder_id,
  revision: doc.revision,
  updated_at: doc.updated_at,
  deleted_at: doc.deleted_at,
})
const ok = (data: unknown) => jsonResponse({ data, meta: { request_id: 'req-test' } })
const failure = (status: number, code: string) =>
  jsonResponse({ error: { code, message: code, request_id: 'req-err' } }, status)

interface Call {
  method: string
  path: string
  body: Record<string, unknown> | null
}

/** A tiny in-memory backend for /documents, so the UI is tested against realistic answers. */
function fakeBackend(
  initial: FakeDoc[],
  options: {
    rejectSaves?: string
    folders?: { id: string; name: string }[]
    ai?: { suggestion?: string; failWith?: string }
  } = {},
) {
  const docs = new Map(initial.map((doc) => [doc.id, doc]))
  const folders = new Map((options.folders ?? []).map((folder) => [folder.id, folder]))
  const folderOut = (f: { id: string; name: string }) => ({
    ...f,
    created_at: '2026-12-12T09:00:00Z',
    updated_at: '2026-12-12T09:00:00Z',
  })
  const calls: Call[] = []
  let counter = 0

  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const method = init?.method ?? 'GET'
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
    calls.push({ method, path: url.pathname + url.search, body })
    const path = url.pathname.replace('/api/v1', '')

    if (path === '/me') return Promise.resolve(jsonResponse(mePayload))
    if (path === '/documents' && method === 'GET') {
      const trashed = url.searchParams.get('trashed') === 'true'
      const folder = url.searchParams.get('folder_id')
      const unfiled = url.searchParams.get('unfiled') === 'true'
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      const found = [...docs.values()]
        .filter((d) => (d.deleted_at !== null) === trashed)
        .filter((d) => d.title.toLowerCase().includes(q))
        .filter((d) => (folder ? d.folder_id === folder : true))
        .filter((d) => (unfiled ? d.folder_id === null : true))
      if (url.searchParams.get('sort') === 'title') {
        found.sort((a, b) => a.title.localeCompare(b.title))
      }
      return Promise.resolve(ok(found.map(summary)))
    }
    if (path === '/ai/transform' && method === 'POST') {
      if (options.ai?.failWith) return Promise.resolve(failure(429, options.ai.failWith))
      return Promise.resolve(
        ok({ action: body?.action, suggestion: options.ai?.suggestion ?? 'Better text.' }),
      )
    }
    if (path === '/folders' && method === 'GET') {
      return Promise.resolve(ok([...folders.values()].map(folderOut)))
    }
    if (path === '/folders' && method === 'POST') {
      counter += 1
      const created = { id: `folder-${counter}`, name: String(body?.name ?? '') }
      if ([...folders.values()].some((f) => f.name.toLowerCase() === created.name.toLowerCase())) {
        return Promise.resolve(failure(409, 'CONFLICT'))
      }
      folders.set(created.id, created)
      return Promise.resolve(jsonResponse({ data: folderOut(created), meta: {} }, 201))
    }
    const folderMatch = /^\/folders\/([^/]+)$/.exec(path)
    if (folderMatch) {
      const target = folders.get(folderMatch[1]!)
      if (!target) return Promise.resolve(failure(404, 'NOT_FOUND'))
      if (method === 'PATCH') target.name = String(body?.name ?? '')
      else {
        folders.delete(target.id)
        for (const d of docs.values()) if (d.folder_id === target.id) d.folder_id = null
        return Promise.resolve(ok({ id: target.id }))
      }
      return Promise.resolve(ok(folderOut(target)))
    }
    if (path === '/documents' && method === 'POST') {
      counter += 1
      const created = makeDoc({
        id: `new-${counter}`,
        title: '',
        folder_id: (body?.folder_id as string | undefined) ?? null,
      })
      docs.set(created.id, created)
      return Promise.resolve(jsonResponse({ data: created, meta: {} }, 201))
    }
    const match = /^\/documents\/([^/]+)(\/restore|\/permanent|\/duplicate|\/folder)?$/.exec(path)
    const doc = match ? docs.get(match[1]!) : undefined
    if (!match || !doc) return Promise.resolve(failure(404, 'NOT_FOUND'))
    const suffix = match[2]
    if (suffix === '/folder') {
      doc.folder_id = (body?.folder_id as string | null) ?? null
      return Promise.resolve(ok(summary(doc)))
    }
    if (suffix === '/duplicate') {
      counter += 1
      const copy = makeDoc({
        ...doc,
        id: `copy-${counter}`,
        title: String(body?.title ?? ''),
        revision: 1,
      })
      docs.set(copy.id, copy)
      return Promise.resolve(jsonResponse({ data: copy, meta: {} }, 201))
    }
    if (!suffix && method === 'GET') return Promise.resolve(ok(doc))
    if (!suffix && method === 'PATCH') {
      if (options.rejectSaves) return Promise.resolve(failure(409, options.rejectSaves))
      doc.revision += 1
      if (typeof body?.title === 'string') doc.title = body.title
      if (body?.content) doc.content = body.content as Record<string, unknown>
      return Promise.resolve(ok(doc))
    }
    if (!suffix && method === 'DELETE') {
      doc.deleted_at = '2026-12-12T11:00:00Z'
      return Promise.resolve(ok(summary(doc)))
    }
    if (suffix === '/restore') {
      doc.deleted_at = null
      return Promise.resolve(ok(summary(doc)))
    }
    docs.delete(doc.id)
    return Promise.resolve(ok({ id: doc.id }))
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, docs }
}

afterEach(() => vi.unstubAllGlobals())

describe('documents list', () => {
  it('shows an empty state, then a created document opens in the editor', async () => {
    fakeBackend([])
    await renderApp('/documents')

    expect(await screen.findByText('No documents yet')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'New document' }))

    expect(await screen.findByRole('textbox', { name: 'Document title' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Document editor' })).toBeInTheDocument()
  })

  it('lists documents and moves one to the trash and back', async () => {
    fakeBackend([makeDoc()])
    await renderApp('/documents')

    expect(await screen.findByRole('link', { name: 'First draft' })).toHaveAttribute(
      'href',
      '/documents/doc-1',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Move to trash: First draft' }))
    expect(await screen.findByText('No documents yet')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Trash' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Restore: First draft' }))
    expect(await screen.findByText('The trash is empty')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Documents' }))
    expect(await screen.findByRole('link', { name: 'First draft' })).toBeInTheDocument()
  })

  it('deletes forever only after confirmation', async () => {
    const { docs } = fakeBackend([makeDoc({ deleted_at: '2026-12-12T11:00:00Z' })])
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    await renderApp('/documents?view=trash')

    const button = await screen.findByRole('button', { name: 'Delete forever: First draft' })
    await userEvent.click(button)
    expect(docs.size).toBe(1)

    await userEvent.click(button)
    expect(await screen.findByText('The trash is empty')).toBeInTheDocument()
    expect(docs.size).toBe(0)
    confirm.mockRestore()
  })

  it('searches with a short delay, keeps the text in the address, and says when nothing matches', async () => {
    const { calls } = fakeBackend([
      makeDoc({ id: 'a', title: 'Budget notes' }),
      makeDoc({ id: 'b', title: 'Trip plan' }),
    ])
    await renderApp('/documents')
    await screen.findByRole('link', { name: 'Budget notes' })

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search documents' }), 'trip')

    await waitFor(() => expect(screen.queryByRole('link', { name: 'Budget notes' })).toBeNull())
    expect(screen.getByRole('link', { name: 'Trip plan' })).toBeInTheDocument()
    // One request for the whole word, not one per letter.
    expect(calls.filter((c) => c.path.includes('q=')).map((c) => c.path)).toEqual([
      '/api/v1/documents?q=trip',
    ])

    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search documents' }))
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search documents' }), 'zzz')
    expect(await screen.findByText('No matching documents')).toBeInTheDocument()
  })

  it('sorts by title', async () => {
    const { calls } = fakeBackend([
      makeDoc({ id: 'a', title: 'Zebra' }),
      makeDoc({ id: 'b', title: 'Apple' }),
    ])
    await renderApp('/documents')
    await screen.findByRole('link', { name: 'Zebra' })

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort by' }), 'title')

    await waitFor(() => expect(calls.some((c) => c.path.includes('sort=title'))).toBe(true))
    const links = await screen.findAllByRole('link', { name: /Zebra|Apple/ })
    expect(links.map((link) => link.textContent)).toEqual(['Apple', 'Zebra'])
  })

  it('duplicates a document with a translated title', async () => {
    fakeBackend([makeDoc()])
    await renderApp('/documents')

    await userEvent.click(await screen.findByRole('button', { name: 'Duplicate: First draft' }))

    expect(await screen.findByRole('link', { name: 'First draft (copy)' })).toBeInTheDocument()
  })

  it('shows recent documents on the dashboard', async () => {
    fakeBackend([makeDoc()])
    await renderApp('/')

    const card = (await screen.findByText('Recent documents')).closest('div')!.parentElement!
    expect(await within(card).findByRole('link', { name: 'First draft' })).toBeInTheDocument()
  })
})

describe('folders', () => {
  const folders = [{ id: 'f1', name: 'Work' }]

  it('filters by folder and by "No folder"', async () => {
    fakeBackend(
      [
        makeDoc({ id: 'a', title: 'In work', folder_id: 'f1' }),
        makeDoc({ id: 'b', title: 'Loose' }),
      ],
      { folders },
    )
    await renderApp('/documents')
    await screen.findByRole('link', { name: 'In work' })
    const bar = screen.getByRole('group', { name: 'Folders' })

    await userEvent.click(within(bar).getByRole('button', { name: 'Work' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Loose' })).toBeNull())
    expect(screen.getByRole('link', { name: 'In work' })).toBeInTheDocument()

    await userEvent.click(within(bar).getByRole('button', { name: 'No folder' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'In work' })).toBeNull())
    expect(screen.getByRole('link', { name: 'Loose' })).toBeInTheDocument()
  })

  it('creates a folder and selects it', async () => {
    fakeBackend([makeDoc()])
    await renderApp('/documents')

    await userEvent.click(await screen.findByRole('button', { name: 'New folder' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Folder name' }), 'Ideas')
    await userEvent.click(screen.getByRole('button', { name: 'Create' }))

    const bar = screen.getByRole('group', { name: 'Folders' })
    expect(await within(bar).findByRole('button', { name: 'Ideas' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('explains a duplicate folder name', async () => {
    fakeBackend([], { folders })
    await renderApp('/documents')

    await userEvent.click(await screen.findByRole('button', { name: 'New folder' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Folder name' }), 'work')
    await userEvent.click(screen.getByRole('button', { name: 'Create' }))

    expect(await screen.findByText('You already have a folder with that name.')).toBeInTheDocument()
  })

  it('moves a document into a folder', async () => {
    const { docs } = fakeBackend([makeDoc()], { folders })
    await renderApp('/documents')

    const select = await screen.findByRole('combobox', { name: 'Move to folder: First draft' })
    await within(select).findByRole('option', { name: 'Work' })
    await userEvent.selectOptions(select, 'Work')

    await waitFor(() => expect(docs.get('doc-1')?.folder_id).toBe('f1'))
  })

  it('renames and deletes the selected folder after confirmation', async () => {
    fakeBackend([makeDoc({ folder_id: 'f1' })], { folders })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await renderApp('/documents?folder=f1')

    await userEvent.click(await screen.findByRole('button', { name: 'Rename folder' }))
    const input = screen.getByRole('textbox', { name: 'Folder name' })
    await userEvent.clear(input)
    await userEvent.type(input, 'Office')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    const bar = screen.getByRole('group', { name: 'Folders' })
    expect(await within(bar).findByRole('button', { name: 'Office' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Delete folder' }))

    await waitFor(() => expect(within(bar).queryByRole('button', { name: 'Office' })).toBeNull())
    expect(await screen.findByRole('link', { name: 'First draft' })).toBeInTheDocument()
    confirm.mockRestore()
  })
})

describe('document editor', () => {
  it('autosaves title changes with the revision it was opened at', async () => {
    const { calls } = fakeBackend([makeDoc()])
    await renderApp('/documents/doc-1')

    const title = await screen.findByRole('textbox', { name: 'Document title' })
    expect(title).toHaveValue('First draft')
    await userEvent.type(title, ' v2')

    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('All changes saved'), {
      timeout: 4000,
    })
    const saves = calls.filter((call) => call.method === 'PATCH')
    expect(saves).toHaveLength(1)
    expect(saves[0]?.body).toEqual({ base_revision: 1, title: 'First draft v2' })
  })

  it('sends editor text as ProseMirror JSON', async () => {
    const { calls } = fakeBackend([makeDoc()])
    await renderApp('/documents/doc-1')

    const editor = await screen.findByRole('textbox', { name: 'Document editor' })
    await userEvent.click(editor)
    await userEvent.keyboard('Hello')

    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true), {
      timeout: 4000,
    })
    const content = calls.find((call) => call.method === 'PATCH')?.body?.content as {
      type: string
    }
    expect(content.type).toBe('doc')
    expect(JSON.stringify(content)).toContain('Hello')
  })

  it('formats text with the toolbar and counts words', async () => {
    const { calls } = fakeBackend([makeDoc()])
    await renderApp('/documents/doc-1')

    const editor = await screen.findByRole('textbox', { name: 'Document editor' })
    await userEvent.click(editor)
    await userEvent.keyboard('Hello brave world')
    expect(await screen.findByText('3 words · 17 characters')).toBeInTheDocument()

    const bold = screen.getByRole('button', { name: 'Bold' })
    expect(bold).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(screen.getByRole('button', { name: 'Heading 1' }))
    await waitFor(() => expect(editor.querySelector('h1')).not.toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'Heading 1' }))
    await waitFor(() => expect(editor.querySelector('h1')).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'Bulleted list' }))
    await waitFor(() => expect(editor.querySelector('ul li')).not.toBeNull())

    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true), {
      timeout: 4000,
    })
  })

  it('lets each paragraph pick its own direction', async () => {
    fakeBackend([makeDoc()])
    await renderApp('/documents/doc-1')

    const editor = await screen.findByRole('textbox', { name: 'Document editor' })
    await userEvent.click(editor)
    await userEvent.keyboard('Hello')
    await waitFor(() => expect(editor.querySelector('p')).toHaveAttribute('dir', 'auto'))
  })

  it('stops saving and offers a reload when the document changed elsewhere', async () => {
    const { calls } = fakeBackend([makeDoc()], { rejectSaves: 'REVISION_CONFLICT' })
    await renderApp('/documents/doc-1')

    await userEvent.type(await screen.findByRole('textbox', { name: 'Document title' }), 'x')

    expect(
      await screen.findByText('This document changed somewhere else', {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Not saved')
    expect(screen.getByRole('textbox', { name: 'Document editor' })).toHaveAttribute(
      'contenteditable',
      'false',
    )
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Reload the document' })).toBeInTheDocument()
  })

  it('shows a retry button when saving fails for another reason', async () => {
    fakeBackend([makeDoc()], { rejectSaves: 'INTERNAL_ERROR' })
    await renderApp('/documents/doc-1')

    await userEvent.type(await screen.findByRole('textbox', { name: 'Document title' }), 'x')

    expect(
      await screen.findByRole('button', { name: 'Try saving again' }, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Could not save')
  })

  it('opens a trashed document read-only with a restore button', async () => {
    fakeBackend([makeDoc({ deleted_at: '2026-12-12T11:00:00Z' })])
    await renderApp('/documents/doc-1')

    expect(await screen.findByText('This document is in the trash')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Bold' })).toBeDisabled()
    expect(screen.getByRole('textbox', { name: 'Document title' })).toHaveAttribute('readonly')
    expect(screen.getByRole('textbox', { name: 'Document editor' })).toHaveAttribute(
      'contenteditable',
      'false',
    )

    await userEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await waitFor(() =>
      expect(screen.queryByText('This document is in the trash')).not.toBeInTheDocument(),
    )
  })

  it('says so when the document does not exist (or belongs to someone else)', async () => {
    fakeBackend([])
    await renderApp('/documents/missing')

    expect(await screen.findByText('Document not found')).toBeInTheDocument()
  })
})

describe('AI assistant', () => {
  const withText = (text: string) =>
    makeDoc({
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
    })
  const editorBox = () => screen.findByRole('textbox', { name: 'Document editor' })

  it('shows a suggestion without changing anything, then replaces the text on accept', async () => {
    const { calls } = fakeBackend([withText('Original text')], {
      ai: { suggestion: 'Polished text' },
    })
    await renderApp('/documents/doc-1')
    const editor = await editorBox()

    await userEvent.click(screen.getByRole('button', { name: 'Improve' }))

    expect(await screen.findByTestId('ai-suggestion')).toHaveTextContent('Polished text')
    expect(editor).toHaveTextContent('Original text')
    expect(calls.find((c) => c.path.endsWith('/ai/transform'))?.body).toEqual({
      action: 'improve',
      text: 'Original text',
    })

    await userEvent.click(screen.getByRole('button', { name: 'Replace text' }))
    await waitFor(() => expect(editor).toHaveTextContent('Polished text'))
    expect(editor).not.toHaveTextContent('Original text')
    expect(screen.queryByTestId('ai-suggestion')).toBeNull()
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true), {
      timeout: 4000,
    })
  })

  it('inserts a summary below the text and keeps the original', async () => {
    fakeBackend([withText('A long original text')], { ai: { suggestion: 'Short.' } })
    await renderApp('/documents/doc-1')
    const editor = await editorBox()

    await userEvent.click(screen.getByRole('button', { name: 'Summarize' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Insert below' }))

    await waitFor(() => expect(editor).toHaveTextContent('Short.'))
    expect(editor).toHaveTextContent('A long original text')
  })

  it('discards a suggestion and leaves the document alone', async () => {
    fakeBackend([withText('Keep me')])
    await renderApp('/documents/doc-1')
    const editor = await editorBox()

    await userEvent.click(screen.getByRole('button', { name: 'Translate to Urdu' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }))

    expect(screen.queryByTestId('ai-suggestion')).toBeNull()
    expect(editor).toHaveTextContent('Keep me')
  })

  it('does not call the AI when there is no text', async () => {
    const { calls } = fakeBackend([makeDoc()])
    await renderApp('/documents/doc-1')
    await editorBox()

    await userEvent.click(screen.getByRole('button', { name: 'Improve' }))

    expect(await screen.findByText('Write or select some text first.')).toBeInTheDocument()
    expect(calls.some((c) => c.path.endsWith('/ai/transform'))).toBe(false)
  })

  it('refuses to apply a suggestion when the text changed in the meantime', async () => {
    fakeBackend([withText('Original text')])
    await renderApp('/documents/doc-1')
    const editor = await editorBox()
    await userEvent.click(screen.getByRole('button', { name: 'Improve' }))
    await screen.findByTestId('ai-suggestion')

    await userEvent.click(editor)
    await userEvent.keyboard('X')
    await userEvent.click(screen.getByRole('button', { name: 'Replace text' }))

    expect(await screen.findByText(/text changed after this suggestion/)).toBeInTheDocument()
    expect(editor).not.toHaveTextContent('Better text.')
  })

  it('explains a rate limit', async () => {
    fakeBackend([withText('Some text')], { ai: { failWith: 'RATE_LIMITED' } })
    await renderApp('/documents/doc-1')
    await editorBox()

    await userEvent.click(screen.getByRole('button', { name: 'Improve' }))

    expect(await screen.findByText(/Too many AI requests/)).toBeInTheDocument()
  })

  it('is disabled for a document in the trash', async () => {
    fakeBackend([makeDoc({ deleted_at: '2026-12-12T11:00:00Z' })])
    await renderApp('/documents/doc-1')
    await editorBox()

    expect(screen.getByRole('button', { name: 'Improve' })).toBeDisabled()
  })
})
