/**
 * Supplies the current access token to the API client. The auth provider registers it, so the
 * API layer never imports the auth library. Returns null when nobody is signed in.
 */
export type AccessTokenProvider = () => Promise<string | null>

let provider: AccessTokenProvider | null = null

export function setAccessTokenProvider(next: AccessTokenProvider | null): void {
  provider = next
}

export async function getAccessToken(): Promise<string | null> {
  if (!provider) return null
  try {
    return await provider()
  } catch {
    return null
  }
}
