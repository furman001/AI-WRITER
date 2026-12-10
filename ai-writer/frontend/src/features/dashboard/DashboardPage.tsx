import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/PageHeader'
import { AppInfoCard } from './components/AppInfoCard'
import { RecentDocumentsCard } from './components/RecentDocumentsCard'
import { RoadmapCard } from './components/RoadmapCard'
import { SystemStatusCard } from './components/SystemStatusCard'

export function DashboardPage() {
  const { t } = useTranslation()

  return (
    <div className="space-y-8">
      <PageHeader title={t('dashboard.title')} description={t('dashboard.subtitle')} />
      <div className="grid gap-6 lg:grid-cols-2">
        <SystemStatusCard />
        <AppInfoCard />
        <RecentDocumentsCard />
        <RoadmapCard />
      </div>
    </div>
  )
}
