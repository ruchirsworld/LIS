// Daily progress report figures: India dates, quantities done to date, progress against scope and manpower.

export const DPR_UNITS = ['nos', 'sqm', 'rmt', 'cum', 'kg', 'bags', 'trips', 'hrs', 'ltr', 'lot'] as const

/** The manpower rows of a report. These are the names the database stores; TRADE_LABEL is what people read. */
export const DPR_TRADES = ['Site Supervisor', 'Skilled Labour', 'Unskilled Labour', 'Others'] as const

export const TRADE_LABEL: Record<(typeof DPR_TRADES)[number], string> = {
  'Site Supervisor': 'Site Supervisor',
  'Skilled Labour': 'Skilled Labour / Gardener',
  'Unskilled Labour': 'Unskilled / Helper',
  Others: 'Others',
}

// Names a report could be saved with before there were four rows, and the row each is counted in.
const EARLIER_TRADES: Record<string, (typeof DPR_TRADES)[number]> = { 'Mali / Gardener': 'Skilled Labour', Helper: 'Unskilled Labour' }

/** The row a stored trade is counted in. Any name without its own row is one of the Others. */
export function tradeRow(stored: string): (typeof DPR_TRADES)[number] {
  return DPR_TRADES.find((t) => t === stored) ?? EARLIER_TRADES[stored] ?? 'Others'
}

/** How many days before today a supervisor can still add or change a report. The database enforces the same. */
export const SUPERVISOR_BACKDATE_DAYS = 2

/** Today in India, as YYYY-MM-DD. The UTC date is still yesterday there until 5:30 in the morning. */
export function indiaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Whether a report of this date may be added or changed: never in the future; a supervisor only today and two days back. */
export function canEditDate(role: string | undefined, date: string, today: string): boolean {
  if (!role || date > today) return false
  return role !== 'supervisor' || date >= addDays(today, -SUPERVISOR_BACKDATE_DAYS)
}

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000

export interface ReportRef {
  id: string
  report_date: string
}

export interface EntryRef {
  report_id: string
  work_item_id: string
  quantity: number
}

export interface ItemRef {
  id: string
  total_scope: number | null
  archived_at: string | null
}

/**
 * Quantity done per work item. `upTo` counts reports dated on or before that day. `excludeReportId` leaves one report out,
 * so that while a report is being edited its own saved quantity is not counted as done before it.
 */
export function cumulativeByItem(
  reports: ReportRef[],
  entries: EntryRef[],
  { upTo, excludeReportId }: { upTo?: string; excludeReportId?: string } = {}
): Map<string, number> {
  const counted = new Set(reports.filter((r) => r.id !== excludeReportId && (!upTo || r.report_date <= upTo)).map((r) => r.id))
  const out = new Map<string, number>()
  for (const e of entries) {
    if (!counted.has(e.report_id)) continue
    out.set(e.work_item_id, round3((out.get(e.work_item_id) ?? 0) + Number(e.quantity || 0)))
  }
  return out
}

export interface ItemProgress {
  done: number
  scope: number | null
  /** Per cent of the scope done, not capped. Null when the item has no scope. */
  pct: number | null
  balance: number | null
  over: boolean
}

export function itemProgress(scope: number | null, done: number): ItemProgress {
  const s = Number(scope || 0)
  if (s <= 0) return { done, scope: null, pct: null, balance: null, over: false }
  return { done, scope: s, pct: (done / s) * 100, balance: round3(s - done), over: done > s + 0.0005 }
}

/** The simple average of the items' percentages, each held to 100, over active items that have a scope. Null when there are none. */
export function overallPct(items: ItemRef[], done: Map<string, number>): number | null {
  const pcts = items
    .filter((i) => !i.archived_at)
    .map((i) => itemProgress(i.total_scope, done.get(i.id) ?? 0).pct)
    .filter((p): p is number => p !== null)
    .map((p) => Math.min(100, p))
  return pcts.length ? pcts.reduce((s, p) => s + p, 0) / pcts.length : null
}

export interface ManpowerRef {
  report_id: string
  head_count: number
}

/** Heads per report. */
export function manpowerByReport(rows: ManpowerRef[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of rows) out.set(r.report_id, (out.get(r.report_id) ?? 0) + Number(r.head_count || 0))
  return out
}

/** Every head on every report, added up. */
export function manDays(reports: ReportRef[], rows: ManpowerRef[]): number {
  const by = manpowerByReport(rows)
  return reports.reduce((s, r) => s + (by.get(r.id) ?? 0), 0)
}

/** Manpower on the latest `count` reports, oldest of them first. */
export function manpowerTrend(reports: ReportRef[], rows: ManpowerRef[], count = 14): { date: string; total: number }[] {
  const by = manpowerByReport(rows)
  return [...reports]
    .sort((a, b) => a.report_date.localeCompare(b.report_date))
    .slice(-count)
    .map((r) => ({ date: r.report_date, total: by.get(r.id) ?? 0 }))
}

/** The order projects are shown in on the daily reports page. */
const STATUS_GROUPS = [
  { status: 'active', label: 'Active' },
  { status: 'inactive', label: 'Inactive' },
  { status: 'completed', label: 'Completed' },
  { status: 'closed', label: 'Closed' },
]

/** Projects under their status, in that order; a status with no project is left out. The order within a status is kept. */
export function groupByStatus<T extends { status: string }>(projects: T[]): { status: string; label: string; projects: T[] }[] {
  return STATUS_GROUPS.map((g) => ({ ...g, projects: projects.filter((p) => p.status === g.status) })).filter((g) => g.projects.length > 0)
}
