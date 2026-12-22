import { SUPERVISOR_MODULE_LABEL, TABS, moduleOfTab, subTabLabel, type TabId } from '../lib/nav'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'

/** What a page is called, and its place in the menu. The page header and the phone's top row both show it. */
export function usePageTitle(active: TabId) {
  const { profile } = useAuth()
  const t = useT()
  const isSupervisor = profile?.role === 'supervisor'
  const mod = moduleOfTab(active, profile?.role)
  const subLabel = (id: TabId) => (isSupervisor && id === 'expenses' ? t('Claims & Advances') : t(subTabLabel(id)))

  // The Dashboard belongs to no module: just its title.
  if (!mod) return { mod, subLabel, moduleLabel: '', named: false, title: t(TABS.find((x) => x.id === active)?.label ?? '') }

  const moduleLabel = t(isSupervisor ? SUPERVISOR_MODULE_LABEL[mod.id] ?? mod.label : mod.label)
  // A page reached another way (Approvals, from the bell) is named on its own, under its place in the menu.
  const named = mod.tabs.length > 1 || !mod.tabs.includes(active)
  return { mod, subLabel, moduleLabel, named, title: named ? subLabel(active) : moduleLabel }
}
