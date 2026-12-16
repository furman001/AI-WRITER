import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Header } from './Header'
import { Sidebar } from './Sidebar'

/**
 * Application frame: fixed sidebar on large screens, slide-in drawer on small screens.
 * Only logical CSS properties (start/end, ms/me, ps/pe) are used, so the whole frame mirrors
 * automatically when <html dir="rtl">.
 */
export function AppShell() {
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    if (!menuOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [menuOpen])

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:start-4 focus:top-4"
      >
        {t('common.skipToContent')}
      </a>

      <aside
        data-testid="desktop-sidebar"
        className="sticky top-0 hidden h-dvh w-64 shrink-0 border-e bg-sidebar lg:block print:hidden"
      >
        <Sidebar />
      </aside>

      {menuOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label={t('common.closeMenu')}
            className="absolute inset-0 bg-black/50"
            onClick={() => setMenuOpen(false)}
          />
          <aside
            data-testid="mobile-drawer"
            className="absolute inset-y-0 start-0 w-72 max-w-[85vw] border-e bg-sidebar shadow-xl"
          >
            <Button
              variant="ghost"
              size="icon"
              className="absolute end-2 top-3"
              aria-label={t('common.closeMenu')}
              onClick={() => setMenuOpen(false)}
            >
              <X aria-hidden="true" />
            </Button>
            <Sidebar onNavigate={() => setMenuOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <Header menuOpen={menuOpen} onOpenMenu={() => setMenuOpen(true)} />
        <main id="main-content" className="flex-1 p-4 md:p-8">
          <div className="mx-auto w-full max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
