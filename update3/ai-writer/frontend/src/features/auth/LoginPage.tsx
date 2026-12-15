import { zodResolver } from '@hookform/resolvers/zod'
import { LogIn } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Navigate } from 'react-router-dom'
import { z } from 'zod'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/lib/auth/auth-context'
import { SignInError } from '@/lib/auth/types'
import type { SignInErrorCode } from '@/lib/auth/types'

const inputClass =
  'flex h-10 w-full rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive'

const ERROR_KEYS = {
  INVALID_CREDENTIALS: 'auth.signIn.invalidCredentials',
  EMAIL_NOT_CONFIRMED: 'auth.signIn.emailNotConfirmed',
  RATE_LIMITED: 'auth.signIn.rateLimited',
  NETWORK: 'auth.signIn.network',
  UNKNOWN: 'auth.signIn.unknown',
} as const satisfies Record<SignInErrorCode, string>

export function LoginPage() {
  const { t } = useTranslation()
  const { status, configured, signIn } = useAuth()
  const [failure, setFailure] = useState<SignInErrorCode | null>(null)

  // Validation messages are translation keys, resolved at render time so they follow the language.
  const schema = z.object({
    email: z.email({ error: 'auth.signIn.emailInvalid' }).min(1, 'auth.signIn.emailRequired'),
    password: z.string().min(1, 'auth.signIn.passwordRequired'),
  })
  type Credentials = z.infer<typeof schema>

  const form = useForm<Credentials>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  })

  if (status === 'signedIn') return <Navigate to="/" replace />

  const onSubmit = async ({ email, password }: Credentials) => {
    setFailure(null)
    try {
      await signIn(email.trim(), password)
    } catch (error) {
      setFailure(error instanceof SignInError ? error.code : 'UNKNOWN')
    }
  }

  const { errors, isSubmitting } = form.formState

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <div className="flex justify-end p-4">
        <LanguageSwitcher />
      </div>
      <main className="flex flex-1 items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <p className="text-sm font-semibold text-primary">{t('app.name')}</p>
            <h1 className="text-xl leading-none font-semibold">{t('auth.signIn.title')}</h1>
            <CardDescription>{t('auth.signIn.subtitle')}</CardDescription>
          </CardHeader>
          <CardContent>
            {configured ? (
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5" noValidate>
                <div className="space-y-2">
                  <Label htmlFor="email">{t('auth.signIn.email')}</Label>
                  <input
                    id="email"
                    type="email"
                    autoComplete="username"
                    dir="ltr"
                    className={inputClass}
                    aria-invalid={errors.email ? true : undefined}
                    {...form.register('email')}
                  />
                  {errors.email?.message ? (
                    <p role="alert" className="text-sm text-destructive">
                      {t(errors.email.message as 'auth.signIn.emailInvalid')}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password">{t('auth.signIn.password')}</Label>
                  <input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    dir="ltr"
                    className={inputClass}
                    aria-invalid={errors.password ? true : undefined}
                    {...form.register('password')}
                  />
                  {errors.password?.message ? (
                    <p role="alert" className="text-sm text-destructive">
                      {t(errors.password.message as 'auth.signIn.passwordRequired')}
                    </p>
                  ) : null}
                </div>
                {failure ? (
                  <p role="alert" className="text-sm text-destructive">
                    {t(ERROR_KEYS[failure])}
                  </p>
                ) : null}
                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  <LogIn aria-hidden="true" className="rtl:-scale-x-100" />
                  {isSubmitting ? t('auth.signIn.submitting') : t('auth.signIn.submit')}
                </Button>
              </form>
            ) : (
              <p role="alert" className="text-sm text-destructive">
                {t('auth.signIn.notConfigured')}
              </p>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
