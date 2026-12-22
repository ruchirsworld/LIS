import { ClipboardList } from 'lucide-react'
import { footerItems, moduleOfTab, type TabId } from '../lib/nav'
import { landingTab } from '../lib/moduleMemory'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { usePendingApprovalsCount } from '../lib/queries/approvals'
import { MODULE_ICON } from './moduleIcons'
import './MobileFooter.css'

export function MobileFooter({ active, onChange }: { active: TabId; onChange: (tab: TabId) => void }) {
  const { profile } = useAuth()
  const canApprove = profile?.role === 'admin' || profile?.role === 'cxo'
  const pendingApprovalsCount = usePendingApprovalsCount(canApprove)
  const t = useT()
  const items = footerItems(profile?.role)
  const current = moduleOfTab(active, profile?.role)

  return (
    <nav className="mobile-footer" aria-label="Quick access">
      {items.map((m) => {
        const Icon = m.tab === 'dpr' ? ClipboardList : MODULE_ICON[m.module]
        // DSR is one page inside Projects, so only that page lights it. The others stand for their whole module.
        const isActive = m.tab === 'dpr' ? active === 'dpr' : current?.id === m.module
        const badge = m.module === 'expenses' && canApprove ? pendingApprovalsCount : 0
        return (
          <button
            key={m.label}
            type="button"
            className={isActive ? 'mobile-footer-item active' : 'mobile-footer-item'}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onChange(m.tab ?? landingTab(profile?.id, m.module, profile?.role))}
          >
            <span className="mobile-footer-icon" aria-hidden="true">
              <Icon size={24} strokeWidth={1.75} />
              {badge > 0 && <span className="mobile-footer-badge">{badge}</span>}
            </span>
            <span className="mobile-footer-label">{t(m.label)}</span>
          </button>
        )
      })}
    </nav>
  )
}
