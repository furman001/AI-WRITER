import { useEditorState } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import {
  Bold,
  Heading1,
  Heading2,
  Italic,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Undo2,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Button } from '@/components/ui/button'

interface Tool {
  key: string
  label: (t: TFunction) => string
  icon: LucideIcon
  /** Flips in right-to-left layouts (undo/redo point in a direction). */
  directional?: boolean
  isActive?: (editor: Editor) => boolean
  canRun: (editor: Editor) => boolean
  run: (editor: Editor) => void
}

const TOOLS: readonly Tool[] = [
  {
    key: 'bold',
    label: (t) => t('editorTools.bold'),
    icon: Bold,
    isActive: (e) => e.isActive('bold'),
    canRun: (e) => e.can().toggleBold(),
    run: (e) => e.chain().focus().toggleBold().run(),
  },
  {
    key: 'italic',
    label: (t) => t('editorTools.italic'),
    icon: Italic,
    isActive: (e) => e.isActive('italic'),
    canRun: (e) => e.can().toggleItalic(),
    run: (e) => e.chain().focus().toggleItalic().run(),
  },
  {
    key: 'heading1',
    label: (t) => t('editorTools.heading1'),
    icon: Heading1,
    isActive: (e) => e.isActive('heading', { level: 1 }),
    canRun: (e) => e.can().toggleHeading({ level: 1 }),
    run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run(),
  },
  {
    key: 'heading2',
    label: (t) => t('editorTools.heading2'),
    icon: Heading2,
    isActive: (e) => e.isActive('heading', { level: 2 }),
    canRun: (e) => e.can().toggleHeading({ level: 2 }),
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    key: 'bulletList',
    label: (t) => t('editorTools.bulletList'),
    icon: List,
    isActive: (e) => e.isActive('bulletList'),
    canRun: (e) => e.can().toggleBulletList(),
    run: (e) => e.chain().focus().toggleBulletList().run(),
  },
  {
    key: 'orderedList',
    label: (t) => t('editorTools.orderedList'),
    icon: ListOrdered,
    isActive: (e) => e.isActive('orderedList'),
    canRun: (e) => e.can().toggleOrderedList(),
    run: (e) => e.chain().focus().toggleOrderedList().run(),
  },
  {
    key: 'blockquote',
    label: (t) => t('editorTools.blockquote'),
    icon: Quote,
    isActive: (e) => e.isActive('blockquote'),
    canRun: (e) => e.can().toggleBlockquote(),
    run: (e) => e.chain().focus().toggleBlockquote().run(),
  },
  {
    key: 'undo',
    label: (t) => t('editorTools.undo'),
    icon: Undo2,
    directional: true,
    canRun: (e) => e.can().undo(),
    run: (e) => e.chain().focus().undo().run(),
  },
  {
    key: 'redo',
    label: (t) => t('editorTools.redo'),
    icon: Redo2,
    directional: true,
    canRun: (e) => e.can().redo(),
    run: (e) => e.chain().focus().redo().run(),
  },
]

/** Formatting buttons for a Tiptap editor. Re-renders when the selection or content changes. */
export function EditorToolbar({ editor, disabled }: { editor: Editor | null; disabled: boolean }) {
  const { t } = useTranslation()
  // The state is a plain string so the toolbar re-renders only when something visible changes.
  useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current
        ? TOOLS.map(
            (tool) => `${tool.isActive?.(current) ? 1 : 0}${tool.canRun(current) ? 1 : 0}`,
          ).join('')
        : '',
  })

  return (
    <div role="toolbar" aria-label={t('editorTools.label')} className="flex flex-wrap gap-1">
      {TOOLS.map((tool) => {
        const active = editor ? (tool.isActive?.(editor) ?? false) : false
        const Icon = tool.icon
        return (
          <Button
            key={tool.key}
            type="button"
            variant={active ? 'secondary' : 'ghost'}
            size="icon"
            className="size-9"
            aria-label={tool.label(t)}
            title={tool.label(t)}
            aria-pressed={tool.isActive ? active : undefined}
            disabled={disabled || !editor || !tool.canRun(editor)}
            onClick={() => editor && tool.run(editor)}
          >
            <Icon
              aria-hidden="true"
              className={tool.directional ? 'rtl:-scale-x-100' : undefined}
            />
          </Button>
        )
      })}
    </div>
  )
}

/** Words and characters of the current text. Words are counted between spaces (works for Urdu). */
export function EditorCounts({ editor }: { editor: Editor | null }) {
  const { t } = useTranslation()
  const counts = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const text = current?.getText({ blockSeparator: '\n' }) ?? ''
      return {
        words: text.split(/\s+/).filter(Boolean).length,
        characters: text.replace(/\n/g, '').length,
      }
    },
    equalityFn: (a, b) => a?.words === b?.words && a?.characters === b?.characters,
  })

  return (
    <p className="text-xs text-muted-foreground" aria-live="off">
      {t('editorTools.words', { count: counts?.words ?? 0 })} ·{' '}
      {t('editorTools.characters', { count: counts?.characters ?? 0 })}
    </p>
  )
}
