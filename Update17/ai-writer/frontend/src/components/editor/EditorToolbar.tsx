import { useEditorState } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import type { ParseKeys } from 'i18next'
import {
  Bold,
  BetweenHorizontalStart,
  BetweenVerticalStart,
  Heading1,
  Heading2,
  Highlighter,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Printer,
  Quote,
  Redo2,
  RemoveFormatting,
  Search,
  SquareCode,
  Strikethrough,
  Subscript,
  Superscript,
  Table as TableIcon,
  Image as ImageIcon,
  TextCursorInput,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
  Trash,
  Underline,
  Undo2,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { LINE_HEIGHTS } from './blockLineHeight'
import { FindReplaceBar } from './FindReplaceBar'
import { ImageAltBar } from './ImageAltBar'
import { insertImages } from './imageExtensions'
import { LinkBar } from './LinkBar'

interface Tool {
  key: string
  label: ParseKeys
  icon: LucideIcon
  /** The icon points in a direction, so it flips in right-to-left layouts. */
  directional?: boolean
  isActive?: (editor: Editor) => boolean
  canRun: (editor: Editor) => boolean
  run: (editor: Editor) => void
}

function markTool(
  key: string,
  label: ParseKeys,
  icon: LucideIcon,
  name: string,
  toggle: (editor: Editor) => boolean,
  can: (editor: Editor) => boolean,
): Tool {
  return { key, label, icon, isActive: (e) => e.isActive(name), canRun: can, run: toggle }
}

const HISTORY: readonly Tool[] = [
  {
    key: 'undo',
    label: 'editorTools.undo',
    icon: Undo2,
    directional: true,
    canRun: (e) => e.can().undo(),
    run: (e) => e.chain().focus().undo().run(),
  },
  {
    key: 'redo',
    label: 'editorTools.redo',
    icon: Redo2,
    directional: true,
    canRun: (e) => e.can().redo(),
    run: (e) => e.chain().focus().redo().run(),
  },
]

const TEXT: readonly Tool[] = [
  markTool(
    'bold',
    'editorTools.bold',
    Bold,
    'bold',
    (e) => e.chain().focus().toggleBold().run(),
    (e) => e.can().toggleBold(),
  ),
  markTool(
    'italic',
    'editorTools.italic',
    Italic,
    'italic',
    (e) => e.chain().focus().toggleItalic().run(),
    (e) => e.can().toggleItalic(),
  ),
  markTool(
    'underline',
    'editorTools.underline',
    Underline,
    'underline',
    (e) => e.chain().focus().toggleUnderline().run(),
    (e) => e.can().toggleUnderline(),
  ),
  markTool(
    'strike',
    'editorTools.strike',
    Strikethrough,
    'strike',
    (e) => e.chain().focus().toggleStrike().run(),
    (e) => e.can().toggleStrike(),
  ),
  markTool(
    'highlight',
    'editorTools.highlight',
    Highlighter,
    'highlight',
    (e) => e.chain().focus().toggleHighlight().run(),
    (e) => e.can().toggleHighlight(),
  ),
  markTool(
    'subscript',
    'editorTools.subscript',
    Subscript,
    'subscript',
    (e) => e.chain().focus().toggleSubscript().run(),
    (e) => e.can().toggleSubscript(),
  ),
  markTool(
    'superscript',
    'editorTools.superscript',
    Superscript,
    'superscript',
    (e) => e.chain().focus().toggleSuperscript().run(),
    (e) => e.can().toggleSuperscript(),
  ),
  {
    key: 'clearFormatting',
    label: 'editorTools.clearFormatting',
    icon: RemoveFormatting,
    canRun: () => true,
    run: (e) => e.chain().focus().unsetAllMarks().clearNodes().run(),
  },
]

const BLOCKS: readonly Tool[] = [
  {
    key: 'heading1',
    label: 'editorTools.heading1',
    icon: Heading1,
    isActive: (e) => e.isActive('heading', { level: 1 }),
    canRun: (e) => e.can().toggleHeading({ level: 1 }),
    run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run(),
  },
  {
    key: 'heading2',
    label: 'editorTools.heading2',
    icon: Heading2,
    isActive: (e) => e.isActive('heading', { level: 2 }),
    canRun: (e) => e.can().toggleHeading({ level: 2 }),
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  markTool(
    'bulletList',
    'editorTools.bulletList',
    List,
    'bulletList',
    (e) => e.chain().focus().toggleBulletList().run(),
    (e) => e.can().toggleBulletList(),
  ),
  markTool(
    'orderedList',
    'editorTools.orderedList',
    ListOrdered,
    'orderedList',
    (e) => e.chain().focus().toggleOrderedList().run(),
    (e) => e.can().toggleOrderedList(),
  ),
  markTool(
    'taskList',
    'editorTools.taskList',
    ListChecks,
    'taskList',
    (e) => e.chain().focus().toggleTaskList().run(),
    (e) => e.can().toggleTaskList(),
  ),
  markTool(
    'blockquote',
    'editorTools.blockquote',
    Quote,
    'blockquote',
    (e) => e.chain().focus().toggleBlockquote().run(),
    (e) => e.can().toggleBlockquote(),
  ),
  markTool(
    'codeBlock',
    'editorTools.codeBlock',
    SquareCode,
    'codeBlock',
    (e) => e.chain().focus().toggleCodeBlock().run(),
    (e) => e.can().toggleCodeBlock(),
  ),
  {
    key: 'horizontalRule',
    label: 'editorTools.horizontalRule',
    icon: Minus,
    canRun: (e) => e.can().setHorizontalRule(),
    run: (e) => e.chain().focus().setHorizontalRule().run(),
  },
]

function alignTool(
  key: string,
  label: ParseKeys,
  icon: LucideIcon,
  value: string,
  directional: boolean,
): Tool {
  return {
    key,
    label,
    icon,
    directional,
    isActive: (e) => e.isActive({ textAlign: value }),
    canRun: (e) => e.can().setTextAlign(value),
    run: (e) => e.chain().focus().setTextAlign(value).run(),
  }
}

const ALIGN: readonly Tool[] = [
  alignTool('alignStart', 'editorTools.alignStart', TextAlignStart, 'start', true),
  alignTool('alignCenter', 'editorTools.alignCenter', TextAlignCenter, 'center', false),
  alignTool('alignEnd', 'editorTools.alignEnd', TextAlignEnd, 'end', true),
  alignTool('alignJustify', 'editorTools.alignJustify', TextAlignJustify, 'justify', false),
]

const TABLE_TOOLS: readonly Tool[] = [
  {
    key: 'addRow',
    label: 'editorTools.addRow',
    icon: BetweenHorizontalStart,
    canRun: (e) => e.can().addRowAfter(),
    run: (e) => e.chain().focus().addRowAfter().run(),
  },
  {
    key: 'addColumn',
    label: 'editorTools.addColumn',
    icon: BetweenVerticalStart,
    canRun: (e) => e.can().addColumnAfter(),
    run: (e) => e.chain().focus().addColumnAfter().run(),
  },
  {
    key: 'deleteRow',
    label: 'editorTools.deleteRow',
    icon: Minus,
    canRun: (e) => e.can().deleteRow(),
    run: (e) => e.chain().focus().deleteRow().run(),
  },
  {
    key: 'deleteColumn',
    label: 'editorTools.deleteColumn',
    icon: Minus,
    directional: true,
    canRun: (e) => e.can().deleteColumn(),
    run: (e) => e.chain().focus().deleteColumn().run(),
  },
  {
    key: 'deleteTable',
    label: 'editorTools.deleteTable',
    icon: Trash,
    canRun: (e) => e.can().deleteTable(),
    run: (e) => e.chain().focus().deleteTable().run(),
  },
]

const ALL_TOOLS: readonly Tool[] = [...HISTORY, ...TEXT, ...BLOCKS, ...ALIGN, ...TABLE_TOOLS]

const FONT_SIZES = ['12px', '14px', '16px', '18px', '24px', '32px'] as const

interface ToolbarState {
  flags: string
  fontSize: string
  color: string
  lineHeight: string
  inTable: boolean
  onImage: boolean
}

function ToolButton({
  tool,
  editor,
  disabled,
  state,
}: {
  tool: Tool
  editor: Editor | null
  disabled: boolean
  state: ToolbarState | null
}) {
  const { t } = useTranslation()
  const Icon = tool.icon
  // `state` is only read so the button re-renders when the selection changes.
  const active = state && editor ? (tool.isActive?.(editor) ?? false) : false
  return (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="icon"
      className="size-9"
      aria-label={t(tool.label)}
      title={t(tool.label)}
      aria-pressed={tool.isActive ? active : undefined}
      disabled={disabled || !editor || !tool.canRun(editor)}
      onClick={() => editor && tool.run(editor)}
    >
      <Icon aria-hidden="true" className={tool.directional ? 'rtl:-scale-x-100' : undefined} />
    </Button>
  )
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      {children}
    </div>
  )
}

/** Formatting controls for a Tiptap editor. Re-renders when the selection or content changes. */
export function EditorToolbar({ editor, disabled }: { editor: Editor | null; disabled: boolean }) {
  const { t } = useTranslation()
  const [panel, setPanel] = useState<'link' | 'find' | 'alt' | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const state = useEditorState({
    editor,
    selector: ({ editor: current }): ToolbarState | null => {
      if (!current) return null
      const style = current.getAttributes('textStyle') as { fontSize?: string; color?: string }
      const paragraph = current.getAttributes('paragraph') as { lineHeight?: string | null }
      const heading = current.getAttributes('heading') as { lineHeight?: string | null }
      return {
        flags: ALL_TOOLS.map(
          (tool) => `${tool.isActive?.(current) ? 1 : 0}${tool.canRun(current) ? 1 : 0}`,
        ).join(''),
        fontSize: style.fontSize ?? '',
        color: style.color ?? '',
        lineHeight: paragraph.lineHeight ?? heading.lineHeight ?? '',
        inTable: current.isActive('table'),
        onImage: current.isActive('image'),
      }
    },
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  })

  const off = disabled || !editor
  const buttons = (tools: readonly Tool[]) =>
    tools.map((tool) => (
      <ToolButton key={tool.key} tool={tool} editor={editor} disabled={disabled} state={state} />
    ))

  return (
    <div className="space-y-2 print:hidden">
      <div
        role="toolbar"
        aria-label={t('editorTools.label')}
        className="flex flex-wrap items-center gap-x-3 gap-y-1"
      >
        <Group label={t('editorTools.groupHistory')}>{buttons(HISTORY)}</Group>

        <Group label={t('editorTools.groupText')}>
          {buttons(TEXT)}
          <Select
            aria-label={t('editorTools.fontSize')}
            className="h-9 w-24"
            disabled={off}
            value={state?.fontSize ?? ''}
            onChange={(event) => {
              const value = event.target.value
              if (!editor) return
              if (value) editor.chain().focus().setFontSize(value).run()
              else editor.chain().focus().unsetFontSize().run()
            }}
          >
            <option value="">{t('editorTools.sizeDefault')}</option>
            {FONT_SIZES.map((size) => (
              <option key={size} value={size}>
                {size.replace('px', '')}
              </option>
            ))}
          </Select>
          <input
            type="color"
            aria-label={t('editorTools.textColor')}
            title={t('editorTools.textColor')}
            className="size-9 cursor-pointer rounded-md border border-input bg-card p-1 disabled:opacity-50"
            disabled={off}
            value={/^#[0-9a-f]{6}$/i.test(state?.color ?? '') ? state?.color : '#000000'}
            onChange={(event) => editor?.chain().focus().setColor(event.target.value).run()}
          />
        </Group>

        <Group label={t('editorTools.groupBlocks')}>{buttons(BLOCKS)}</Group>

        <Group label={t('editorTools.groupParagraph')}>
          {buttons(ALIGN)}
          <Select
            aria-label={t('editorTools.lineSpacing')}
            className="h-9 w-24"
            disabled={off}
            value={state?.lineHeight ?? ''}
            onChange={(event) => {
              const value = event.target.value || null
              editor
                ?.chain()
                .focus()
                .updateAttributes('paragraph', { lineHeight: value })
                .updateAttributes('heading', { lineHeight: value })
                .run()
            }}
          >
            <option value="">{t('editorTools.spacingDefault')}</option>
            {LINE_HEIGHTS.map((height) => (
              <option key={height} value={height}>
                {height}
              </option>
            ))}
          </Select>
        </Group>

        <Group label={t('editorTools.groupInsert')}>
          <Button
            type="button"
            variant={panel === 'link' ? 'secondary' : 'ghost'}
            size="icon"
            className="size-9"
            aria-label={t('editorTools.link')}
            title={t('editorTools.link')}
            aria-pressed={panel === 'link'}
            disabled={off}
            onClick={() => setPanel(panel === 'link' ? null : 'link')}
          >
            <LinkIcon aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            aria-label={t('editorTools.insertTable')}
            title={t('editorTools.insertTable')}
            disabled={off || !editor?.can().insertTable()}
            onClick={() =>
              editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
            }
          >
            <TableIcon aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            aria-label={t('images.insert')}
            title={t('images.insert')}
            disabled={off}
            onClick={() => fileInput.current?.click()}
          >
            <ImageIcon aria-hidden="true" />
          </Button>
          <input
            ref={fileInput}
            type="file"
            className="hidden"
            tabIndex={-1}
            aria-label={t('images.choose')}
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            onChange={(event) => {
              const files = Array.from(event.target.files ?? [])
              event.target.value = ''
              if (editor && files.length > 0) insertImages(editor, files)
            }}
          />
          <Button
            type="button"
            variant={panel === 'alt' ? 'secondary' : 'ghost'}
            size="icon"
            className="size-9"
            aria-label={t('images.alt')}
            title={t('images.alt')}
            aria-pressed={panel === 'alt'}
            disabled={off || !state?.onImage}
            onClick={() => setPanel(panel === 'alt' ? null : 'alt')}
          >
            <TextCursorInput aria-hidden="true" />
          </Button>
        </Group>

        {state?.inTable ? (
          <Group label={t('editorTools.groupTable')}>{buttons(TABLE_TOOLS)}</Group>
        ) : null}

        <Group label={t('editorTools.groupTools')}>
          <Button
            type="button"
            variant={panel === 'find' ? 'secondary' : 'ghost'}
            size="icon"
            className="size-9"
            aria-label={t('editorTools.find')}
            title={t('editorTools.find')}
            aria-pressed={panel === 'find'}
            disabled={!editor}
            onClick={() => setPanel(panel === 'find' ? null : 'find')}
          >
            <Search aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            aria-label={t('editorTools.print')}
            title={t('editorTools.print')}
            onClick={() => window.print()}
          >
            <Printer aria-hidden="true" />
          </Button>
        </Group>
      </div>

      {panel === 'link' && editor ? (
        <LinkBar editor={editor} onClose={() => setPanel(null)} />
      ) : null}
      {panel === 'alt' && editor ? (
        <ImageAltBar editor={editor} onClose={() => setPanel(null)} />
      ) : null}
      {panel === 'find' && editor ? (
        <FindReplaceBar editor={editor} onClose={() => setPanel(null)} />
      ) : null}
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
    <p className="text-xs text-muted-foreground print:hidden" aria-live="off">
      {t('editorTools.words', { count: counts?.words ?? 0 })} ·{' '}
      {t('editorTools.characters', { count: counts?.characters ?? 0 })}
    </p>
  )
}
