import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, Outlet } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ApiError, useMe } from '@/lib/api'
import { useAuth } from '@/lib/auth/auth-context'
import { useApplySavedPreferences } from './useApplySavedPreferences'

function AccessDenied() {
  const { t } = useTranslation()
  const { signOut } = useAuth()
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div role="alert" className="max-w-md space-y-4 text-center">
        <h1 className="text-xl font-semibold">{t('auth.accessDenied.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('auth.accessDenied.description')}</p>
        <Button variant="outline" onClick={() => void signOut()}>
          {t('auth.signOut')}
        </Button>
      </div>
    </main>
  )
}

/** Checks the account with the backend: 403 shows "access not allowed", 401 signs the user out. */
function AccountGate() {
  const me = useMe()
  useApplySavedPreferences(me.data)
  const { signOut } = useAuth()
  const status = me.error instanceof ApiError ? me.error.status : null

  useEffect(() => {
    if (status === 401) void signOut()
  }, [status, signOut])

  if (status === 403) return <AccessDenied />
  return <Outlet />
}

/** Route guard: only signed-in users reach the nested routes. */
export function RequireAuth() {
  const { status } = useAuth()
  const { t } = useTranslation()

  if (status === 'loading') {
    return (
      <div role="status" className="flex min-h-dvh items-center justify-center text-sm">
        {t('common.loading')}
      </div>
    )
  }
  if (status === 'signedOut') return <Navigate to="/login" replace />
  return <AccountGate />
}
