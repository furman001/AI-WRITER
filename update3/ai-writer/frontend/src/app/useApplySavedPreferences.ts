import { useEffect } from 'react'
import { useTheme } from '@/app/providers/theme-context'
import { useLanguage } from '@/i18n/useLanguage'
import type { Me } from '@/lib/api'
import { readStorage, writeStorage } from '@/lib/utils/storage'

/** Remembers which account's saved preferences this browser has already adopted. */
export const PREFERENCES_APPLIED_KEY = 'aiwriter.preferencesAppliedFor'

/**
 * Adopt the preferences saved on the server once per sign-in on this browser (for example on a
 * new computer). After that the browser's own choice wins, so a failed save can never make the
 * language flip back. Accounts that never saved anything keep what the browser already shows.
 */
export function useApplySavedPreferences(me: Me | undefined): void {
  const { setLanguage } = useLanguage()
  const { setTheme } = useTheme()

  useEffect(() => {
    if (!me || readStorage(PREFERENCES_APPLIED_KEY) === me.id) return
    writeStorage(PREFERENCES_APPLIED_KEY, me.id)
    if (!me.settings.is_customized) return
    void setLanguage(me.settings.ui_language)
    setTheme(me.settings.theme)
  }, [me, setLanguage, setTheme])
}
