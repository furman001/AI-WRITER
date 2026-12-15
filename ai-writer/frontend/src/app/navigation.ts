import { FileText, FolderOpen, LayoutDashboard, PenLine, Search, Settings } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface NavItem {
  key: 'dashboard' | 'documents' | 'writing' | 'research' | 'files' | 'settings'
  icon: LucideIcon
  /** Route path. Items without one are planned features shown as disabled. */
  to?: string
}

export const NAV_ITEMS: readonly NavItem[] = [
  { key: 'dashboard', icon: LayoutDashboard, to: '/' },
  { key: 'documents', icon: FileText, to: '/documents' },
  { key: 'writing', icon: PenLine },
  { key: 'research', icon: Search },
  { key: 'files', icon: FolderOpen, to: '/files' },
  { key: 'settings', icon: Settings, to: '/settings' },
]
