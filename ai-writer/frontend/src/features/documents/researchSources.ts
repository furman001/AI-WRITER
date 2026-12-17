import type { Editor, JSONContent } from '@tiptap/react'
import { toParagraphs } from './paragraphs'

export interface SourceInfo {
  title: string
  url: string
}

/** A ProseMirror node (the document itself is one). */
type ProseNode = Editor['state']['doc']

const linkTo = (node: ProseNode, url: string): boolean => {
  let found = false
  node.descendants((child) => {
    if (child.marks.some((mark) => mark.type.name === 'link' && mark.attrs.href === url)) {
      found = true
    }
    return !found
  })
  return found
}

/**
 * The numbered list under the last heading called `heading`, when it is the last real content of
 * the document (an empty paragraph after it, which the editor keeps at the end, is ignored).
 */
function findSourcesList(doc: ProseNode, heading: string): { pos: number; node: ProseNode } | null {
  const blocks: { node: ProseNode; pos: number }[] = []
  doc.forEach((node, offset) => blocks.push({ node: node as ProseNode, pos: offset }))
  while (blocks.length > 0) {
    const tail = blocks[blocks.length - 1]!
    if (tail.node.type.name === 'paragraph' && tail.node.content.size === 0) blocks.pop()
    else break
  }
  if (blocks.length < 2) return null
  const list = blocks[blocks.length - 1]!
  const title = blocks[blocks.length - 2]!
  if (list.node.type.name !== 'orderedList') return null
  if (title.node.type.name !== 'heading' || title.node.textContent.trim() !== heading) return null
  return { pos: list.pos, node: list.node }
}

/** Where the paragraph after the cursor's block would start (the end of the document as a fallback). */
export function endOfCurrentBlock(editor: Editor): number {
  const resolved = editor.state.doc.resolve(editor.state.selection.to)
  return resolved.depth >= 1 ? resolved.after(1) : editor.state.doc.content.size
}

export function insertParagraphs(editor: Editor, text: string, at: number): void {
  editor.chain().focus().insertContentAt(at, toParagraphs(text)).run()
}

/**
 * Adds a page to the numbered list at the end of the document (under a heading named `heading`,
 * made when missing). Returns the number of the source. A page that is already listed is not
 * added again.
 */
export function addSource(
  editor: Editor,
  heading: string,
  source: SourceInfo,
): { number: number; added: boolean } {
  const existing = findSourcesList(editor.state.doc, heading)
  if (existing) {
    for (let index = 0; index < existing.node.childCount; index += 1) {
      if (linkTo(existing.node.child(index), source.url)) return { number: index + 1, added: false }
    }
  }
  const item: JSONContent = {
    type: 'listItem',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: source.title,
            marks: [{ type: 'link', attrs: { href: source.url } }],
          },
        ],
      },
    ],
  }
  if (existing) {
    const end = existing.pos + existing.node.nodeSize - 1
    editor.chain().insertContentAt(end, item, { updateSelection: false }).run()
    return { number: existing.node.childCount + 1, added: true }
  }
  editor
    .chain()
    .insertContentAt(
      editor.state.doc.content.size,
      [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: heading }] },
        { type: 'orderedList', content: [item] },
      ],
      { updateSelection: false },
    )
    .run()
  return { number: 1, added: true }
}

/** Replaces [n] with [map(n)] in one pass. Numbers without a mapping are removed. */
export function renumberCitations(text: string, map: ReadonlyMap<number, number>): string {
  return text
    .replace(/\[(\d{1,3})\]/g, (_, digits: string) => {
      const mapped = map.get(Number(digits))
      return mapped === undefined ? '' : `[${mapped}]`
    })
    .replace(/[ \t]{2,}/g, ' ')
}

/** Inserts a link to a page at the cursor, using its title as the text. */
export function insertLink(editor: Editor, source: SourceInfo): void {
  editor
    .chain()
    .focus()
    .insertContent({
      type: 'text',
      text: source.title,
      marks: [{ type: 'link', attrs: { href: source.url } }],
    })
    .run()
}
