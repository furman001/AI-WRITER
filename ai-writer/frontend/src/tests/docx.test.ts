import { inflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { Packer } from 'docx'
import { buildDocx, isRightToLeft } from '@/features/documents/export/toDocx'
import type { DocxImage } from '@/features/documents/export/toDocx'

/** Reads the files of a .docx (a zip archive) without a library. */
function unzip(buffer: Uint8Array): Map<string, string> {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  let end = buffer.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1
  const entries = view.getUint16(end + 10, true)
  let pointer = view.getUint32(end + 16, true)
  const files = new Map<string, string>()
  for (let index = 0; index < entries; index += 1) {
    const method = view.getUint16(pointer + 10, true)
    const size = view.getUint32(pointer + 20, true)
    const nameLength = view.getUint16(pointer + 28, true)
    const extraLength = view.getUint16(pointer + 30, true)
    const commentLength = view.getUint16(pointer + 32, true)
    const offset = view.getUint32(pointer + 42, true)
    const name = new TextDecoder().decode(buffer.subarray(pointer + 46, pointer + 46 + nameLength))
    const localName = view.getUint16(offset + 26, true)
    const localExtra = view.getUint16(offset + 28, true)
    const start = offset + 30 + localName + localExtra
    const raw = buffer.subarray(start, start + size)
    files.set(name, new TextDecoder().decode(method === 8 ? inflateRawSync(raw) : raw))
    pointer += 46 + nameLength + extraLength + commentLength
  }
  return files
}

const PNG_1X1 = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)
const ID = '0b9c6c52-3f43-4a0e-9d6a-1c1f2a3b4c5d'
const image: DocxImage = { data: PNG_1X1, type: 'png', width: 1200, height: 600 }

const text = (value: string, marks?: object[]) => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
})
const paragraph = (...content: object[]) => ({ type: 'paragraph', content })

async function render(
  content: unknown,
  loadImage = () => Promise.resolve<DocxImage | null>(image),
) {
  const document = await buildDocx(content, { title: 'My title', loadImage })
  const files = unzip(await Packer.toBuffer(document))
  return {
    files,
    xml: files.get('word/document.xml') ?? '',
    numbering: files.get('word/numbering.xml') ?? '',
  }
}

describe('isRightToLeft', () => {
  it('goes by the first letter', () => {
    expect(isRightToLeft('مرحبا world')).toBe(true)
    expect(isRightToLeft('Hello مرحبا')).toBe(false)
    expect(isRightToLeft('123 — اردو')).toBe(true)
    expect(isRightToLeft('')).toBe(false)
  })
})

describe('toDocx', () => {
  it('writes a valid package with title, headings and formatted text', async () => {
    const { files, xml } = await render({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [text('Chapter')] },
        paragraph(
          text('bold ', [{ type: 'bold' }]),
          text('italic', [{ type: 'italic' }, { type: 'underline' }, { type: 'strike' }]),
          text(' big red', [{ type: 'textStyle', attrs: { color: '#ff0000', fontSize: '24px' } }]),
        ),
      ],
    })
    expect([...files.keys()]).toEqual(
      expect.arrayContaining(['[Content_Types].xml', 'word/document.xml', 'word/styles.xml']),
    )
    expect(xml).toContain('My title')
    expect(xml).toContain('Heading2')
    expect(xml).toContain('<w:b/>')
    expect(xml).toContain('<w:i/>')
    expect(xml).toContain('<w:strike/>')
    expect(xml).toContain('w:val="FF0000"')
    expect(xml).toContain('w:val="36"') // 24px = 18pt = 36 half-points
  })

  it('marks Urdu paragraphs and runs as right-to-left', async () => {
    const { xml } = await render({
      type: 'doc',
      content: [paragraph(text('یہ اردو متن ہے')), paragraph(text('English text'))],
    })
    expect(xml).toContain('<w:bidi/>')
    expect(xml).toContain('<w:rtl/>')
    expect(xml.match(/<w:bidi\/>/g)).toHaveLength(1)
    expect(xml).toContain('یہ اردو متن ہے')
  })

  it('writes lists, a restarted ordered list, and a checklist', async () => {
    const item = (value: string, extra: object[] = []) => ({
      type: 'listItem',
      content: [paragraph(text(value)), ...extra],
    })
    const { xml, numbering } = await render({
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [item('one', [{ type: 'bulletList', content: [item('nested')] }])],
        },
        { type: 'orderedList', attrs: { start: 3 }, content: [item('third')] },
        { type: 'orderedList', attrs: { start: 1 }, content: [item('first again')] },
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { checked: true }, content: [paragraph(text('done'))] },
          ],
        },
      ],
    })
    expect(xml).toContain('nested')
    expect(xml).toContain('<w:ilvl w:val="1"/>')
    expect(xml).toContain('☒ ')
    expect(numbering).toContain('w:start w:val="3"')
    expect((numbering.match(/<w:abstractNum /g) ?? []).length).toBeGreaterThanOrEqual(3)
  })

  it('writes tables with spans, links only for safe addresses, and code', async () => {
    const cell = (value: string, attrs: object = {}, type = 'tableCell') => ({
      type,
      attrs,
      content: [paragraph(text(value))],
    })
    const { xml } = await render({
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [cell('H1', {}, 'tableHeader'), cell('H2', {}, 'tableHeader')],
            },
            { type: 'tableRow', content: [cell('wide', { colspan: 2 })] },
          ],
        },
        paragraph(text('safe', [{ type: 'link', attrs: { href: 'https://example.com/a' } }])),
        paragraph(text('unsafe', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }])),
        { type: 'codeBlock', content: [text('let a = 1\nlet b = 2')] },
      ],
    })
    expect(xml).toContain('<w:tbl>')
    expect(xml).toContain('w:gridSpan w:val="2"')
    expect(xml).toContain('<w:tblHeader/>')
    expect(xml).toContain('<w:hyperlink')
    expect(xml.match(/<w:hyperlink/g)).toHaveLength(1) // the javascript: link is plain text
    expect(xml).toContain('unsafe')
    expect(xml).toContain('Consolas')
  })

  it('embeds pictures scaled to the page, and falls back to a placeholder', async () => {
    const content = {
      type: 'doc',
      content: [{ type: 'image', attrs: { imageId: ID, alt: 'A cat' } }],
    }
    const withImage = await render(content)
    expect(
      withImage.files.has(
        'word/media/' +
          [...withImage.files.keys()].find((k) => k.startsWith('word/media/'))!.split('/')[2],
      ),
    ).toBe(true)
    expect(withImage.xml).toContain('descr="A cat"')
    expect(withImage.xml).toContain(`cx="${600 * 9525}"`) // 600 px wide at most
    expect(withImage.xml).toContain(`cy="${300 * 9525}"`)

    const missing = await render(content, () => Promise.resolve(null))
    expect([...missing.files.keys()].some((k) => k.startsWith('word/media/'))).toBe(false)
    expect(missing.xml).toContain('[image: A cat]')
    const broken = await render(content, () => Promise.reject(new Error('x')))
    expect(broken.xml).toContain('[image: A cat]')
  })

  it('survives an empty or odd document', async () => {
    expect((await render({ type: 'doc' })).xml).toContain('<w:body>')
    expect((await render(null)).xml).toContain('<w:body>')
    expect(
      (
        await render({
          type: 'doc',
          content: [{ type: 'mystery', content: [paragraph(text('kept'))] }],
        })
      ).xml,
    ).toContain('kept')
  })
})
