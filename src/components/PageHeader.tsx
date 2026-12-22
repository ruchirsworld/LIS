import { createContext } from 'react'
import { ChevronRight } from 'lucide-react'
import type { TabId } from '../lib/nav'
import { usePageTitle } from './usePageTitle'

/** True inside the app shell, which draws the page title itself, so a page's own ModuleHeader shows only its controls. */
export const ShellTitleContext = createContext(false)

/** The top of every page: breadcrumbs, the page title, and the module's sub-tabs. The same on every page.
 * On a phone only the sub-tabs show here; the title sits in the top row. */
export function PageHeader({ active, onChange }: { active: TabId; onChange: (tab: TabId) => void }) {
  const { mod, subLabel, moduleLabel, named, title } = usePageTitle(active)

  if (!mod) {
    return (
      <header className="page-head">
        <h1 className="page-title">{title}</h1>
      </header>
    )
  }

  const hasTabs = mod.tabs.length > 1

  return (
    <header className="page-head">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <span>{moduleLabel}</span>
        {named && (
          <>
            <ChevronRight size={14} aria-hidden="true" />
            <span aria-current="page">{subLabel(active)}</span>
          </>
        )}
      </nav>
      <h1 className="page-title">{title}</h1>
      {hasTabs && (
        <div className="subtabs" role="tablist" aria-label={`${moduleLabel} sections`}>
          {mod.tabs.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === active}
              className={id === active ? 'subtab active' : 'subtab'}
              onClick={() => onChange(id)}
            >
              {subLabel(id)}
            </button>
          ))}
        </div>
      )}
    </header>
  )
}
