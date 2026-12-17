import { Editor } from '@tiptap/react'
import { describe, expect, it } from 'vitest'
import { buildExtensions } from '@/components/editor/extensions'
import {
  addSource,
  endOfCurrentBlock,
  renumberCitations,
} from '@/features/documents/researchSources'

const makeEditor = (html: string) => new Editor({ extensions: buildExtensions(), content: html })

describe('renumberCitations', () => {
  it('maps numbers in one pass, so a mapping can never be applied twice', () => {
    const map = new Map([
      [1, 2],
      [2, 1],
    ])
    expect(renumberCitations('A [1] B [2][1].', map)).toBe('A [2] B [1][2].')
  })

  it('removes numbers that have no mapping and tidies the spaces', () => {
    expect(renumberCitations('A [9] B [1].', new Map([[1, 4]]))).toBe('A B [4].')
  })

  it('leaves other brackets alone', () => {
    expect(renumberCitations('See [note] and [1].', new Map([[1, 1]]))).toBe('See [note] and [1].')
  })
})

describe('addSource', () => {
  const page = { title: 'Page one', url: 'https://one.example/a' }

  it('creates the heading and list, then adds to the same list', () => {
    const editor = makeEditor('<p>Text</p>')

    expect(addSource(editor, 'Sources', page)).toEqual({ number: 1, added: true })
    expect(addSource(editor, 'Sources', { title: 'Two', url: 'https://two.example/' })).toEqual({
      number: 2,
      added: true,
    })

    const html = editor.getHTML()
    expect(html.match(/<h2/g)).toHaveLength(1)
    expect(html.match(/<li>/g)).toHaveLength(2)
    expect(html).toContain('href="https://one.example/a"')
  })

  it('does not add a page twice', () => {
    const editor = makeEditor('<p>Text</p>')
    addSource(editor, 'Sources', page)

    expect(addSource(editor, 'Sources', page)).toEqual({ number: 1, added: false })
    expect(editor.getHTML().match(/<li>/g)).toHaveLength(1)
  })

  it('starts a new list when the document does not end with the sources list', () => {
    const editor = makeEditor('<h2>Sources</h2><ol><li><p>Old</p></li></ol><p>More writing</p>')

    expect(addSource(editor, 'Sources', page).number).toBe(1)
  })

  it('keeps the cursor where it was', () => {
    const editor = makeEditor('<p>Text</p>')
    editor.commands.setTextSelection(3)

    addSource(editor, 'Sources', page)

    expect(editor.state.selection.from).toBe(3)
  })
})

describe('endOfCurrentBlock', () => {
  it('is the end of the block that holds the cursor', () => {
    const editor = makeEditor('<p>First</p><p>Second</p>')
    editor.commands.setTextSelection(3)

    expect(endOfCurrentBlock(editor)).toBe(editor.state.doc.child(0).nodeSize)
  })
})
