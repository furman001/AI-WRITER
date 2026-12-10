import { useTranslation } from 'react-i18next'
import { getDirection, LANGUAGES, SUPPORTED_LANGUAGE_CODES, toSupportedLanguage } from './languages'
import type { LanguageCode } from './languages'

export function useLanguage() {
  const { i18n } = useTranslation()
  const language = toSupportedLanguage(i18n.resolvedLanguage ?? i18n.language)

  const setLanguage = async (code: LanguageCode) => {
    await i18n.changeLanguage(code)
  }

  return {
    language,
    direction: getDirection(language),
    setLanguage,
    languages: SUPPORTED_LANGUAGE_CODES.map((code) => ({
      code,
      nativeName: LANGUAGES[code].nativeName,
    })),
  }
}
