import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'
import i18n from '@/i18n'
import { createQueryClient } from '@/lib/api'
import { AuthProvider } from '@/lib/auth/AuthProvider'
import { createConfiguredAuthClient } from '@/lib/auth/supabase'
import type { AuthClient } from '@/lib/auth/types'
import { ThemeProvider } from './ThemeProvider'

interface AppProvidersProps {
  children: ReactNode
  /** Tests inject their own client to control retries and caching. */
  queryClient?: QueryClient
  /** Tests inject a fake. `undefined` builds the Supabase client from VITE_SUPABASE_* variables. */
  authClient?: AuthClient | null
}

export function AppProviders({ children, queryClient, authClient }: AppProvidersProps) {
  const [client] = useState(() => queryClient ?? createQueryClient())
  const [auth] = useState(() =>
    authClient === undefined ? createConfiguredAuthClient() : authClient,
  )
  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <AuthProvider client={auth}>
          <ThemeProvider>{children}</ThemeProvider>
        </AuthProvider>
      </QueryClientProvider>
    </I18nextProvider>
  )
}
