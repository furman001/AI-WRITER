import { Extension } from '@tiptap/react'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/**
 * Gives every paragraph, heading and list item `dir="auto"` so each one takes the direction of
 * its own first strong letter: an Urdu paragraph runs right to left next to an English one.
 * Decorations only change what is shown, so nothing extra is stored in the document.
 */
export const BidiDirection = Extension.create({
  name: 'bidiDirection',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          decorations: (state) => {
            const decorations: Decoration[] = []
            state.doc.descendants((node, position) => {
              if (node.isTextblock) {
                decorations.push(
                  Decoration.node(position, position + node.nodeSize, { dir: 'auto' }),
                )
              }
            })
            return DecorationSet.create(state.doc, decorations)
          },
        },
      }),
    ]
  },
})
