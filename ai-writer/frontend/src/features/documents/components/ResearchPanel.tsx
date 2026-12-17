import type { Editor } from '@tiptap/react'
import { BookOpenText, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { ApiError, errorMessageKey, useResearchAnswer, useWebSearch } from '@/lib/api'
import type { AnswerResult, SearchResult } from '@/lib/api'
import {
  addSource,
  endOfCurrentBlock,
  insertLink,
  insertParagraphs,
  renumberCitations,
} from '../researchSources'

const MAX_SELECTED = 10

interface Draft {
  result: AnswerResult
  /** The results the answer was written from, in the order the AI numbered them. */
  sources: SearchResult[]
}

/**
 * Web research for the open document. Searching and answering only ever happen when the person
 * presses a button, and the document changes only when they press Insert.
 */
export function ResearchPanel({
  editor,
  disabled,
  onBeforeAccept,
}: {
  editor: Editor | null
  disabled: boolean
  /** Runs before an answer changes the text (used to save a version first). */
  onBeforeAccept?: () => Promise<void>
}) {
  const { t } = useTranslation()
  const search = useWebSearch()
  const answer = useResearchAnswer()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  const [asking, setAsking] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const results = search.data?.results ?? []

  const errorText = (error: unknown) =>
    error instanceof ApiError && error.code === 'RATE_LIMITED'
      ? t('research.rateLimited')
      : t(errorMessageKey(error))

  const runSearch = (event: React.FormEvent) => {
    event.preventDefault()
    const text = query.trim()
    if (!text) return
    setSelected(new Set())
    setAsking(false)
    setDraft(null)
    setNote(null)
    search.mutate(text)
  }

  const toggle = (index: number) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(index)) next.delete(index)
      else if (next.size < MAX_SELECTED) next.add(index)
      return next
    })

  const chosen = results.filter((_, index) => selected.has(index))

  const ask = () => {
    setAsking(false)
    setNote(null)
    answer.mutate(
      {
        question: search.data?.query ?? query.trim(),
        sources: chosen.map(({ title, url, snippet }) => ({ title, url, snippet })),
      },
      { onSuccess: (result) => setDraft({ result, sources: chosen }) },
    )
  }

  const addOne = (source: SearchResult) => {
    if (!editor) return
    const { number, added } = addSource(editor, t('research.sourcesHeading'), source)
    setNote(t(added ? 'research.addedSource' : 'research.alreadySource', { number }))
  }

  const insertDraft = async () => {
    if (!editor || !draft) return
    if (onBeforeAccept) {
      try {
        await onBeforeAccept()
      } catch {
        // a failed checkpoint must not block the person's choice
      }
    }
    const numbers = new Map<number, number>()
    for (const index of draft.result.used) {
      const source = draft.sources[index - 1]
      if (!source) continue
      numbers.set(index, addSource(editor, t('research.sourcesHeading'), source).number)
    }
    const text = renumberCitations(draft.result.answer, numbers)
    insertParagraphs(editor, text, endOfCurrentBlock(editor))
    setDraft(null)
    setNote(null)
  }

  if (!open) {
    return (
      <div>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)} aria-expanded={false}>
          <BookOpenText aria-hidden="true" className="size-4" />
          {t('research.toggle')}
        </Button>
      </div>
    )
  }

  return (
    <section
      aria-label={t('research.panel')}
      className="space-y-3 rounded-md border border-input p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <BookOpenText aria-hidden="true" className="size-4 text-muted-foreground" />
          {t('research.panel')}
        </h2>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)} aria-expanded={true}>
          {t('research.close')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t('research.notice')}</p>

      <form onSubmit={runSearch} className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          dir="auto"
          aria-label={t('research.searchLabel')}
          placeholder={t('research.placeholder')}
          maxLength={300}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-1.5 text-sm"
        />
        <Button type="submit" size="sm" disabled={search.isPending || !query.trim()}>
          {t('research.search')}
        </Button>
      </form>

      {search.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('research.searching')}
        </p>
      ) : null}
      {search.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorText(search.error)}
        </p>
      ) : null}
      {answer.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorText(answer.error)}
        </p>
      ) : null}
      {note ? (
        <p role="status" className="text-sm text-muted-foreground">
          {note}
        </p>
      ) : null}

      {search.isSuccess ? (
        <div className="space-y-2">
          <p className="text-sm font-medium">
            {t('research.resultsFor', { query: search.data.query })}
          </p>
          {results.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('research.noResults')}</p>
          ) : (
            <>
              <ul className="space-y-2">
                {results.map((result, index) => (
                  <li key={result.url} className="space-y-1 rounded-md bg-muted p-2">
                    <label className="flex items-start gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        className="mt-1"
                        aria-label={`${t('research.select')}: ${result.title}`}
                        checked={selected.has(index)}
                        onChange={() => toggle(index)}
                      />
                      <span dir="auto">{result.title}</span>
                    </label>
                    <p className="text-xs text-muted-foreground" dir="ltr">
                      {result.site}
                    </p>
                    {result.snippet ? (
                      <p dir="auto" className="text-sm">
                        {result.snippet}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={result.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        aria-label={`${t('research.open')}: ${result.title}`}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-input px-3 text-sm hover:bg-accent"
                      >
                        <ExternalLink aria-hidden="true" className="size-3.5" />
                        {t('research.open')}
                      </a>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={disabled || !editor}
                        aria-label={`${t('research.insertLink')}: ${result.title}`}
                        onClick={() => editor && insertLink(editor, result)}
                      >
                        {t('research.insertLink')}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={disabled || !editor}
                        aria-label={`${t('research.addSource')}: ${result.title}`}
                        onClick={() => addOne(result)}
                      >
                        {t('research.addSource')}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">
                  {t('research.selectedCount', { count: selected.size })}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setSelected(new Set(results.slice(0, MAX_SELECTED).map((_, index) => index)))
                  }
                >
                  {t('research.selectAll')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                  {t('research.clearSelection')}
                </Button>
                <Button
                  size="sm"
                  disabled={disabled || answer.isPending || selected.size === 0}
                  onClick={() => setAsking(true)}
                >
                  {t('research.answer')}
                </Button>
              </div>
              {selected.size === 0 ? (
                <p className="text-xs text-muted-foreground">{t('research.answerHint')}</p>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {asking ? (
        <div
          role="alertdialog"
          aria-label={t('research.consentTitle')}
          className="space-y-2 rounded-md border border-input p-3"
        >
          <p className="text-sm font-medium">{t('research.consentTitle')}</p>
          <p className="text-sm">{t('research.consent')}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={ask}>
              {t('research.confirm')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setAsking(false)}>
              {t('research.cancel')}
            </Button>
          </div>
        </div>
      ) : null}

      {answer.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('research.answering')}
        </p>
      ) : null}

      {draft ? (
        <div className="space-y-2 rounded-md bg-muted p-3">
          <p className="text-sm font-medium">{t('research.answerTitle')}</p>
          <p className="text-xs text-muted-foreground">{t('research.answerNotice')}</p>
          <div dir="auto" className="whitespace-pre-wrap text-sm" data-testid="research-answer">
            {draft.result.answer}
          </div>
          {draft.result.used.length > 0 ? (
            <div className="space-y-1">
              <p className="text-xs font-medium">{t('research.citesTitle')}</p>
              <ol className="list-decimal ps-5 text-xs">
                {draft.result.used.map((index) => (
                  <li key={index} dir="auto">
                    [{index}] {draft.sources[index - 1]?.title}
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={disabled} onClick={() => void insertDraft()}>
              {t('research.insertAnswer')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDraft(null)}>
              {t('research.discard')}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
