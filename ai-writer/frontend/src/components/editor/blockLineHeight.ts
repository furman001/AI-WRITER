import { Extension } from '@tiptap/react'

export const LINE_HEIGHTS = ['1', '1.15', '1.5', '2'] as const

/** Line spacing for whole paragraphs and headings (stored as a `lineHeight` node attribute). */
export const BlockLineHeight = Extension.create({
  name: 'blockLineHeight',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (element: HTMLElement) => element.style.lineHeight || null,
            renderHTML: (attributes: Record<string, unknown>) => {
              const value = attributes.lineHeight
              return typeof value === 'string' &&
                (LINE_HEIGHTS as readonly string[]).includes(value)
                ? { style: `line-height: ${value}` }
                : {}
            },
          },
        },
      },
    ]
  },
})
