import { Menu } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { Button } from '@/components/ui/button'

interface HeaderProps {
  onOpenMenu: () => void
  menuOpen: boolean
}

export function Header({ onOpenMenu, menuOpen }: HeaderProps) {
  const { t } = useTranslation()

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur md:px-8">
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        aria-label={t('common.openMenu')}
        aria-expanded={menuOpen}
        onClick={onOpenMenu}
      >
        <Menu aria-hidden="true" />
      </Button>
      <span className="font-semibold lg:hidden">{t('app.name')}</span>
      <div className="ms-auto">
        <LanguageSwitcher />
      </div>
    </header>
  )
}
