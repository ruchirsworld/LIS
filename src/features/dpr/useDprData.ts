import { useProjects } from '../../lib/queries/masters'
import { useSupervisorProjects } from '../../lib/queries/admin'
import { useAuth } from '../../lib/auth'
import { isDprMissing, useDprManpower, useDprReports, useDprWorkEntries, useDprWorkItems } from '../../lib/queries/dpr'

/** Everything the daily report screens read, with the projects this person may report on. */
export function useDprData() {
  const { profile } = useAuth()
  const isSupervisor = profile?.role === 'supervisor'
  const projects = useProjects()
  const links = useSupervisorProjects(isSupervisor ? profile?.id ?? '' : '')
  const items = useDprWorkItems()
  const reports = useDprReports()
  const manpower = useDprManpower()
  const entries = useDprWorkEntries()

  // A supervisor can also see projects they once filed an expense on; reports are for linked projects only.
  const linked = new Set((links.data ?? []).map((l) => l.project_id))
  const mine = (projects.data ?? []).filter((p) => !isSupervisor || linked.has(p.id))

  const failed = [items.error, reports.error, manpower.error, entries.error].find(Boolean)
  return {
    projects: mine,
    items: items.data ?? [],
    reports: reports.data ?? [],
    manpower: manpower.data ?? [],
    entries: entries.data ?? [],
    canManage: profile?.role === 'admin' || profile?.role === 'cxo',
    loading: !failed && (!projects.data || (isSupervisor && !links.data) || !items.data || !reports.data || !manpower.data || !entries.data),
    notSetUp: isDprMissing(failed),
    error: failed,
  }
}

export type DprData = ReturnType<typeof useDprData>
export type DprProject = DprData['projects'][number]
