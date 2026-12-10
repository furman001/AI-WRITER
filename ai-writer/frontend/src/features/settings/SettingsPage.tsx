import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PreferencesForm } from './components/PreferencesForm'

export function SettingsPage() {
  const { t } = useTranslation()

  return (
    <div className="space-y-8">
      <PageHeader title={t('settings.title')} description={t('settings.subtitle')} />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{t('settings.preferences.title')}</CardTitle>
          <CardDescription>{t('settings.preferences.description')}</CardDescription>
        </CardHeader>
        <CardContent>
          <PreferencesForm />
        </CardContent>
      </Card>
    </div>
  )
}
