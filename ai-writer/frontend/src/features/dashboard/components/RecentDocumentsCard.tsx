import { FileText } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useDocuments } from '@/lib/api'

const RECENT_COUNT = 5

export function RecentDocumentsCard() {
  const { t } = useTranslation()
  const documents = useDocuments({ trashed: false })

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dashboard.recent.title')}</CardTitle>
      </CardHeader>
      {documents.isPending ? (
        <div className="space-y-3 p-6 pt-0" aria-busy="true" aria-label={t('common.loading')}>
          <Skeleton className="h-6 w-full" />
        </div>
      ) : documents.isError ? (
        <ErrorState error={documents.error} onRetry={() => void documents.refetch()} />
      ) : documents.data.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={t('dashboard.recent.emptyTitle')}
          description={t('dashboard.recent.emptyDescription')}
        />
      ) : (
        <ul className="divide-y divide-border px-6 pb-4" aria-label={t('dashboard.recent.open')}>
          {documents.data.slice(0, RECENT_COUNT).map((document) => (
            <li key={document.id} className="py-2">
              <Link to={`/documents/${document.id}`} className="hover:underline" dir="auto">
                {document.title || t('documents.untitled')}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
