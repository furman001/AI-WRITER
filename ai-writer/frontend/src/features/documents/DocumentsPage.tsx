import { FileText, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useCreateDocument, useDocuments } from '@/lib/api'
import type { DocumentSort } from '@/lib/api'
import { DocumentRow } from './components/DocumentRow'
import { FolderBar, NO_FOLDER } from './components/FolderBar'

const SORTS: readonly DocumentSort[] = ['updated', 'created', 'title']
const SEARCH_DELAY_MS = 300

const fieldClass =
  'h-10 rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function DocumentsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const trashView = params.get('view') === 'trash'
  const urlQuery = params.get('q') ?? ''
  const sortParam = params.get('sort')
  const sort = SORTS.find((known) => known === sortParam) ?? 'updated'
  const folderParam = params.get('folder')
  const [searchText, setSearchText] = useState(urlQuery)
  const documents = useDocuments({
    trashed: trashView,
    query: urlQuery || undefined,
    sort,
    folderId: folderParam && folderParam !== NO_FOLDER ? folderParam : undefined,
    unfiled: folderParam === NO_FOLDER,
  })
  const create = useCreateDocument()

  const updateParams = (changes: Record<string, string | null>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value)
          else next.delete(key)
        }
        return next
      },
      { replace: true },
    )

  // Search after a short pause in typing, and keep the text in the address so F5 keeps it.
  useEffect(() => {
    const trimmed = searchText.trim()
    if (trimmed === urlQuery) return
    const timer = setTimeout(() => updateParams({ q: trimmed || null }), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText, urlQuery])

  const createAndOpen = () =>
    create.mutate(folderParam && folderParam !== NO_FOLDER ? folderParam : undefined, {
      onSuccess: (created) => void navigate(`/documents/${created.id}`),
    })

  const showView = (trash: boolean) => updateParams({ view: trash ? 'trash' : null })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader title={t('documents.title')} description={t('documents.subtitle')} />
        <Button onClick={createAndOpen} disabled={create.isPending}>
          <Plus aria-hidden="true" />
          {create.isPending ? t('documents.creating') : t('documents.new')}
        </Button>
      </div>

      {create.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('documents.actionFailed')}
        </p>
      ) : null}

      <FolderBar selected={folderParam} onSelect={(folder) => updateParams({ folder })} />

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-48 flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-3 size-4 text-muted-foreground"
          />
          <input
            type="search"
            aria-label={t('documents.search.label')}
            placeholder={t('documents.search.placeholder')}
            value={searchText}
            maxLength={100}
            dir="auto"
            className={`${fieldClass} w-full ps-9`}
            onChange={(event) => setSearchText(event.target.value)}
          />
        </div>
        <select
          aria-label={t('documents.sort.label')}
          value={sort}
          className={fieldClass}
          onChange={(event) => updateParams({ sort: event.target.value })}
        >
          {SORTS.map((option) => (
            <option key={option} value={option}>
              {t(`documents.sort.${option}`)}
            </option>
          ))}
        </select>
      </div>

      <div role="group" aria-label={t('documents.tabs.label')} className="flex gap-2">
        <Button
          variant={trashView ? 'outline' : 'secondary'}
          size="sm"
          aria-pressed={!trashView}
          onClick={() => showView(false)}
        >
          <FileText aria-hidden="true" />
          {t('documents.tabs.active')}
        </Button>
        <Button
          variant={trashView ? 'secondary' : 'outline'}
          size="sm"
          aria-pressed={trashView}
          onClick={() => showView(true)}
        >
          <Trash2 aria-hidden="true" />
          {t('documents.tabs.trash')}
        </Button>
      </div>

      <Card>
        {documents.isPending ? (
          <div className="space-y-3 p-6" aria-busy="true" aria-label={t('common.loading')}>
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
          </div>
        ) : documents.isError ? (
          <ErrorState error={documents.error} onRetry={() => void documents.refetch()} />
        ) : documents.data.length === 0 ? (
          <EmptyState
            icon={urlQuery ? Search : trashView ? Trash2 : FileText}
            title={t(
              urlQuery
                ? 'documents.noMatches.title'
                : trashView
                  ? 'documents.emptyTrash.title'
                  : 'documents.empty.title',
            )}
            description={t(
              urlQuery
                ? 'documents.noMatches.description'
                : trashView
                  ? 'documents.emptyTrash.description'
                  : 'documents.empty.description',
            )}
          />
        ) : (
          <ul className="divide-y divide-border">
            {documents.data.map((document) => (
              <DocumentRow key={document.id} document={document} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
