import { Editor } from '@tiptap/react'
import { describe, expect, it } from 'vitest'
import { buildExtensions } from '@/components/editor/extensions'
import {
  clearFind,
  findMatches,
  getFindState,
  replaceAll,
  replaceCurrent,
  setFind,
  stepFind,
} from '@/components/editor/findReplace'
import { normalizeLink } from '@/components/editor/normalizeLink'

function makeEditor(html: string) {
  return new Editor({ extensions: buildExtensions(), content: html })
}

describe('normalizeLink', () => {
  it('adds https and accepts web and mail links', () => {
    expect(normalizeLink('example.com')).toBe('https://example.com/')
    expect(normalizeLink(' http://a.org/x ')).toBe('http://a.org/x')
    expect(normalizeLink('mailto:a@b.co')).toBe('mailto:a@b.co')
  })

  it('refuses scripts, other protocols and empty input', () => {
    expect(normalizeLink('javascript:alert(1)')).toBeNull()
    expect(normalizeLink('data:text/html,hi')).toBeNull()
    expect(normalizeLink('   ')).toBeNull()
  })
})

describe('find and replace', () => {
  it('finds matches ignoring case by default, across formatting, in Urdu too', () => {
    const editor = makeEditor('<p>Cat and <strong>cat</strong></p><p>بلی اور بلی</p>')
    expect(findMatches(editor.state.doc, 'cat', false)).toHaveLength(2)
    expect(findMatches(editor.state.doc, 'cat', true)).toHaveLength(1)
    expect(findMatches(editor.state.doc, 'بلی', false)).toHaveLength(2)
    expect(findMatches(editor.state.doc, '', false)).toHaveLength(0)
  })

  it('steps through matches and wraps around', () => {
    const editor = makeEditor('<p>a b a b a</p>')
    setFind(editor, 'a', false)
    expect(getFindState(editor).matches).toHaveLength(3)
    stepFind(editor, 1)
    expect(getFindState(editor).current).toBe(1)
    stepFind(editor, -1)
    stepFind(editor, -1)
    expect(getFindState(editor).current).toBe(2)
  })

  it('replaces one match, then all, and keeps the rest of the text', () => {
    const editor = makeEditor('<p>one two one two one</p>')
    setFind(editor, 'one', false)
    replaceCurrent(editor, '1')
    expect(editor.getText()).toBe('1 two one two one')
    expect(replaceAll(editor, 'X')).toBe(2)
    expect(editor.getText()).toBe('1 two X two X')
    clearFind(editor)
    expect(getFindState(editor).matches).toHaveLength(0)
  })

  it('does not replace in a read-only editor', () => {
    const editor = makeEditor('<p>one one</p>')
    setFind(editor, 'one', false)
    editor.setEditable(false)
    expect(replaceAll(editor, 'X')).toBe(0)
    expect(editor.getText()).toBe('one one')
  })
})

describe('Word-style formatting', () => {
  it('stores alignment, line spacing, size, colour and tables in the document JSON', () => {
    const editor = makeEditor('<p>Hello</p>')
    editor.chain().selectAll().setTextAlign('end').run()
    editor.chain().selectAll().updateAttributes('paragraph', { lineHeight: '1.5' }).run()
    editor.chain().selectAll().setFontSize('24px').setColor('#ff0000').toggleUnderline().run()
    editor.chain().focus('end').insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run()
    const json = JSON.stringify(editor.getJSON())
    expect(json).toContain('"textAlign":"end"')
    expect(json).toContain('"lineHeight":"1.5"')
    expect(json).toContain('24px')
    expect(json).toContain('#ff0000')
    expect(json).toContain('"type":"underline"')
    expect(json).toContain('"type":"table"')
  })

  it('does not render an unknown line height', () => {
    const editor = makeEditor('<p>Hello</p>')
    editor.chain().selectAll().updateAttributes('paragraph', { lineHeight: 'url(x)' }).run()
    expect(editor.getHTML()).not.toContain('url(x)')
  })

  it('refuses a javascript: link', () => {
    const editor = makeEditor('<p>Hello</p>')
    editor.chain().selectAll().setLink({ href: 'javascript:alert(1)' }).run()
    expect(editor.getHTML()).not.toContain('javascript:')
  })
})
