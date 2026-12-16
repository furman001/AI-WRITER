/**
 * Converts the editor's ProseMirror JSON into a Word (.docx) file, in the browser.
 * Pure apart from the image loader that is passed in. Nothing is sent to a server.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx'
import type { ILevelsOptions, IParagraphOptions, IRunOptions } from 'docx'

type Writable<T> = { -readonly [K in keyof T]: T[K] }

interface Mark {
  type?: string
  attrs?: Record<string, unknown>
}
interface Node {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: Mark[]
  content?: Node[]
}

export interface DocxImage {
  data: Uint8Array
  type: 'png' | 'jpg' | 'gif'
  /** Pixel size of the picture. */
  width: number
  height: number
}
export type DocxImageLoader = (imageId: string) => Promise<DocxImage | null>

export interface DocxOptions {
  title: string
  loadImage: DocxImageLoader
}

type Child = Paragraph | Table

const MAX_DEPTH = 32
const PAGE_WIDTH_TWIPS = 9026 // A4 with 1 inch margins
const MAX_IMAGE_WIDTH_PX = 600
const RTL_CHARACTER = new RegExp('[\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFE]')
const LETTER = /\p{L}/u
const SAFE_LINK = /^(https?:|mailto:)/i

const children = (node: Node): Node[] => (Array.isArray(node.content) ? node.content : [])

const plainText = (node: Node): string =>
  typeof node.text === 'string' ? node.text : children(node).map(plainText).join('')

/** Right-to-left if the first letter of the text is from an Arabic-script or Hebrew range. */
export function isRightToLeft(text: string): boolean {
  for (const character of text) {
    if (LETTER.test(character)) return RTL_CHARACTER.test(character)
  }
  return false
}

function collectImageIds(node: Node, ids: Set<string>, depth = 0) {
  if (depth > MAX_DEPTH) return
  if (node.type === 'image' && typeof node.attrs?.imageId === 'string') ids.add(node.attrs.imageId)
  for (const child of children(node)) collectImageIds(child, ids, depth + 1)
}

function cleanColour(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())
  if (!match?.[1]) return undefined
  const hex = match[1]
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex
  return full.toUpperCase()
}

function halfPoints(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const match = /^(\d+(?:\.\d+)?)px$/.exec(value.trim())
  if (!match?.[1]) return undefined
  const size = Math.round(Number(match[1]) * 1.5)
  return size >= 2 && size <= 400 ? size : undefined
}

const ALIGNMENTS: Record<string, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
  start: AlignmentType.START,
  end: AlignmentType.END,
  center: AlignmentType.CENTER,
  justify: AlignmentType.JUSTIFIED,
}

const HEADINGS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
]

interface Context {
  images: Map<string, DocxImage | null>
  /** Numbering instances created so far (one per ordered list, so each restarts at its number). */
  numbering: { reference: string; start: number }[]
  /** Left indent in twips for quote nesting. */
  quote: number
  list?: { reference: string; bullet: boolean; level: number; task?: boolean }
}

function runOptions(node: Node, base: IRunOptions = {}): IRunOptions {
  const text = node.text ?? ''
  const options: Writable<IRunOptions> = {
    ...base,
    text,
    font: { ascii: 'Calibri', hAnsi: 'Calibri', cs: 'Arial' },
  }
  if (isRightToLeft(text) || RTL_CHARACTER.test(text)) options.rightToLeft = true
  for (const mark of node.marks ?? []) {
    switch (mark.type) {
      case 'bold':
        options.bold = true
        options.boldComplexScript = true
        break
      case 'italic':
        options.italics = true
        options.italicsComplexScript = true
        break
      case 'underline':
        options.underline = { type: UnderlineType.SINGLE }
        break
      case 'strike':
        options.strike = true
        break
      case 'subscript':
        options.subScript = true
        break
      case 'superscript':
        options.superScript = true
        break
      case 'highlight':
        options.shading = {
          type: ShadingType.CLEAR,
          fill: cleanColour(mark.attrs?.color) ?? 'FDE68A',
          color: 'auto',
        }
        break
      case 'code':
        options.font = 'Consolas'
        options.shading = { type: ShadingType.CLEAR, fill: 'F3F3F3', color: 'auto' }
        break
      case 'textStyle': {
        const colour = cleanColour(mark.attrs?.color)
        if (colour) options.color = colour
        const size = halfPoints(mark.attrs?.fontSize)
        if (size) {
          options.size = size
          options.sizeComplexScript = size
        }
        break
      }
      default:
        break
    }
  }
  return options
}

function inlineRuns(
  node: Node,
  ctx: Context,
  base: IRunOptions = {},
): (TextRun | ExternalHyperlink | ImageRun)[] {
  const out: (TextRun | ExternalHyperlink | ImageRun)[] = []
  for (const child of children(node)) {
    if (child.type === 'hardBreak') {
      out.push(new TextRun({ break: 1 }))
      continue
    }
    if (child.type === 'image') {
      out.push(...imageRuns(child, ctx))
      continue
    }
    if (child.type !== 'text' || typeof child.text !== 'string' || child.text === '') {
      out.push(...inlineRuns(child, ctx, base))
      continue
    }
    const link = (child.marks ?? []).find((mark) => mark.type === 'link')
    const href = typeof link?.attrs?.href === 'string' ? link.attrs.href : ''
    if (link && SAFE_LINK.test(href)) {
      const options: Writable<IRunOptions> = { ...runOptions(child, base) }
      options.color = options.color ?? '0563C1'
      options.underline = { type: UnderlineType.SINGLE }
      out.push(new ExternalHyperlink({ link: href, children: [new TextRun(options)] }))
    } else {
      out.push(new TextRun(runOptions(child, base)))
    }
  }
  return out
}

function imageRuns(node: Node, ctx: Context): (TextRun | ImageRun)[] {
  const id = typeof node.attrs?.imageId === 'string' ? node.attrs.imageId : ''
  const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt.trim() : ''
  const image = ctx.images.get(id)
  if (!image) return [new TextRun({ text: alt ? `[image: ${alt}]` : '[image]', italics: true })]
  const scale = Math.min(1, MAX_IMAGE_WIDTH_PX / image.width)
  const description = alt || 'Picture'
  return [
    new ImageRun({
      type: image.type,
      data: image.data,
      transformation: {
        width: Math.max(1, Math.round(image.width * scale)),
        height: Math.max(1, Math.round(image.height * scale)),
      },
      altText: { name: 'Picture', description, title: description },
    }),
  ]
}

function listIndent(level: number) {
  return { left: 720 * (level + 1), hanging: 360 }
}

function paragraphFor(
  node: Node,
  ctx: Context,
  extra: {
    heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel]
    prefix?: string
    first?: boolean
  } = {},
): Paragraph {
  const text = plainText(node)
  const rtl = isRightToLeft(text)
  const align =
    typeof node.attrs?.textAlign === 'string' ? ALIGNMENTS[node.attrs.textAlign] : undefined
  const lineHeight = Number(node.attrs?.lineHeight)
  const runs = inlineRuns(node, ctx)
  if (extra.prefix) runs.unshift(new TextRun({ text: extra.prefix, font: 'Segoe UI Symbol' }))
  const options: Writable<IParagraphOptions> = {
    children: runs,
    heading: extra.heading,
    alignment: align,
    bidirectional: rtl,
    spacing:
      lineHeight >= 1 && lineHeight <= 3
        ? { line: Math.round(240 * lineHeight), after: 120 }
        : { after: 120 },
  }
  if (ctx.list && !ctx.list.task && extra.first) {
    options.numbering = { reference: ctx.list.reference, level: ctx.list.level }
  } else if (ctx.list) {
    options.indent = { left: 720 * (ctx.list.level + 1) }
  } else if (ctx.quote > 0) {
    options.indent = { left: ctx.quote }
    options.border = { left: { style: BorderStyle.SINGLE, size: 12, color: 'AAAAAA', space: 8 } }
  }
  if (ctx.list?.task) options.indent = listIndent(ctx.list.level)
  return new Paragraph(options)
}

function numberingLevels(start: number, bullet: boolean): ILevelsOptions[] {
  const formats = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN]
  return Array.from({ length: 9 }, (_unused, level) => ({
    level,
    format: bullet ? LevelFormat.BULLET : (formats[level % 3] ?? LevelFormat.DECIMAL),
    text: bullet ? (['•', '◦', '▪'][level % 3] ?? '•') : `%${level + 1}.`,
    start: level === 0 ? start : 1,
    alignment: AlignmentType.START,
    style: { paragraph: { indent: listIndent(level) } },
  }))
}

function renderList(node: Node, ctx: Context, depth: number): Child[] {
  const out: Child[] = []
  const task = node.type === 'taskList'
  const bullet = node.type !== 'orderedList'
  const parent = ctx.list
  const level = parent ? Math.min(8, parent.level + 1) : 0
  let reference = parent?.reference ?? 'bullets'
  if (!parent || parent.bullet !== bullet) {
    if (!bullet) {
      const start = typeof node.attrs?.start === 'number' ? Math.max(1, node.attrs.start) : 1
      reference = `ordered-${ctx.numbering.length}`
      ctx.numbering.push({ reference, start })
    } else {
      reference = 'bullets'
    }
  }
  for (const item of children(node)) {
    const checked = item.attrs?.checked === true
    let first = true
    for (const block of children(item)) {
      const inner: Context = { ...ctx, list: { reference, bullet, level, task } }
      if (block.type === 'paragraph' || block.type === 'heading') {
        out.push(
          paragraphFor(block, inner, {
            first,
            prefix: task && first ? (checked ? '☒ ' : '☐ ') : undefined,
          }),
        )
        first = false
      } else {
        out.push(...renderBlock(block, inner, depth + 1))
      }
    }
  }
  return out
}

function cellChildren(cell: Node, ctx: Context, depth: number): Child[] {
  const blocks = children(cell).flatMap((block) =>
    renderBlock(block, { ...ctx, list: undefined, quote: 0 }, depth + 1),
  )
  return blocks.length > 0 ? blocks : [new Paragraph({})]
}

function renderTable(node: Node, ctx: Context, depth: number): Table {
  const rows = children(node)
  const span = (cell: Node) => Math.max(1, Number(cell.attrs?.colspan) || 1)
  const columns = Math.max(
    1,
    ...rows.map((row) => children(row).reduce((sum, cell) => sum + span(cell), 0)),
  )
  const columnWidth = Math.floor(PAGE_WIDTH_TWIPS / columns)
  const rtl = isRightToLeft(plainText(node))
  const border = { style: BorderStyle.SINGLE, size: 4, color: '999999' }
  return new Table({
    width: { size: PAGE_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: Array<number>(columns).fill(columnWidth),
    layout: TableLayoutType.FIXED,
    visuallyRightToLeft: rtl,
    borders: {
      top: border,
      bottom: border,
      left: border,
      right: border,
      insideHorizontal: border,
      insideVertical: border,
    },
    rows: rows.map(
      (row) =>
        new TableRow({
          tableHeader: children(row).every((cell) => cell.type === 'tableHeader'),
          cantSplit: true,
          children: children(row).map((cell) => {
            const header = cell.type === 'tableHeader'
            const rowSpan = Math.max(1, Number(cell.attrs?.rowspan) || 1)
            return new TableCell({
              width: { size: columnWidth * span(cell), type: WidthType.DXA },
              columnSpan: span(cell),
              rowSpan,
              shading: header
                ? { type: ShadingType.CLEAR, fill: 'EDEDED', color: 'auto' }
                : undefined,
              children: cellChildren(cell, ctx, depth),
            })
          }),
        }),
    ),
  })
}

function renderBlock(node: Node, ctx: Context, depth: number): Child[] {
  if (depth > MAX_DEPTH) return []
  switch (node.type) {
    case 'paragraph':
      return [paragraphFor(node, ctx)]
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 1))
      return [paragraphFor(node, ctx, { heading: HEADINGS[level - 1] })]
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return renderList(node, ctx, depth)
    case 'blockquote':
      return children(node).flatMap((block) =>
        renderBlock(block, { ...ctx, quote: ctx.quote + 720 }, depth + 1),
      )
    case 'codeBlock': {
      const code = plainText(node)
      return code.split('\n').map(
        (line) =>
          new Paragraph({
            bidirectional: false,
            alignment: AlignmentType.LEFT,
            shading: { type: ShadingType.CLEAR, fill: 'F3F3F3', color: 'auto' },
            spacing: { after: 0 },
            children: [new TextRun({ text: line, font: 'Consolas', size: 20 })],
          }),
      )
    }
    case 'image':
      return [new Paragraph({ children: imageRuns(node, ctx), spacing: { after: 120 } })]
    case 'horizontalRule':
      return [
        new Paragraph({
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '999999', space: 1 } },
          spacing: { after: 120 },
        }),
      ]
    case 'table':
      return [renderTable(node, ctx, depth)]
    default:
      return children(node).flatMap((child) => renderBlock(child, ctx, depth + 1))
  }
}

/** Builds the Word document. Pictures that cannot be loaded become "[image: description]". */
export async function buildDocx(content: unknown, options: DocxOptions): Promise<Document> {
  const root: Node = typeof content === 'object' && content !== null ? (content as Node) : {}
  const ids = new Set<string>()
  collectImageIds(root, ids)
  const images = new Map<string, DocxImage | null>()
  await Promise.all(
    [...ids].map(async (id) => {
      try {
        images.set(id, await options.loadImage(id))
      } catch {
        images.set(id, null)
      }
    }),
  )

  const ctx: Context = { images, numbering: [], quote: 0 }
  const body = children(root).flatMap((block) => renderBlock(block, ctx, 0))
  const title = options.title.trim()
  const heading: Child[] = title
    ? [
        new Paragraph({
          heading: HeadingLevel.TITLE,
          bidirectional: isRightToLeft(title),
          children: [
            new TextRun({
              text: title,
              rightToLeft: RTL_CHARACTER.test(title),
              font: { ascii: 'Calibri', hAnsi: 'Calibri', cs: 'Arial' },
            }),
          ],
        }),
      ]
    : []

  return new Document({
    title: title || undefined,
    creator: 'AI Writer',
    styles: {
      default: {
        document: {
          run: {
            font: { ascii: 'Calibri', hAnsi: 'Calibri', cs: 'Arial' },
            size: 22,
            sizeComplexScript: 22,
          },
        },
      },
    },
    numbering: {
      config: [
        { reference: 'bullets', levels: numberingLevels(1, true) },
        ...ctx.numbering.map(({ reference, start }) => ({
          reference,
          levels: numberingLevels(start, false),
        })),
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        children: [...heading, ...(body.length > 0 ? body : [new Paragraph({})])],
      },
    ],
  })
}

export async function toDocxBlob(content: unknown, options: DocxOptions): Promise<Blob> {
  return Packer.toBlob(await buildDocx(content, options))
}
