import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { setAccessTokenProvider } from '@/lib/api'
import { removeStorage } from '@/lib/utils/storage'
import { PREFERENCES_APPLIED_KEY } from '@/app/useApplySavedPreferences'
import { AuthContext } from './auth-context'
import type { AuthContextValue } from './auth-context'
import type { AuthClient, AuthSession } from './types'

interface AuthProviderProps {
  /** The authentication provider, or null when sign-in is not configured. */
  client: AuthClient | null
  children: ReactNode
}

export function AuthProvider({ client, children }: AuthProviderProps) {
  const queryClient = useQueryClient()
  const [session, setSession] = useState<AuthSession | null>(null)
  const [loading, setLoading] = useState(client !== null)

  useEffect(() => {
    if (!client) return
    let active = true
    void client.getSession().then(
      (current) => {
        if (!active) return
        setSession(current)
        setLoading(false)
      },
      () => {
        if (active) setLoading(false)
      },
    )
    const unsubscribe = client.onChange((next) => {
      if (!active) return
      setSession(next)
      setLoading(false)
      // Never keep one user's cached data around for the next person who signs in.
      if (!next) queryClient.clear()
    })
    setAccessTokenProvider(async () => (await client.getSession())?.accessToken ?? null)
    return () => {
      active = false
      unsubscribe()
      setAccessTokenProvider(null)
    }
  }, [client, queryClient])

  const value = useMemo<AuthContextValue>(
    () => ({
      status: loading ? 'loading' : session ? 'signedIn' : 'signedOut',
      session,
      configured: client !== null,
      signIn: async (email, password) => {
        if (!client) throw new Error('Authentication is not configured')
        await client.signIn(email, password)
      },
      signOut: async () => {
        await client?.signOut()
        // The next sign-in on this browser adopts that account's saved preferences again.
        removeStorage(PREFERENCES_APPLIED_KEY)
        setSession(null)
        queryClient.clear()
      },
    }),
    [client, loading, queryClient, session],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
