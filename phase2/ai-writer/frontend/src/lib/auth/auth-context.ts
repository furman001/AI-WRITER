import { createContext, useContext } from 'react'
import type { AuthSession, AuthStatus } from './types'

export interface AuthContextValue {
  status: AuthStatus
  session: AuthSession | null
  /** False when no Supabase project is configured (the sign-in page explains how to fix it). */
  configured: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}
