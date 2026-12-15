import { Editor } from '@tiptap/react'
import { describe, expect, it } from 'vitest'
import { buildExtensions } from '@/components/editor/extensions'
import { exportFileName } from '@/features/documents/export/download'
import { toMarkdown } from '@/features/documents/export/toMarkdown'
import { toPlainText } from '@/features/documents/export/toPlainText'

const json = (html: string) =>
  new Editor({ extensions: buildExtensions(), content: html }).getJSON()

describe('toMarkdown', () => {
  it('converts headings, marks and links', () => {
    const md = toMarkdown(
      json(
        '<h1>Title</h1><p>Some <strong>bold</strong>, <em>italic</em> and <a href="https://a.org/x">a link</a>.</p>',
      ),
    )
    expect(md).toBe('# Title\n\nSome **bold**, *italic* and [a link](https://a.org/x).\n')
  })

  it('keeps spaces outside the markers and escapes special characters', () => {
    const md = toMarkdown(json('<p><strong>bold </strong>a*b_c</p><p># not a heading</p>'))
    expect(md).toBe('**bold** a\\*b\\_c\n\n\\# not a heading\n')
  })

  it('converts nested lists, numbered lists and checklists', () => {
    const md = toMarkdown(
      json(
        '<ul><li><p>one</p><ul><li><p>inner</p></li></ul></li><li><p>two</p></li></ul>' +
          '<ol><li><p>first</p></li><li><p>second</p></li></ol>' +
          '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>done</p></li><li data-type="taskItem" data-checked="false"><p>todo</p></li></ul>',
      ),
    )
    expect(md).toContain('- one\n  - inner\n- two')
    expect(md).toContain('1. first\n2. second')
    expect(md).toContain('- [x] done\n- [ ] todo')
  })

  it('converts quotes, code blocks, rules and tables', () => {
    const md = toMarkdown(
      json(
        '<blockquote><p>quoted</p></blockquote><pre><code>let a = 1</code></pre><hr>' +
          '<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>x|y</td></tr></table>',
      ),
    )
    expect(md).toContain('> quoted')
    expect(md).toContain('```\nlet a = 1\n```')
    expect(md).toContain('\n---\n')
    expect(md).toContain('| A | B |\n| --- | --- |\n| 1 | x\\|y |')
  })

  it('keeps Urdu text and returns an empty string for an empty document', () => {
    expect(toMarkdown(json('<p>یہ ایک جملہ ہے</p>'))).toBe('یہ ایک جملہ ہے\n')
    expect(toMarkdown(json('<p></p>'))).toBe('')
    expect(toMarkdown(null)).toBe('')
  })
})

describe('toPlainText', () => {
  it('writes readable text with list markers, links and tab-separated tables', () => {
    const text = toPlainText(
      json(
        '<h1>Title</h1><p>See <a href="https://a.org">site</a></p><ul><li><p>a</p></li><li><p>b</p></li></ul>' +
          '<table><tr><td>1</td><td>2</td></tr></table>',
      ),
    )
    expect(text).toBe('Title\n\nSee site (https://a.org)\n\n- a\n- b\n\n1\t2\n')
  })
})

describe('exportFileName', () => {
  it('keeps letters of any language and drops unsafe characters', () => {
    expect(exportFileName('My: report/2026?', 'md', 'Untitled')).toBe('My report 2026.md')
    expect(exportFileName('کور لیٹر', 'txt', 'Untitled')).toBe('کور لیٹر.txt')
    expect(exportFileName('  ///  ', 'txt', 'Untitled')).toBe('Untitled.txt')
  })
})
