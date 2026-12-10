import { PenLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { NavLink } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { NAV_ITEMS } from '../navigation'

interface SidebarProps {
  /** Called after a link is chosen (closes the mobile drawer). */
  onNavigate?: () => void
}

const itemClass = 'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium'

export function Sidebar({ onNavigate }: SidebarProps) {
  const { t } = useTranslation()

  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <div className="flex items-center gap-3 px-2 pt-1">
        <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <PenLine aria-hidden="true" className="size-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate leading-tight font-semibold">{t('app.name')}</p>
          <p className="truncate text-xs text-muted-foreground">{t('app.tagline')}</p>
        </div>
      </div>

      <nav aria-label={t('nav.primary')}>
        <ul className="space-y-1">
          {NAV_ITEMS.map(({ key, icon: Icon, to }) => (
            <li key={key}>
              {to ? (
                <NavLink
                  to={to}
                  end={to === '/'}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      itemClass,
                      'outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      isActive
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                    )
                  }
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {t(`nav.${key}`)}
                </NavLink>
              ) : (
                <span aria-disabled="true" className={cn(itemClass, 'text-muted-foreground/60')}>
                  <Icon aria-hidden="true" className="size-4" />
                  {t(`nav.${key}`)}
                  <Badge variant="secondary" className="ms-auto">
                    {t('common.soon')}
                  </Badge>
                </span>
              )}
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
