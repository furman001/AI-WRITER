import { AuthRetryableFetchError, createClient } from '@supabase/supabase-js'
import type { Session } from '@supabase/supabase-js'
import { SignInError } from './types'
import type { AuthClient, AuthSession } from './types'

function toSession(session: Session | null): AuthSession | null {
  const email = session?.user.email
  return session && email ? { email, accessToken: session.access_token } : null
}

/** Supabase Auth adapter. Uses only the PUBLIC project URL and publishable key. */
export function createSupabaseAuthClient(url: string, publishableKey: string): AuthClient {
  const supabase = createClient(url, publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  })

  return {
    async getSession() {
      const { data } = await supabase.auth.getSession()
      return toSession(data.session)
    },
    onChange(listener) {
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        listener(toSession(session))
      })
      return () => data.subscription.unsubscribe()
    },
    async signIn(email, password) {
      let error
      try {
        ;({ error } = await supabase.auth.signInWithPassword({ email, password }))
      } catch {
        throw new SignInError('NETWORK')
      }
      if (!error) return
      if (error instanceof AuthRetryableFetchError) throw new SignInError('NETWORK')
      if (error.code === 'email_not_confirmed') throw new SignInError('EMAIL_NOT_CONFIRMED')
      if (error.status === 429 || error.code === 'over_request_rate_limit') {
        throw new SignInError('RATE_LIMITED')
      }
      if (error.code === 'invalid_credentials' || error.status === 400) {
        throw new SignInError('INVALID_CREDENTIALS')
      }
      throw new SignInError('UNKNOWN')
    },
    async signOut() {
      await supabase.auth.signOut()
    },
  }
}

/** Build the client from VITE_SUPABASE_* variables, or null when they are not set. */
export function createConfiguredAuthClient(): AuthClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  return url && key ? createSupabaseAuthClient(url, key) : null
}
