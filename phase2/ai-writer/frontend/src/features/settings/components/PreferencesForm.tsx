import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { useTheme } from '@/app/providers/theme-context'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { useSaveSettings } from '@/lib/api'
import { isLanguageCode, SUPPORTED_LANGUAGE_CODES } from '@/i18n/languages'
import { useLanguage } from '@/i18n/useLanguage'
import { isTheme, THEMES } from '@/lib/utils/theme'

const preferencesSchema = z.object({
  language: z.enum(SUPPORTED_LANGUAGE_CODES),
  theme: z.enum(THEMES),
})
type Preferences = z.infer<typeof preferencesSchema>

export function PreferencesForm() {
  const { t } = useTranslation()
  const { language, languages, setLanguage } = useLanguage()
  const { theme, setTheme } = useTheme()
  const [saved, setSaved] = useState(false)
  const saveSettings = useSaveSettings()

  // `values` keeps the form in sync when the language is changed from the header.
  const form = useForm<Preferences>({
    resolver: zodResolver(preferencesSchema),
    values: { language, theme },
  })

  const onSubmit = async (values: Preferences) => {
    setTheme(values.theme)
    await setLanguage(values.language)
    setSaved(true)
  }

  return (
    <form
      onSubmit={form.handleSubmit(onSubmit)}
      onChange={() => setSaved(false)}
      className="space-y-6"
      noValidate
    >
      <div className="space-y-2">
        <Label htmlFor="pref-language">{t('settings.preferences.language')}</Label>
        <Select
          id="pref-language"
          aria-describedby="pref-language-hint"
          {...form.register('language', {
            // Apply immediately, exactly like the header selector, so the choice is never lost.
            onChange: (event: { target: { value: string } }) => {
              const code = event.target.value
              if (isLanguageCode(code)) {
                void setLanguage(code)
                saveSettings.mutate({ ui_language: code })
              }
            },
          })}
        >
          {languages.map(({ code, nativeName }) => (
            <option key={code} value={code} lang={code}>
              {nativeName}
            </option>
          ))}
        </Select>
        <p id="pref-language-hint" className="text-sm text-muted-foreground">
          {t('settings.preferences.languageHint')}
        </p>
        {form.formState.errors.language ? (
          <p role="alert" className="text-sm text-destructive">
            {t('settings.preferences.invalid')}
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="pref-theme">{t('settings.preferences.theme')}</Label>
        <Select
          id="pref-theme"
          {...form.register('theme', {
            // Applied immediately too, so changing the language cannot discard a pending theme.
            onChange: (event: { target: { value: string } }) => {
              const value = event.target.value
              if (isTheme(value)) {
                setTheme(value)
                saveSettings.mutate({ theme: value })
              }
            },
          })}
        >
          {THEMES.map((option) => (
            <option key={option} value={option}>
              {t(`settings.theme.${option}`)}
            </option>
          ))}
        </Select>
        {form.formState.errors.theme ? (
          <p role="alert" className="text-sm text-destructive">
            {t('settings.preferences.invalid')}
          </p>
        ) : null}
      </div>

      <div className="flex items-center gap-4">
        <Button type="submit" disabled={form.formState.isSubmitting}>
          {t('common.save')}
        </Button>
        <p role="status" className="text-sm text-success">
          {saved ? t('common.saved') : ''}
        </p>
      </div>
    </form>
  )
}
