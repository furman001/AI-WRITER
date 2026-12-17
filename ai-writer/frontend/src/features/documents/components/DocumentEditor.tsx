import type { Editor, JSONContent } from '@tiptap/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EditorCounts, EditorToolbar } from '@/components/editor/EditorToolbar'
import { RichTextEditor } from '@/components/editor/RichTextEditor'
import type { ImageProblem } from '@/components/editor/imageRules'
import { Button } from '@/components/ui/button'
import { ApiError, useCreateVersion, useRestoreDocument, useSaveDocument } from '@/lib/api'
import type { CheckpointReason } from '@/lib/api'
import type { DocumentFull } from '@/lib/api'
import { AiAssistant } from './AiAssistant'
import { ExportButtons } from './ExportButtons'
import { ResearchPanel } from './ResearchPanel'
import { VersionHistory } from './VersionHistory'

export const AUTOSAVE_DELAY_MS = 1000
/** A new automatic version is requested at most this often (the server enforces it too). */
const AUTO_VERSION_INTERVAL_MS = 5 * 60 * 1000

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
  const versions = useCreateVersion(document.id)
  const [title, setTitle] = useState(document.title)
  const [status, setStatus] = useState<SaveStatus>('saved')
  const [trashed, setTrashed] = useState(document.deleted_at !== null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [imageProblem, setImageProblem] = useState<ImageProblem | null>(null)
  useEffect(() => {
    if (!imageProblem) return undefined
    const timer = window.setTimeout(() => setImageProblem(null), 8000)
    return () => window.clearTimeout(timer)
  }, [imageProblem])

  const revision = useRef(document.revision)
  const pending = useRef<Pending>({})
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const running = useRef<Promise<void> | null>(null)
  const lastAutoVersion = useRef(0)
  const stopped = useRef(document.deleted_at !== null)
  const mounted = useRef(true)
  const { mutateAsync } = save
  const { mutateAsync: createVersion } = versions

  /** Versions are best effort: a failure here must never disturb writing. */
  const checkpoint = useCallback(
    async (reason: CheckpointReason) => {
      try {
        await createVersion(reason)
      } catch {
        // ignored on purpose; the history panel shows errors when the person asks for it
      }
    },
    [createVersion],
  )

  const runFlush = useCallback(async () => {
    {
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
          if (Date.now() - lastAutoVersion.current >= AUTO_VERSION_INTERVAL_MS) {
            lastAutoVersion.current = Date.now()
            void checkpoint('auto')
          }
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
    }
  }, [document.id, mutateAsync, checkpoint])

  /** Saves pending edits. A call made while a save is running waits for that run to finish. */
  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current)
    if (running.current) return running.current
    const run = runFlush().finally(() => {
      running.current = null
    })
    running.current = run
    return run
  }, [runFlush])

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

  // The state the document was in when it was opened is the most useful "before" copy.
  useEffect(() => {
    if (document.deleted_at === null) {
      lastAutoVersion.current = Date.now()
      void checkpoint('auto')
    }
  }, [document.id, document.deleted_at, checkpoint])

  const saveBeforeVersion = useCallback(async () => {
    await flush()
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
        <ExportButtons editor={editor} title={title} />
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

      <VersionHistory
        documentId={document.id}
        disabled={readOnly || conflict}
        saveNow={saveBeforeVersion}
        getRevision={() => revision.current}
        onRestored={onReload}
      />

      <AiAssistant
        editor={editor}
        disabled={readOnly || conflict}
        onBeforeAccept={async () => {
          await flush()
          await checkpoint('ai_accepted')
        }}
      />

      <ResearchPanel
        editor={editor}
        disabled={readOnly || conflict}
        onBeforeAccept={async () => {
          await flush()
          await checkpoint('ai_accepted')
        }}
      />

      <EditorToolbar editor={editor} disabled={readOnly || conflict} />

      <div className="print-area space-y-4">
        <h1 className="hidden text-2xl font-bold print:block">{title}</h1>
        <RichTextEditor
          onEditorReady={setEditor}
          onImageProblem={(problem) => setImageProblem(problem)}
          ariaLabel={t('editor.label')}
          content={document.content as JSONContent}
          editable={!readOnly && !conflict}
          onChange={(content) => {
            pending.current = { ...pending.current, content }
            schedule()
          }}
        />
      </div>

      {imageProblem ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`images.problem.${imageProblem}`)}
        </p>
      ) : null}

      <EditorCounts editor={editor} />
    </div>
  )
}
