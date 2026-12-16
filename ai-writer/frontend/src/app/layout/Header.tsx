import { LogOut, Menu } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth/auth-context'

interface HeaderProps {
  onOpenMenu: () => void
  menuOpen: boolean
}

export function Header({ onOpenMenu, menuOpen }: HeaderProps) {
  const { t } = useTranslation()
  const { session, signOut } = useAuth()

  return (
    <header className="sticky top-0 z-30 flex h-16 print:hidden items-center gap-3 border-b bg-background/90 px-4 backdrop-blur md:px-8">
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
      <div className="ms-auto flex items-center gap-3">
        <LanguageSwitcher />
        {session ? (
          <>
            <span
              className="hidden max-w-48 truncate text-sm text-muted-foreground md:inline"
              dir="ltr"
            >
              {session.email}
            </span>
            <Button
              variant="outline"
              size="sm"
              aria-label={t('auth.signOut')}
              onClick={() => void signOut()}
            >
              <LogOut aria-hidden="true" className="rtl:-scale-x-100" />
              <span className="hidden sm:inline">{t('auth.signOut')}</span>
            </Button>
          </>
        ) : null}
      </div>
    </header>
  )
}
