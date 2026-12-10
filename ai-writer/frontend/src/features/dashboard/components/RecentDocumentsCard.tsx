import { FileText } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/feedback/EmptyState'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'

/** Empty state only: document management is delivered in Phase 4. */
export function RecentDocumentsCard() {
  const { t } = useTranslation()
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dashboard.recent.title')}</CardTitle>
      </CardHeader>
      <EmptyState
        icon={FileText}
        title={t('dashboard.recent.emptyTitle')}
        description={t('dashboard.recent.emptyDescription')}
      />
    </Card>
  )
}
