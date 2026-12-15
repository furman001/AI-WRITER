import type { Editor, JSONContent } from '@tiptap/react'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { errorMessageKey, useAiTransform } from '@/lib/api'
import type { AiAction } from '@/lib/api'

const ACTIONS: readonly AiAction[] = [
  'improve',
  'summarize',
  'translate_to_urdu',
  'translate_to_english',
  'continue',
]

/** Summaries and continuations are added after the text; the others replace it. */
const INSERTS: ReadonlySet<AiAction> = new Set(['summarize', 'continue'])

interface Suggestion {
  action: AiAction
  text: string
  /** The range the suggestion is for, and what it contained when the request was made. */
  from: number
  to: number
  original: string
  scope: 'selection' | 'document'
}

function toParagraphs(text: string): JSONContent[] {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }))
}

const readRange = (editor: Editor, from: number, to: number) =>
  editor.state.doc.textBetween(from, to, '\n\n')

/**
 * AI actions for the open document. The assistant only ever proposes: the document changes
 * when the person presses Replace/Insert, and only if the text it was based on is unchanged.
 */
export function AiAssistant({
  editor,
  disabled,
  onBeforeAccept,
}: {
  editor: Editor | null
  disabled: boolean
  /** Runs before an accepted suggestion changes the text (used to save a version first). */
  onBeforeAccept?: () => Promise<void>
}) {
  const { t } = useTranslation()
  const transform = useAiTransform()
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const run = (action: AiAction, range?: Pick<Suggestion, 'from' | 'to' | 'scope'>) => {
    if (!editor) return
    setMessage(null)
    const { from, to, empty } = editor.state.selection
    const target = range ?? {
      from: empty ? 0 : from,
      to: empty ? editor.state.doc.content.size : to,
      scope: empty ? ('document' as const) : ('selection' as const),
    }
    const original = readRange(editor, target.from, target.to)
    if (!original.trim()) {
      setSuggestion(null)
      setMessage(t('ai.noText'))
      return
    }
    transform.mutate(
      { action, text: original },
      {
        onSuccess: (result) =>
          setSuggestion({ action, text: result.suggestion, original, ...target }),
      },
    )
  }

  const accept = async () => {
    if (!editor || !suggestion) return
    // Keep a copy of the text as it is now, so the AI change can be undone later.
    if (onBeforeAccept) {
      try {
        await onBeforeAccept()
      } catch {
        // a failed checkpoint must not block the person's choice
      }
    }
    // The suggestion was made for this exact text. If it changed since, do not guess.
    if (readRange(editor, suggestion.from, suggestion.to) !== suggestion.original) {
      setSuggestion(null)
      setMessage(t('ai.changed'))
      return
    }
    const paragraphs = toParagraphs(suggestion.text)
    if (INSERTS.has(suggestion.action)) {
      const end =
        suggestion.scope === 'document'
          ? editor.state.doc.content.size
          : editor.state.doc.resolve(suggestion.to).after(1)
      editor.chain().focus().insertContentAt(end, paragraphs).run()
    } else {
      editor
        .chain()
        .focus()
        .insertContentAt({ from: suggestion.from, to: suggestion.to }, paragraphs)
        .run()
    }
    setSuggestion(null)
  }

  const busy = transform.isPending

  return (
    <section aria-label={t('ai.toolbar')} className="space-y-3 rounded-md border border-input p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles aria-hidden="true" className="size-4 text-muted-foreground" />
        {ACTIONS.map((action) => (
          <Button
            key={action}
            variant="outline"
            size="sm"
            disabled={disabled || busy || !editor}
            onClick={() => run(action)}
          >
            {t(`ai.${action}`)}
          </Button>
        ))}
        <span className="text-xs text-muted-foreground">{t('ai.notice')}</span>
      </div>

      {busy ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('ai.thinking')}
        </p>
      ) : null}

      {transform.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t(errorMessageKey(transform.error))}
        </p>
      ) : null}

      {message ? (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      ) : null}

      {suggestion ? (
        <div className="space-y-2 rounded-md bg-muted p-3">
          <p className="text-sm font-medium">
            {t('ai.suggestion')} · {t(`ai.${suggestion.action}`)}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(suggestion.scope === 'selection' ? 'ai.scopeSelection' : 'ai.scopeDocument')}
          </p>
          <div dir="auto" className="whitespace-pre-wrap text-sm" data-testid="ai-suggestion">
            {suggestion.text}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void accept()} disabled={disabled}>
              {t(INSERTS.has(suggestion.action) ? 'ai.insert' : 'ai.replace')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setSuggestion(null)}>
              {t('ai.discard')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={disabled || busy}
              onClick={() => run(suggestion.action, suggestion)}
            >
              {t('ai.retry')}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
