import { Languages } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Select } from '@/components/ui/select'
import { isLanguageCode } from '@/i18n/languages'
import { useLanguage } from '@/i18n/useLanguage'

/** Header language selector. Changing it updates translations, <html lang> and <html dir>. */
export function LanguageSwitcher() {
  const { t } = useTranslation()
  const { language, languages, setLanguage } = useLanguage()

  return (
    <div className="flex items-center gap-2">
      <Languages aria-hidden="true" className="size-4 text-muted-foreground" />
      <Select
        aria-label={t('language.label')}
        className="h-9 w-32"
        value={language}
        onChange={(event) => {
          const code = event.target.value
          if (isLanguageCode(code)) void setLanguage(code)
        }}
      >
        {languages.map(({ code, nativeName }) => (
          <option key={code} value={code} lang={code}>
            {nativeName}
          </option>
        ))}
      </Select>
    </div>
  )
}
