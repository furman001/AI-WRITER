import { EditorContent, useEditor } from '@tiptap/react'
import type { Editor, JSONContent } from '@tiptap/react'
import { buildExtensions } from './extensions'
import { useEffect, useState } from 'react'
import { uploadImage } from '@/lib/api'
import { loadImage } from './imageLoader'
import type { ImageProblem } from './imageRules'

function createImageSupport() {
  let handler: ((problem: ImageProblem) => void) | undefined
  return {
    setHandler: (next: ((problem: ImageProblem) => void) | undefined) => {
      handler = next
    },
    support: {
      loadImage,
      upload: uploadImage,
      onProblem: (problem: ImageProblem) => handler?.(problem),
    },
  }
}

interface RichTextEditorProps {
  /** ProseMirror JSON (the canonical document format, see docs/architecture.md). Initial value only. */
  content?: JSONContent
  editable?: boolean
  ariaLabel: string
  onChange?: (content: JSONContent) => void
  /** Gives the parent the editor instance (for toolbars such as the AI assistant). */
  onEditorReady?: (editor: Editor) => void
  /** Called when a picture could not be added (wrong type, too large, upload failed). */
  onImageProblem?: (problem: ImageProblem) => void
}

/**
 * A minimal, direction-aware Tiptap wrapper. `dir="auto"` lets each paragraph take the direction
 * of its own text, so Urdu and English can be mixed in one document. `content` is only read when
 * the editor is created: give the component a new `key` to load a different document.
 */
export function RichTextEditor({
  content,
  editable = true,
  ariaLabel,
  onChange,
  onEditorReady,
  onImageProblem,
}: RichTextEditorProps) {
  // The editor is created once, so it reads the latest handler through a stable box.
  const [images] = useState(() => createImageSupport())
  useEffect(() => {
    images.setHandler(onImageProblem)
  }, [images, onImageProblem])

  const editor = useEditor({
    extensions: buildExtensions(images.support),
    content,
    editable,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': ariaLabel,
        dir: 'auto',
        class:
          'min-h-40 rounded-md border border-input bg-card p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring print:min-h-0 print:border-0 print:p-0 print:shadow-none print:ring-0 print:outline-none',
      },
    },
    onUpdate: ({ editor: current }) => onChange?.(current.getJSON()),
  })

  useEffect(() => {
    // `false`: switching to read-only must not count as an edit (it would trigger a save).
    if (editor.isEditable !== editable) editor.setEditable(editable, false)
  }, [editor, editable])

  useEffect(() => {
    onEditorReady?.(editor)
  }, [editor, onEditorReady])

  return <EditorContent editor={editor} />
}
