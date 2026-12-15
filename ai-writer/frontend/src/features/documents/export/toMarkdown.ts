/** Converts the editor's ProseMirror JSON into Markdown (GitHub flavour). Pure and dependency-free. */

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

const MAX_DEPTH = 64

const children = (node: Node): Node[] => (Array.isArray(node.content) ? node.content : [])

function escapeText(text: string): string {
  return text.replace(/([\\`*_[\]<>|])/g, '\\$1')
}

/** Escapes characters that would turn a line into a heading, list or quote. */
function escapeLineStart(line: string): string {
  return line.replace(
    /^(\s*)(#{1,6}\s|[-+>]\s|\d+[.)]\s)/,
    (_match, space: string, mark: string) => `${space}\\${mark}`,
  )
}

function applyMarks(text: string, marks: Mark[]): string {
  // Spaces must stay outside the markers, or Markdown will not format the text.
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)
  const lead = match?.[1] ?? ''
  const core = match?.[2] ?? text
  const trail = match?.[3] ?? ''
  if (!core) return text
  let result = core
  for (const mark of marks) {
    switch (mark.type) {
      case 'code':
        result = `\`${core.replace(/`/g, '')}\``
        break
      case 'bold':
        result = `**${result}**`
        break
      case 'italic':
        result = `*${result}*`
        break
      case 'strike':
        result = `~~${result}~~`
        break
      case 'underline':
        result = `<u>${result}</u>`
        break
      case 'highlight':
        result = `==${result}==`
        break
      case 'subscript':
        result = `<sub>${result}</sub>`
        break
      case 'superscript':
        result = `<sup>${result}</sup>`
        break
      case 'link': {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : ''
        if (href) result = `[${result}](${href.replace(/\)/g, '%29')})`
        break
      }
      default:
        break
    }
  }
  return `${lead}${result}${trail}`
}

function inline(node: Node): string {
  return children(node)
    .map((child) => {
      if (child.type === 'hardBreak') return '  \n'
      if (child.type !== 'text' || typeof child.text !== 'string') return inline(child)
      const marks = child.marks ?? []
      const isCode = marks.some((mark) => mark.type === 'code')
      return applyMarks(isCode ? child.text : escapeText(child.text), marks)
    })
    .join('')
}

const indentLines = (text: string, prefix: string, firstPrefix = prefix): string =>
  text
    .split('\n')
    .map((line, index) => (line === '' ? '' : `${index === 0 ? firstPrefix : prefix}${line}`))
    .join('\n')

function listItem(item: Node, marker: string, depth: number): string {
  const blocks = children(item)
    .map((block) => renderBlock(block, depth + 1))
    .filter((text) => text !== '')
  const body = blocks.join('\n')
  return indentLines(body, ' '.repeat(marker.length), marker)
}

function list(node: Node, depth: number): string {
  const start = typeof node.attrs?.start === 'number' ? node.attrs.start : 1
  return children(node)
    .map((item, index) => {
      let marker = '- '
      if (node.type === 'orderedList') marker = `${start + index}. `
      if (node.type === 'taskList') marker = item.attrs?.checked === true ? '- [x] ' : '- [ ] '
      return listItem(item, marker, depth)
    })
    .join('\n')
}

function cellText(cell: Node): string {
  return children(cell)
    .map((block) => inline(block).replace(/\n/g, ' ').trim())
    .filter(Boolean)
    .join(' ')
}

function table(node: Node): string {
  const rows = children(node).map((row) => children(row).map(cellText))
  const width = Math.max(1, ...rows.map((row) => row.length))
  const pad = (row: string[]) => [...row, ...Array<string>(width - row.length).fill('')]
  const [head = [], ...body] = rows
  const line = (row: string[]) => `| ${pad(row).join(' | ')} |`
  return [line(head), line(Array<string>(width).fill('---')), ...body.map(line)].join('\n')
}

function renderBlock(node: Node, depth: number): string {
  if (depth > MAX_DEPTH) return ''
  switch (node.type) {
    case 'paragraph':
      return escapeLineStart(inline(node)).trim() === '' ? '' : escapeLineStart(inline(node))
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 1))
      return `${'#'.repeat(level)} ${inline(node).replace(/\n/g, ' ')}`
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return list(node, depth)
    case 'blockquote':
      return indentLines(
        children(node)
          .map((block) => renderBlock(block, depth + 1))
          .filter(Boolean)
          .join('\n\n'),
        '> ',
      )
        .split('\n')
        .map((line) => (line === '' ? '>' : line))
        .join('\n')
    case 'codeBlock': {
      const language = typeof node.attrs?.language === 'string' ? node.attrs.language : ''
      const code = children(node)
        .map((child) => child.text ?? '')
        .join('')
      return `\`\`\`${language}\n${code}\n\`\`\``
    }
    case 'image': {
      const alt =
        typeof node.attrs?.alt === 'string' ? node.attrs.alt.replace(/\s+/g, ' ').trim() : ''
      return alt ? `[image: ${escapeText(alt)}]` : '[image]'
    }
    case 'horizontalRule':
      return '---'
    case 'table':
      return table(node)
    default:
      return children(node)
        .map((child) => renderBlock(child, depth + 1))
        .filter(Boolean)
        .join('\n\n')
  }
}

export function toMarkdown(content: unknown): string {
  if (typeof content !== 'object' || content === null) return ''
  const blocks = children(content as Node)
    .map((block) => renderBlock(block, 0))
    .filter((text) => text !== '')
  return blocks.length === 0 ? '' : `${blocks.join('\n\n')}\n`
}
