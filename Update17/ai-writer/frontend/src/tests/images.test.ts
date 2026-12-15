import { Editor } from '@tiptap/react'
import { describe, expect, it, vi } from 'vitest'
import { buildExtensions } from '@/components/editor/extensions'
import { insertImages } from '@/components/editor/imageExtensions'
import { checkImageFile, MAX_IMAGE_BYTES } from '@/components/editor/imageRules'
import { toMarkdown } from '@/features/documents/export/toMarkdown'
import { toPlainText } from '@/features/documents/export/toPlainText'

const ID = '0b9c6c52-3f43-4a0e-9d6a-1c1f2a3b4c5d'

function makeEditor(
  html: string,
  upload = vi.fn(() => Promise.resolve({ id: ID })),
  onProblem = vi.fn(),
) {
  const loadImage = vi.fn(() => Promise.resolve('blob:fake'))
  const editor = new Editor({
    extensions: buildExtensions({ loadImage, upload, onProblem }),
    content: html,
  })
  return { editor, upload, onProblem, loadImage }
}

const file = (name: string, type: string, size = 10) =>
  new File([new Uint8Array(size)], name, { type })

describe('checkImageFile', () => {
  it('accepts the four types and refuses SVG, other types and big files', () => {
    expect(checkImageFile(file('a.png', 'image/png'))).toBeNull()
    expect(checkImageFile(file('a.jpg', 'image/jpeg'))).toBeNull()
    expect(checkImageFile(file('a.webp', 'image/webp'))).toBeNull()
    expect(checkImageFile(file('a.gif', 'image/gif'))).toBeNull()
    expect(checkImageFile(file('a.svg', 'image/svg+xml'))).toBe('unsupported')
    expect(checkImageFile(file('a.pdf', 'application/pdf'))).toBe('unsupported')
    expect(checkImageFile(file('big.png', 'image/png', MAX_IMAGE_BYTES + 1))).toBe('tooLarge')
  })
})

describe('image node', () => {
  it('keeps only the id and description, and never a web address', () => {
    const { editor } = makeEditor(`<img data-image-id="${ID}" alt="A cat">`)
    expect(editor.getJSON().content).toEqual([
      { type: 'image', attrs: { imageId: ID, alt: 'A cat' } },
    ])
    expect(editor.getHTML()).toContain(`data-image-id="${ID}"`)
    expect(editor.getHTML()).not.toContain('src=')
  })

  it('ignores pictures from outside (web address or inline data) and bad ids', () => {
    const { editor } = makeEditor(
      '<img src="https://evil.example/x.png"><img src="data:image/png;base64,AAAA">' +
        '<img data-image-id="../../etc/passwd">',
    )
    expect(JSON.stringify(editor.getJSON())).not.toContain('image')
  })

  it('shows the picture through the loader', async () => {
    const { editor, loadImage } = makeEditor(`<img data-image-id="${ID}" alt="A cat">`)
    const element = editor.view.dom.querySelector('img')
    expect(element?.getAttribute('alt')).toBe('A cat')
    expect(loadImage).toHaveBeenCalledWith(ID)
    await vi.waitFor(() => expect(element?.getAttribute('src')).toBe('blob:fake'))
  })
})

describe('inserting pictures', () => {
  it('uploads and inserts a picture', async () => {
    const { editor, upload } = makeEditor('<p>Hello</p>')
    expect(insertImages(editor, [file('a.png', 'image/png')])).toBe(true)
    await vi.waitFor(() => expect(JSON.stringify(editor.getJSON())).toContain(ID))
    expect(upload).toHaveBeenCalledTimes(1)
  })

  it('reports a wrong type and a big file without uploading', async () => {
    const { editor, upload, onProblem } = makeEditor('<p>Hello</p>')
    insertImages(editor, [
      file('a.svg', 'image/svg+xml'),
      file('b.png', 'image/png', MAX_IMAGE_BYTES + 1),
    ])
    await vi.waitFor(() => expect(onProblem).toHaveBeenCalledTimes(2))
    expect(onProblem).toHaveBeenNthCalledWith(1, 'unsupported')
    expect(onProblem).toHaveBeenNthCalledWith(2, 'tooLarge')
    expect(upload).not.toHaveBeenCalled()
  })

  it('reports an upload failure and leaves the document unchanged', async () => {
    const upload = vi.fn(() => Promise.reject(new Error('boom')))
    const { editor, onProblem } = makeEditor('<p>Hello</p>', upload)
    insertImages(editor, [file('a.png', 'image/png')])
    await vi.waitFor(() => expect(onProblem).toHaveBeenCalledWith('failed'))
    expect(JSON.stringify(editor.getJSON())).not.toContain('image')
  })
})

describe('export', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
      { type: 'image', attrs: { imageId: ID, alt: 'A cat' } },
      { type: 'image', attrs: { imageId: ID, alt: null } },
    ],
  }
  it('writes a placeholder in Markdown and plain text', () => {
    expect(toMarkdown(doc)).toBe('Before\n\n[image: A cat]\n\n[image]\n')
    expect(toPlainText(doc)).toBe('Before\n\n[image: A cat]\n\n[image]\n')
  })
})
