import { Activity } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError, useReadiness } from '@/lib/api'

type ServiceState = 'ok' | 'unavailable' | 'unreachable' | 'unknown' | 'checking'

const BADGE_VARIANT = {
  ok: 'success',
  unavailable: 'destructive',
  unreachable: 'destructive',
  unknown: 'secondary',
  checking: 'secondary',
} as const

function StatusRow({ label, state }: { label: string; state: ServiceState }) {
  const { t } = useTranslation()
  return (
    <li className="flex items-center justify-between gap-4 py-3">
      <span className="font-medium">{label}</span>
      {state === 'checking' ? (
        <Skeleton className="h-6 w-24 rounded-full" />
      ) : (
        <Badge variant={BADGE_VARIANT[state]} data-testid={`status-${label}`}>
          {t(`dashboard.status.${state}`)}
        </Badge>
      )}
    </li>
  )
}

/** One readiness request tells us whether the API is reachable and whether the database is up. */
export function SystemStatusCard() {
  const { t } = useTranslation()
  const readiness = useReadiness()

  let api: ServiceState = 'checking'
  let database: ServiceState = 'checking'

  if (readiness.isSuccess) {
    api = 'ok'
    database = 'ok'
  } else if (readiness.isError) {
    if (readiness.error instanceof ApiError && readiness.error.code !== 'NETWORK_ERROR') {
      api = 'ok' // the API answered, so it is reachable even if a dependency is down
      database = readiness.error.code === 'SERVICE_UNAVAILABLE' ? 'unavailable' : 'unknown'
    } else {
      api = 'unreachable'
      database = 'unknown'
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity aria-hidden="true" className="size-4 text-primary" />
          {t('dashboard.status.title')}
        </CardTitle>
        <CardDescription>{t('dashboard.status.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          <StatusRow label={t('dashboard.status.api')} state={api} />
          <StatusRow label={t('dashboard.status.database')} state={database} />
        </ul>
      </CardContent>
    </Card>
  )
}
