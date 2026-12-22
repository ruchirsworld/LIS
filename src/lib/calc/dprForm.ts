// What the daily report form holds, how it is filled from a saved report, and what is sent to save_dpr.
import { DPR_TRADES, TRADE_LABEL, tradeRow } from './dpr'
import { resolveStaffSite, type SiteAssignmentException, type SiteAssignmentStaff } from './siteAssignment'
import type { DprPayload, DprReportFull } from '../../types/dpr'

export type ManpowerSource = 'own' | 'agency'

export interface DprForm {
  prepared_by: string
  weather: string
  /** Counts as typed, by trade. */
  manpower: Record<string, { own: string; agency: string }>
  /** Quantity done today as typed, by work item. */
  work: Record<string, string>
  other_work: string
  materials: { name: string; quantity: string; unit: string }[]
  machinery: { name: string; units: string; hours: string }[]
  hindrances: string
  toolbox_talk: boolean
  incident: boolean
  incident_note: string
  plan_tomorrow: string
  remarks: string
  contractor_vendor_id: string
  contractor_name: string
}

export function emptyDprForm(preparedBy: string): DprForm {
  return {
    prepared_by: preparedBy,
    weather: '',
    manpower: {},
    work: {},
    other_work: '',
    materials: [],
    machinery: [],
    hindrances: '',
    toolbox_talk: false,
    incident: false,
    incident_note: '',
    plan_tomorrow: '',
    remarks: '',
    contractor_vendor_id: '',
    contractor_name: '',
  }
}

export function manpowerGrid(rows: { trade: string; source: ManpowerSource; head_count: number }[]): DprForm['manpower'] {
  const grid: DprForm['manpower'] = {}
  for (const r of rows) {
    const row = (grid[tradeRow(r.trade)] ??= { own: '', agency: '' })
    row[r.source] = String(Number(row[r.source]) + r.head_count)
  }
  return grid
}

export function formFromReport(r: DprReportFull): DprForm {
  const bySort = <T extends { sort_order: number }>(rows: T[]) => [...rows].sort((a, b) => a.sort_order - b.sort_order)
  return {
    prepared_by: r.prepared_by,
    weather: r.weather ?? '',
    manpower: manpowerGrid(r.dpr_manpower),
    work: Object.fromEntries(r.dpr_work_entries.map((e) => [e.work_item_id, String(Number(e.quantity))])),
    other_work: r.other_work ?? '',
    materials: bySort(r.dpr_materials).map((m) => ({ name: m.name, quantity: String(Number(m.quantity)), unit: m.unit })),
    machinery: bySort(r.dpr_machinery).map((m) => ({ name: m.name, units: String(m.units), hours: Number(m.hours) ? String(Number(m.hours)) : '' })),
    hindrances: r.hindrances ?? '',
    toolbox_talk: r.toolbox_talk,
    incident: r.incident,
    incident_note: r.incident_note ?? '',
    plan_tomorrow: r.plan_tomorrow ?? '',
    remarks: r.remarks ?? '',
    contractor_vendor_id: r.contractor_vendor_id ?? '',
    contractor_name: r.contractor_name ?? '',
  }
}

/** A typed number that can be counted: blank or unreadable is zero, and so is anything negative. */
export function typedNumber(text: string): number {
  const n = Number(text)
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function manpowerTotals(grid: DprForm['manpower']): { own: number; agency: number; total: number } {
  const sum = (source: ManpowerSource) => DPR_TRADES.reduce((s, t) => s + Math.floor(typedNumber(grid[t]?.[source] ?? '')), 0)
  const own = sum('own')
  const agency = sum('agency')
  return { own, agency, total: own + agency }
}

const blank = (s: string) => s.trim() === ''
const isAmount = (s: string, max: number) => Number.isFinite(Number(s)) && Number(s) >= 0 && Number(s) <= max
const isWhole = (s: string, max: number) => isAmount(s, max) && Number.isInteger(Number(s))

/** The report as save_dpr takes it, or the first thing that needs putting right. */
export function buildDprPayload(
  form: DprForm,
  target: { id?: string; updated_at?: string | null; project_id: string; report_date: string },
  itemNames: Map<string, string>
): { payload: DprPayload; error?: undefined } | { payload?: undefined; error: string } {
  if (blank(form.prepared_by)) return { error: 'Enter who prepared the report.' }

  const manpower: DprPayload['manpower'] = []
  for (const trade of DPR_TRADES) {
    for (const source of ['own', 'agency'] as const) {
      const text = form.manpower[trade]?.[source] ?? ''
      if (blank(text)) continue
      if (!isWhole(text, 10000)) return { error: `${TRADE_LABEL[trade]}: the ${source} count must be a whole number.` }
      if (Number(text) > 0) manpower.push({ trade, source, head_count: Number(text) })
    }
  }

  const work: DprPayload['work'] = []
  for (const [itemId, text] of Object.entries(form.work)) {
    if (blank(text)) continue
    if (!isAmount(text, 1e10)) return { error: `${itemNames.get(itemId) ?? 'Work done'}: enter the quantity as a number, zero or more.` }
    if (Number(text) > 0) work.push({ work_item_id: itemId, quantity: Number(text) })
  }

  const materials: DprPayload['materials'] = []
  for (const m of form.materials) {
    if (blank(m.name) && blank(m.quantity)) continue
    if (blank(m.name)) return { error: 'Materials: enter the name for every quantity.' }
    if (blank(m.quantity) || !isAmount(m.quantity, 1e10)) return { error: `Materials: enter the quantity of ${m.name.trim()}.` }
    materials.push({ name: m.name.trim(), quantity: Number(m.quantity), unit: m.unit })
  }

  const machinery: DprPayload['machinery'] = []
  for (const m of form.machinery) {
    if (blank(m.name) && blank(m.units) && blank(m.hours)) continue
    if (blank(m.name)) return { error: 'Machinery: enter the name of each machine.' }
    if (!isWhole(m.units, 10000) || Number(m.units) < 1) return { error: `Machinery: enter how many ${m.name.trim()} were on site.` }
    if (!blank(m.hours) && !isAmount(m.hours, 9999)) return { error: `Machinery: the hours for ${m.name.trim()} must be a number.` }
    machinery.push({ name: m.name.trim(), units: Number(m.units), hours: blank(m.hours) ? 0 : Number(m.hours) })
  }

  if (form.incident && blank(form.incident_note)) return { error: 'Describe the incident.' }

  return {
    payload: {
      ...(target.id ? { id: target.id, updated_at: target.updated_at ?? undefined } : {}),
      project_id: target.project_id,
      report_date: target.report_date,
      prepared_by: form.prepared_by.trim(),
      weather: form.weather,
      other_work: form.other_work,
      hindrances: form.hindrances,
      toolbox_talk: form.toolbox_talk,
      incident: form.incident,
      incident_note: form.incident ? form.incident_note : '',
      plan_tomorrow: form.plan_tomorrow,
      remarks: form.remarks,
      contractor_vendor_id: form.contractor_vendor_id,
      contractor_name: form.contractor_name,
      manpower,
      work,
      materials,
      machinery,
    },
  }
}

/** The manpower of the latest earlier report that has any: what "Copy last report's manpower" brings in. */
export function lastManpower<R extends { id: string; report_date: string }, M extends { report_id: string }>(
  reports: R[],
  rows: M[],
  before: string
): { date: string; rows: M[] } | null {
  const earlier = reports.filter((r) => r.report_date < before).sort((a, b) => b.report_date.localeCompare(a.report_date))
  for (const r of earlier) {
    const own = rows.filter((m) => m.report_id === r.id)
    if (own.length) return { date: r.report_date, rows: own }
  }
  return null
}

/** How many of the staff LIS places on this project that day, by the same rule as the Team Calendar. */
export function crewOnSite(
  staff: SiteAssignmentStaff[],
  projectId: string,
  date: string,
  today: string,
  attendance: (SiteAssignmentException & { staff_id: string })[],
  assignments: { staff_id: string; date: string; project_id: string }[],
  holidayDates: Set<string>
): number {
  const exceptions = new Map(attendance.map((a) => [`${a.staff_id}:${a.date}`, a]))
  const overrides = new Map(assignments.map((a) => [`${a.staff_id}:${a.date}`, a.project_id]))
  return staff.filter((s) => resolveStaffSite(s, date, today, exceptions, overrides, holidayDates) === projectId).length
}
