/** Converts the editor's ProseMirror JSON into readable plain text. Pure and dependency-free. */

interface Node {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: { type?: string; attrs?: Record<string, unknown> }[]
  content?: Node[]
}

const MAX_DEPTH = 64
const children = (node: Node): Node[] => (Array.isArray(node.content) ? node.content : [])

function inline(node: Node): string {
  return children(node)
    .map((child) => {
      if (child.type === 'hardBreak') return '\n'
      if (child.type !== 'text' || typeof child.text !== 'string') return inline(child)
      const link = child.marks?.find((mark) => mark.type === 'link')
      const href = typeof link?.attrs?.href === 'string' ? link.attrs.href : ''
      return href && href !== child.text ? `${child.text} (${href})` : child.text
    })
    .join('')
}

const indent = (text: string, prefix: string, first: string): string =>
  text
    .split('\n')
    .map((line, index) => (line === '' ? '' : `${index === 0 ? first : prefix}${line}`))
    .join('\n')

function renderBlock(node: Node, depth: number): string {
  if (depth > MAX_DEPTH) return ''
  switch (node.type) {
    case 'paragraph':
    case 'heading':
      return inline(node)
    case 'bulletList':
    case 'orderedList':
    case 'taskList': {
      const start = typeof node.attrs?.start === 'number' ? node.attrs.start : 1
      return children(node)
        .map((item, index) => {
          let marker = '- '
          if (node.type === 'orderedList') marker = `${start + index}. `
          if (node.type === 'taskList') marker = item.attrs?.checked === true ? '[x] ' : '[ ] '
          const body = children(item)
            .map((block) => renderBlock(block, depth + 1))
            .filter(Boolean)
            .join('\n')
          return indent(body, ' '.repeat(marker.length), marker)
        })
        .join('\n')
    }
    case 'table':
      return children(node)
        .map((row) =>
          children(row)
            .map((cell) =>
              children(cell)
                .map((block) => inline(block).replace(/\n/g, ' '))
                .join(' ')
                .trim(),
            )
            .join('\t'),
        )
        .join('\n')
    case 'image': {
      const alt =
        typeof node.attrs?.alt === 'string' ? node.attrs.alt.replace(/\s+/g, ' ').trim() : ''
      return alt ? `[image: ${alt}]` : '[image]'
    }
    case 'horizontalRule':
      return '----------'
    case 'codeBlock':
      return children(node)
        .map((child) => child.text ?? '')
        .join('')
    default:
      return children(node)
        .map((child) => renderBlock(child, depth + 1))
        .filter(Boolean)
        .join('\n\n')
  }
}

export function toPlainText(content: unknown): string {
  if (typeof content !== 'object' || content === null) return ''
  const blocks = children(content as Node)
    .map((block) => renderBlock(block, 0))
    .filter((text) => text.trim() !== '')
  return blocks.length === 0 ? '' : `${blocks.join('\n\n')}\n`
}
