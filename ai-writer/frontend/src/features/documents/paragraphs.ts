import type { JSONContent } from '@tiptap/react'

/** Plain text (lines separated by line breaks) as editor paragraphs. */
export function toParagraphs(text: string): JSONContent[] {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }))
}
