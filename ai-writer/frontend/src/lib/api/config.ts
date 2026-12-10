/** Base URL of the backend API. Public value only: never put secrets in VITE_* variables. */
export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL
  const base = typeof configured === 'string' && configured.trim() ? configured.trim() : '/api/v1'
  return base.replace(/\/+$/, '')
}
