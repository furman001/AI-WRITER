/**
 * Language registry: the single place that defines which UI languages exist.
 *
 * To add a language:
 *   1. Create src/i18n/locales/<code>/translation.json with the same keys as English.
 *   2. Add it to LANGUAGES below (with its direction) and to RESOURCES in ./resources.ts.
 * The key-parity test fails until every locale has every key.
 */
export type TextDirection = 'ltr' | 'rtl'

export const LANGUAGES = {
  en: { nativeName: 'English', direction: 'ltr' },
  ur: { nativeName: 'اردو', direction: 'rtl' },
} as const satisfies Record<string, { nativeName: string; direction: TextDirection }>

export type LanguageCode = keyof typeof LANGUAGES

export const DEFAULT_LANGUAGE: LanguageCode = 'en'
export const LANGUAGE_STORAGE_KEY = 'aiwriter.language'
export const SUPPORTED_LANGUAGE_CODES = Object.keys(LANGUAGES) as LanguageCode[]

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && Object.hasOwn(LANGUAGES, value)
}

/** Map any detected locale (e.g. "ur-PK", "en-US") to a supported language code. */
export function toSupportedLanguage(value: string | null | undefined): LanguageCode {
  const base = value?.split('-')[0]?.toLowerCase()
  return isLanguageCode(base) ? base : DEFAULT_LANGUAGE
}

export function getDirection(code: LanguageCode): TextDirection {
  return LANGUAGES[code].direction
}

/** Keep <html lang> and <html dir> in sync with the active language. */
export function applyDocumentLanguage(
  code: LanguageCode,
  root: HTMLElement = document.documentElement,
): void {
  root.lang = code
  root.dir = getDirection(code)
}
