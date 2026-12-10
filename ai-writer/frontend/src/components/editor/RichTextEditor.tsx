import { EditorContent, useEditor } from '@tiptap/react'
import type { JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'

interface RichTextEditorProps {
  /** ProseMirror JSON (the canonical document format, see docs/architecture.md). */
  content?: JSONContent
  editable?: boolean
  ariaLabel: string
  onChange?: (content: JSONContent) => void
}

/**
 * Phase 1 editor foundation: a minimal, direction-aware Tiptap wrapper.
 * `dir="auto"` lets each paragraph take the direction of its own text, so Urdu and English can
 * be mixed in one document. Toolbar, AI actions, autosave and revisions arrive in Phase 6.
 */
export function RichTextEditor({
  content,
  editable = true,
  ariaLabel,
  onChange,
}: RichTextEditorProps) {
  const editor = useEditor({
    extensions: [StarterKit],
    content,
    editable,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': ariaLabel,
        dir: 'auto',
        class:
          'min-h-40 rounded-md border border-input bg-card p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring',
      },
    },
    onUpdate: ({ editor: current }) => onChange?.(current.getJSON()),
  })

  return <EditorContent editor={editor} />
}
