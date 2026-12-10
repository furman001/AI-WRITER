import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { ApiError, errorMessageKey } from '@/lib/api'

interface ErrorStateProps {
  error: unknown
  onRetry?: () => void
}

/** Localised, non-technical error message with an optional retry and the request ID for support. */
export function ErrorState({ error, onRetry }: ErrorStateProps) {
  const { t } = useTranslation()
  const requestId = error instanceof ApiError ? error.requestId : null

  return (
    <div role="alert" className="flex flex-col items-start gap-3 p-6">
      <div className="flex items-center gap-2 font-medium text-destructive">
        <TriangleAlert aria-hidden="true" className="size-5" />
        {t('errors.title')}
      </div>
      <p className="text-sm text-muted-foreground">{t(errorMessageKey(error))}</p>
      {requestId ? (
        <p className="text-xs text-muted-foreground" dir="ltr">
          {t('errors.requestId', { id: requestId })}
        </p>
      ) : null}
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      ) : null}
    </div>
  )
}
