import { Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkspaceOverview } from '@/lib/api'

const ENVIRONMENTS = ['development', 'test', 'production'] as const

export function AppInfoCard() {
  const { t } = useTranslation()
  const overview = useWorkspaceOverview()

  const environment = ENVIRONMENTS.find((known) => known === overview.data?.environment)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Info aria-hidden="true" className="size-4 text-primary" />
          {t('dashboard.about.title')}
        </CardTitle>
      </CardHeader>
      {overview.isError ? (
        <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
      ) : (
        <CardContent>
          {overview.isPending ? (
            <div className="space-y-3" aria-busy="true" aria-label={t('common.loading')}>
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-full" />
            </div>
          ) : (
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{t('dashboard.about.version')}</dt>
                <dd className="font-medium" dir="ltr">
                  {overview.data.version}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{t('dashboard.about.environment')}</dt>
                <dd className="font-medium">
                  {environment ? t(`environment.${environment}`) : overview.data.environment}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{t('dashboard.about.apiVersion')}</dt>
                <dd className="font-medium" dir="ltr">
                  {overview.data.api_version}
                </dd>
              </div>
            </dl>
          )}
        </CardContent>
      )}
    </Card>
  )
}
