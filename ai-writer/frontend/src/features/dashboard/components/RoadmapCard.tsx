import { useTranslation } from 'react-i18next'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkspaceOverview } from '@/lib/api'

const FEATURE_KEYS = ['documents', 'ai_writing', 'editor', 'files', 'research', 'export'] as const

export function RoadmapCard() {
  const { t } = useTranslation()
  const overview = useWorkspaceOverview()

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dashboard.roadmap.title')}</CardTitle>
        <CardDescription>{t('dashboard.roadmap.description')}</CardDescription>
      </CardHeader>
      {overview.isError ? (
        <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
      ) : (
        <CardContent>
          {overview.isPending ? (
            <div className="space-y-3" aria-busy="true" aria-label={t('common.loading')}>
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
            </div>
          ) : (
            <ul className="space-y-3">
              {overview.data.features.map((feature) => {
                const key = FEATURE_KEYS.find((known) => known === feature.key)
                return (
                  <li key={feature.key} className="flex items-center justify-between gap-3 text-sm">
                    <span>{key ? t(`features.${key}`) : feature.key}</span>
                    <Badge variant={feature.available ? 'success' : 'secondary'}>
                      {t('common.phase', { phase: feature.planned_phase })}
                    </Badge>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      )}
    </Card>
  )
}
