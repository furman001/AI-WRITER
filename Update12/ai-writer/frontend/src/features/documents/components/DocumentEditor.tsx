import type { Editor, JSONContent } from '@tiptap/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EditorCounts, EditorToolbar } from '@/components/editor/EditorToolbar'
import { RichTextEditor } from '@/components/editor/RichTextEditor'
import { Button } from '@/components/ui/button'
import { ApiError, useRestoreDocument, useSaveDocument } from '@/lib/api'
import type { DocumentFull } from '@/lib/api'
import { AiAssistant } from './AiAssistant'

export const AUTOSAVE_DELAY_MS = 1000

type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'error' | 'conflict'

interface Pending {
  title?: string
  content?: JSONContent
}

interface DocumentEditorProps {
  document: DocumentFull
  /** Throw away local edits and load the server copy again. */
  onReload: () => void
}

/**
 * The working copy of one document. It owns the title, the editor content and the revision the
 * next save is based on (the server rejects a save based on an old revision, so edits made in
 * another tab are never silently overwritten).
 */
export function DocumentEditor({ document, onReload }: DocumentEditorProps) {
  const { t } = useTranslation()
  const save = useSaveDocument()
  const restore = useRestoreDocument()
  const [title, setTitle] = useState(document.title)
  const [status, setStatus] = useState<SaveStatus>('saved')
  const [trashed, setTrashed] = useState(document.deleted_at !== null)
  const [editor, setEditor] = useState<Editor | null>(null)

  const revision = useRef(document.revision)
  const pending = useRef<Pending>({})
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const inFlight = useRef(false)
  const stopped = useRef(document.deleted_at !== null)
  const mounted = useRef(true)
  const { mutateAsync } = save

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    if (inFlight.current) return
    inFlight.current = true
    try {
      // Keep going while edits arrive during a save, so the last edit is always sent.
      while (!stopped.current) {
        const changes = pending.current
        if (changes.title === undefined && changes.content === undefined) break
        pending.current = {}
        if (mounted.current) setStatus('saving')
        try {
          const saved = await mutateAsync({
            id: document.id,
            base_revision: revision.current,
            ...(changes.title === undefined ? {} : { title: changes.title }),
            ...(changes.content === undefined ? {} : { content: changes.content }),
          })
          revision.current = saved.revision
        } catch (error) {
          // Keep what was not saved (newer edits win), so a retry sends everything.
          pending.current = { ...changes, ...pending.current }
          const code = error instanceof ApiError ? error.code : ''
          if (code === 'REVISION_CONFLICT' || code === 'CONFLICT') {
            stopped.current = true
            if (code === 'CONFLICT' && mounted.current) setTrashed(true)
            if (mounted.current) setStatus('conflict')
          } else if (mounted.current) {
            setStatus('error')
          }
          return
        }
      }
      if (!stopped.current && mounted.current) setStatus('saved')
    } finally {
      inFlight.current = false
    }
  }, [document.id, mutateAsync])

  const schedule = useCallback(() => {
    if (stopped.current) return
    setStatus('unsaved')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS)
  }, [flush])

  // Save what is left when leaving the page; warn if the browser tab is closed with unsaved work.
  useEffect(() => {
    mounted.current = true
    const warn = (event: BeforeUnloadEvent) => {
      if (pending.current.title !== undefined || pending.current.content !== undefined) {
        event.preventDefault()
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      mounted.current = false
      window.removeEventListener('beforeunload', warn)
      void flush()
    }
  }, [flush])

  const readOnly = trashed
  const conflict = status === 'conflict' && !trashed

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          aria-label={t('editorPage.titleLabel')}
          placeholder={t('editorPage.titlePlaceholder')}
          value={title}
          maxLength={255}
          readOnly={readOnly}
          dir="auto"
          className="h-12 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-xl font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onChange={(event) => {
            setTitle(event.target.value)
            pending.current = { ...pending.current, title: event.target.value }
            schedule()
          }}
        />
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {readOnly ? t('editorPage.status.readOnly') : t(`editorPage.status.${status}`)}
        </p>
        {status === 'error' ? (
          <Button variant="outline" size="sm" onClick={() => void flush()}>
            {t('editorPage.retry')}
          </Button>
        ) : null}
      </div>

      {conflict ? (
        <div role="alert" className="space-y-2 rounded-md border border-destructive p-4">
          <p className="font-medium text-destructive">{t('editorPage.conflict.title')}</p>
          <p className="text-sm text-muted-foreground">{t('editorPage.conflict.description')}</p>
          <Button variant="outline" size="sm" onClick={onReload}>
            {t('editorPage.conflict.reload')}
          </Button>
        </div>
      ) : null}

      {readOnly ? (
        <div role="alert" className="space-y-2 rounded-md border border-input p-4">
          <p className="font-medium">{t('editorPage.trashed.title')}</p>
          <p className="text-sm text-muted-foreground">{t('editorPage.trashed.description')}</p>
          <Button
            variant="outline"
            size="sm"
            disabled={restore.isPending}
            onClick={() => restore.mutate(document.id, { onSuccess: onReload })}
          >
            {t('editorPage.trashed.restore')}
          </Button>
        </div>
      ) : null}

      <AiAssistant editor={editor} disabled={readOnly || conflict} />

      <EditorToolbar editor={editor} disabled={readOnly || conflict} />

      <RichTextEditor
        onEditorReady={setEditor}
        ariaLabel={t('editor.label')}
        content={document.content as JSONContent}
        editable={!readOnly && !conflict}
        onChange={(content) => {
          pending.current = { ...pending.current, content }
          schedule()
        }}
      />

      <EditorCounts editor={editor} />
    </div>
  )
}
