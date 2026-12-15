export type AuthStatus = 'loading' | 'signedIn' | 'signedOut'

export interface AuthSession {
  email: string
  accessToken: string
}

export type SignInErrorCode =
  'INVALID_CREDENTIALS' | 'EMAIL_NOT_CONFIRMED' | 'RATE_LIMITED' | 'NETWORK' | 'UNKNOWN'

export class SignInError extends Error {
  readonly code: SignInErrorCode

  constructor(code: SignInErrorCode) {
    super(code)
    this.name = 'SignInError'
    this.code = code
  }
}

/** What the app needs from an authentication provider. Supabase implements it; tests fake it. */
export interface AuthClient {
  /** The current session (refreshed if needed), or null when signed out. */
  getSession(): Promise<AuthSession | null>
  /** Subscribe to sign-in, sign-out and token refresh. Returns an unsubscribe function. */
  onChange(listener: (session: AuthSession | null) => void): () => void
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
}
