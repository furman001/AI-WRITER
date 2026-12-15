import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError, useDocument } from '@/lib/api'
import { DocumentEditor } from './components/DocumentEditor'

export function DocumentEditorPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const query = useDocument(id)

  return (
    <div className="space-y-4">
      <Link
        to="/documents"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
        {t('editorPage.back')}
      </Link>

      {query.isPending ? (
        <div className="space-y-3" aria-busy="true" aria-label={t('common.loading')}>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : query.isError ? (
        query.error instanceof ApiError && query.error.status === 404 ? (
          <div role="alert" className="space-y-1">
            <h1 className="text-xl font-semibold">{t('editorPage.notFound.title')}</h1>
            <p className="text-muted-foreground">{t('editorPage.notFound.description')}</p>
          </div>
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )
      ) : (
        <DocumentEditor
          // A reload gives a new dataUpdatedAt, which rebuilds the editor from the server copy.
          key={`${query.data.id}:${query.dataUpdatedAt}`}
          document={query.data}
          onReload={() => void query.refetch()}
        />
      )}
    </div>
  )
}
