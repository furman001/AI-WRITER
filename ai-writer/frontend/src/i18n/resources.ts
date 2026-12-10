import en from './locales/en/translation.json'
import ur from './locales/ur/translation.json'
import type { LanguageCode } from './languages'

export const resources = {
  en: { translation: en },
  ur: { translation: ur },
} satisfies Record<LanguageCode, { translation: typeof en }>
