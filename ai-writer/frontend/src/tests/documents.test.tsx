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

interface FakeVersion {
  id: string
  document_id: string
  reason: 'auto' | 'manual' | 'ai_accepted' | 'before_restore'
  title: string
  char_count: number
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
    research?: { answer?: string; used?: number[]; failSearchWith?: string }
    versions?: FakeVersion[]
  } = {},
) {
  const docs = new Map(initial.map((doc) => [doc.id, doc]))
  const folders = new Map((options.folders ?? []).map((folder) => [folder.id, folder]))
  const folderOut = (f: { id: string; name: string }) => ({
    ...f,
    created_at: '2026-12-12T09:00:00Z',
    updated_at: '2026-12-12T09:00:00Z',
  })
  const versions = [...(options.versions ?? [])]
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
    if (path === '/research/search' && method === 'POST') {
      if (options.research?.failSearchWith) {
        return Promise.resolve(failure(502, options.research.failSearchWith))
      }
      return Promise.resolve(
        ok({
          query: String(body?.query ?? ''),
          results: [
            {
              title: 'Solar basics',
              url: 'https://one.example/solar',
              snippet: 'Panels turn light into power.',
              site: 'one.example',
            },
            {
              title: 'Wind basics',
              url: 'https://two.example/wind',
              snippet: 'Turbines turn wind into power.',
              site: 'two.example',
            },
          ],
        }),
      )
    }
    if (path === '/research/answer' && method === 'POST') {
      return Promise.resolve(
        ok({
          answer: options.research?.answer ?? 'Solar is good [1]. Wind too [2].',
          used: options.research?.used ?? [1, 2],
        }),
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
    const versionMatch = /^\/documents\/([^/]+)\/versions(?:\/([^/]+?)(\/restore)?)?$/.exec(path)
    if (versionMatch) {
      const owner = docs.get(versionMatch[1]!)
      if (!owner) return Promise.resolve(failure(404, 'NOT_FOUND'))
      const mine = versions.filter((v) => v.document_id === owner.id)
      const forList = (v: FakeVersion) => ({
        id: v.id,
        document_id: v.document_id,
        reason: v.reason,
        title: v.title,
        char_count: v.char_count,
        created_at: v.created_at,
      })
      const versionId = versionMatch[2]
      if (!versionId && method === 'GET') {
        return Promise.resolve(ok([...mine].reverse().map(forList)))
      }
      if (!versionId && method === 'POST') {
        const reason = (body?.reason as FakeVersion['reason'] | undefined) ?? 'manual'
        const last = mine[mine.length - 1]
        const sameAsLast = last && JSON.stringify(last.content) === JSON.stringify(owner.content)
        const empty = JSON.stringify(owner.content) === JSON.stringify(emptyContent)
        if (sameAsLast || (reason === 'auto' && empty)) {
          return Promise.resolve(
            jsonResponse(
              { data: { created: false, version: last ? forList(last) : null }, meta: {} },
              201,
            ),
          )
        }
        counter += 1
        const created: FakeVersion = {
          id: `ver-${counter}`,
          document_id: owner.id,
          reason,
          title: owner.title,
          char_count: JSON.stringify(owner.content).length,
          created_at: '2026-12-12T12:00:00Z',
          content: owner.content,
        }
        versions.push(created)
        return Promise.resolve(
          jsonResponse({ data: { created: true, version: forList(created) }, meta: {} }, 201),
        )
      }
      const target = mine.find((v) => v.id === versionId)
      if (!target) return Promise.resolve(failure(404, 'NOT_FOUND'))
      if (versionMatch[3]) {
        if (body?.base_revision !== owner.revision) {
          return Promise.resolve(failure(409, 'REVISION_CONFLICT'))
        }
        counter += 1
        versions.push({
          ...target,
          id: `ver-${counter}`,
          reason: 'before_restore',
          content: owner.content,
        })
        owner.content = target.content
        owner.revision += 1
        return Promise.resolve(ok(owner))
      }
      return Promise.resolve(ok(target))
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
  return { calls, docs, versions }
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

  it('finds and replaces text from the find bar and rejects a bad link', async () => {
    fakeBackend([makeDoc()])
    await renderApp('/documents/doc-1')

    const editor = await screen.findByRole('textbox', { name: 'Document editor' })
    await userEvent.click(editor)
    await userEvent.keyboard('red apple, red pear')

    await userEvent.click(screen.getByRole('button', { name: 'Find and replace' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Find' }), 'red')
    expect(await screen.findByText('1 of 2')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: 'Replace with' }), 'green')
    await userEvent.click(screen.getByRole('button', { name: 'Replace all' }))
    expect(await screen.findByText('Replaced 2 matches')).toBeInTheDocument()
    await waitFor(() => expect(editor).toHaveTextContent('green apple, green pear'))

    await userEvent.click(screen.getByRole('button', { name: 'Link' }))
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Link address' }),
      'javascript:alert(1)',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a web address')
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

describe('export', () => {
  it('downloads the document as Markdown and as text, with a safe file name', async () => {
    const saved: { name: string; blob: Blob }[] = []
    let lastBlob: Blob | null = null
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
    URL.createObjectURL = (blob: Blob) => {
      lastBlob = blob
      return 'blob:test'
    }
    URL.revokeObjectURL = () => undefined
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      if (lastBlob) saved.push({ name: this.download, blob: lastBlob })
    })
    fakeBackend([
      makeDoc({
        title: 'Cover: letter?',
        content: {
          type: 'doc',
          content: [
            { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Hello' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'سلام' }] },
          ],
        },
      }),
    ])
    await renderApp('/documents/doc-1')
    await screen.findByRole('textbox', { name: 'Document editor' })

    await userEvent.click(screen.getByRole('button', { name: 'Download as Markdown (.md)' }))
    await userEvent.click(screen.getByRole('button', { name: 'Download as text (.txt)' }))

    expect(saved.map((file) => file.name)).toEqual(['Cover letter.md', 'Cover letter.txt'])
    expect(await saved[0]!.blob.text()).toBe('# Hello\n\nسلام\n')
    expect((await saved[1]!.blob.text()).replace('\uFEFF', '')).toBe('Hello\n\nسلام\n')
    clicked.mockRestore()
    URL.createObjectURL = original.create
    URL.revokeObjectURL = original.revoke
  })
})

describe('version history', () => {
  const para = (text: string) => ({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  })
  const old = (overrides: Partial<FakeVersion> = {}): FakeVersion => ({
    id: 'ver-old',
    document_id: 'doc-1',
    reason: 'manual',
    title: 'First draft',
    char_count: 8,
    created_at: '2026-12-12T08:00:00Z',
    content: para('Old text'),
    ...overrides,
  })

  it('lists versions, previews one and restores it after confirmation', async () => {
    const { docs, versions } = fakeBackend([makeDoc({ content: para('New text'), revision: 3 })], {
      versions: [old()],
    })
    await renderApp('/documents/doc-1')

    await userEvent.click(await screen.findByRole('button', { name: 'Version history' }))
    const list = await screen.findByRole('list', { name: 'Versions' })
    await userEvent.click(within(list).getByRole('button', { name: /Saved by you/ }))
    expect(await screen.findByRole('region', { name: 'Version preview' })).toHaveTextContent(
      'Old text',
    )

    await userEvent.click(screen.getByRole('button', { name: 'Restore this version' }))
    expect(screen.getByText(/saved as a version first/)).toBeInTheDocument()
    expect(docs.get('doc-1')?.content).toEqual(para('New text')) // nothing changed yet

    await userEvent.click(screen.getByRole('button', { name: 'Yes, restore' }))
    await waitFor(() => expect(docs.get('doc-1')?.content).toEqual(para('Old text')))
    expect(versions.some((v) => v.reason === 'before_restore')).toBe(true)
    // The editor reloads with the restored text.
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Document editor' })).toHaveTextContent(
        'Old text',
      ),
    )
  })

  it('saves a version on request and says when nothing is new', async () => {
    fakeBackend([makeDoc({ content: para('Some words') })])
    await renderApp('/documents/doc-1')

    await userEvent.click(await screen.findByRole('button', { name: 'Version history' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Save a version now' }))
    expect(await screen.findByRole('list', { name: 'Versions' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Save a version now' }))
    expect(
      await screen.findByText('Nothing has changed since the last version.'),
    ).toBeInTheDocument()
  })

  it('asks for an automatic version when a document is opened, but not for the trash', async () => {
    const first = fakeBackend([makeDoc()])
    await renderApp('/documents/doc-1')
    await screen.findByRole('textbox', { name: 'Document editor' })
    await waitFor(() =>
      expect(
        first.calls.some(
          (c) =>
            c.method === 'POST' &&
            c.path === '/api/v1/documents/doc-1/versions' &&
            c.body?.reason === 'auto',
        ),
      ).toBe(true),
    )
  })

  it('does not ask for versions on a trashed document and disables restore', async () => {
    const { calls } = fakeBackend([makeDoc({ deleted_at: '2026-12-12T11:00:00Z' })], {
      versions: [old()],
    })
    await renderApp('/documents/doc-1')
    await userEvent.click(await screen.findByRole('button', { name: 'Version history' }))
    const list = await screen.findByRole('list', { name: 'Versions' })
    await userEvent.click(within(list).getByRole('button', { name: /Saved by you/ }))

    expect(await screen.findByRole('button', { name: 'Restore this version' })).toBeDisabled()
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/versions'))).toBe(false)
  })

  it('keeps a copy before an accepted AI change', async () => {
    const { versions, calls } = fakeBackend([makeDoc({ content: para('rough draft') })], {
      ai: { suggestion: 'Polished draft.' },
    })
    await renderApp('/documents/doc-1')
    await userEvent.click(await screen.findByRole('button', { name: 'Improve' }))
    await screen.findByTestId('ai-suggestion')
    await userEvent.click(screen.getByRole('button', { name: 'Replace text' }))

    await waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && c.body?.reason === 'ai_accepted')).toBe(true),
    )
    // The text from before the AI change is kept (the server skips duplicates of the latest copy).
    expect(versions.some((v) => JSON.stringify(v.content).includes('rough draft'))).toBe(true)
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Document editor' })).toHaveTextContent(
        'Polished draft.',
      ),
    )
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

describe('Research panel', () => {
  const withText = (text: string) =>
    makeDoc({
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
    })
  const editorBox = () => screen.findByRole('textbox', { name: 'Document editor' })

  async function openAndSearch() {
    await userEvent.click(await screen.findByRole('button', { name: 'Research' }))
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search the web' }), 'clean energy')
    await userEvent.click(screen.getByRole('button', { name: 'Search' }))
    await screen.findByText('Solar basics')
  }

  it('is closed at first and searches only when asked', async () => {
    const { calls } = fakeBackend([withText('Hello')])
    await renderApp('/documents/doc-1')
    await editorBox()

    expect(screen.queryByRole('searchbox', { name: 'Search the web' })).toBeNull()
    await openAndSearch()

    expect(calls.filter((c) => c.path.endsWith('/research/search'))).toHaveLength(1)
    expect(calls.find((c) => c.path.endsWith('/research/search'))?.body).toEqual({
      query: 'clean energy',
    })
    expect(screen.getByText('Panels turn light into power.')).toBeInTheDocument()
  })

  it('opens results safely in a new tab', async () => {
    fakeBackend([withText('Hello')])
    await renderApp('/documents/doc-1')
    await editorBox()
    await openAndSearch()

    const link = screen.getByRole('link', { name: 'Open: Solar basics' })
    expect(link).toHaveAttribute('href', 'https://one.example/solar')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
  })

  it('adds sources to one numbered list and does not add the same page twice', async () => {
    fakeBackend([withText('Hello')])
    await renderApp('/documents/doc-1')
    const editor = await editorBox()
    await openAndSearch()

    await userEvent.click(screen.getByRole('button', { name: 'Add to sources: Solar basics' }))
    expect(await screen.findByText('Added as source 1.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Add to sources: Wind basics' }))
    expect(await screen.findByText('Added as source 2.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Add to sources: Solar basics' }))
    expect(await screen.findByText('This page is already source 1.')).toBeInTheDocument()

    expect(within(editor).getAllByRole('listitem')).toHaveLength(2)
    expect(within(editor).getByRole('heading', { name: 'Sources' })).toBeInTheDocument()
    expect(within(editor).getByRole('link', { name: 'Solar basics' })).toHaveAttribute(
      'href',
      'https://one.example/solar',
    )
  })

  it('inserts a link at the cursor', async () => {
    fakeBackend([withText('Hello')])
    await renderApp('/documents/doc-1')
    const editor = await editorBox()
    await openAndSearch()

    await userEvent.click(screen.getByRole('button', { name: 'Insert link: Wind basics' }))

    await waitFor(() =>
      expect(within(editor).getByRole('link', { name: 'Wind basics' })).toHaveAttribute(
        'href',
        'https://two.example/wind',
      ),
    )
  })

  it('asks for consent before anything is sent to the AI, and sends only the selected results', async () => {
    const { calls } = fakeBackend([withText('Hello')])
    await renderApp('/documents/doc-1')
    await editorBox()
    await openAndSearch()

    expect(screen.getByRole('button', { name: 'Answer with sources' })).toBeDisabled()
    await userEvent.click(screen.getByRole('checkbox', { name: /Wind basics/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Answer with sources' }))

    expect(screen.getByText(/will be sent to Google Gemini/)).toBeInTheDocument()
    expect(calls.some((c) => c.path.endsWith('/research/answer'))).toBe(false)

    await userEvent.click(screen.getByRole('button', { name: 'Send and answer' }))
    expect(await screen.findByTestId('research-answer')).toBeInTheDocument()
    expect(calls.find((c) => c.path.endsWith('/research/answer'))?.body).toEqual({
      question: 'clean energy',
      sources: [
        {
          title: 'Wind basics',
          url: 'https://two.example/wind',
          snippet: 'Turbines turn wind into power.',
        },
      ],
    })
  })

  it('cancelling the consent step sends nothing', async () => {
    const { calls } = fakeBackend([withText('Hello')])
    await renderApp('/documents/doc-1')
    await editorBox()
    await openAndSearch()
    await userEvent.click(screen.getByRole('checkbox', { name: /Solar basics/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Answer with sources' }))

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByText(/will be sent to Google Gemini/)).toBeNull()
    expect(calls.some((c) => c.path.endsWith('/research/answer'))).toBe(false)
  })

  it('inserts the answer with citations renumbered to the sources list', async () => {
    fakeBackend([withText('My notes')], {
      research: { answer: 'Wind is clean [2].', used: [2] },
    })
    await renderApp('/documents/doc-1')
    const editor = await editorBox()
    await openAndSearch()
    // an earlier source already takes number 1
    await userEvent.click(screen.getByRole('button', { name: 'Add to sources: Solar basics' }))
    await userEvent.click(screen.getByRole('checkbox', { name: /Solar basics/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: /Wind basics/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Answer with sources' }))
    await userEvent.click(screen.getByRole('button', { name: 'Send and answer' }))
    await screen.findByTestId('research-answer')

    await userEvent.click(screen.getByRole('button', { name: 'Insert answer and sources' }))

    await waitFor(() => expect(editor).toHaveTextContent('Wind is clean [2].'))
    expect(within(editor).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByTestId('research-answer')).toBeNull()
    // the answer comes before the sources heading
    const text = editor.textContent ?? ''
    expect(text.indexOf('Wind is clean')).toBeLessThan(text.indexOf('Sources'))
  })

  it('discarding a draft answer leaves the document alone', async () => {
    fakeBackend([withText('Keep me')])
    await renderApp('/documents/doc-1')
    const editor = await editorBox()
    await openAndSearch()
    await userEvent.click(screen.getByRole('checkbox', { name: /Solar basics/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Answer with sources' }))
    await userEvent.click(screen.getByRole('button', { name: 'Send and answer' }))
    await screen.findByTestId('research-answer')

    await userEvent.click(screen.getByRole('button', { name: 'Discard' }))

    expect(screen.queryByTestId('research-answer')).toBeNull()
    expect(editor).toHaveTextContent('Keep me')
    expect(editor).not.toHaveTextContent('Sources')
  })

  it('shows a clear message when the search key is rejected', async () => {
    fakeBackend([withText('Hello')], { research: { failSearchWith: 'SEARCH_KEY_REJECTED' } })
    await renderApp('/documents/doc-1')
    await editorBox()
    await userEvent.click(await screen.findByRole('button', { name: 'Research' }))
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search the web' }), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'Search' }))

    expect(await screen.findByText(/Check BRAVE_API_KEY/)).toBeInTheDocument()
  })
})
