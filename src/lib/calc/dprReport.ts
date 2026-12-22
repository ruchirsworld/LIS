// One report with its totals up to that day, the WhatsApp message, and the rows of the PDF and Excel files.
import { DPR_TRADES, cumulativeByItem, itemProgress, manDays, manpowerByReport, overallPct } from './dpr'
import { fmtDate } from './format'
import type { ExportSection } from '../export/report'
import type { DprReport, DprReportFull, DprWorkItem } from '../../types/dpr'

type Entry = { report_id: string; work_item_id: string; quantity: number }
type Heads = { report_id: string; source: string; head_count: number }

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000
export const qtyText = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 })

export interface WorkRow {
  id: string
  name: string
  unit: string
  today: number
  toDate: number
  scope: number | null
  pct: number | null
  balance: number | null
  over: boolean
}

/** A report and where the work stood at the end of its day. `items`, `reports`, `entries` and `manpower` are the project's. */
export function summariseReport(report: DprReportFull, items: DprWorkItem[], reports: DprReport[], entries: Entry[], manpower: Heads[]) {
  // The report's own figures come from the report itself; everything before it from the other reports up to its date.
  const before = cumulativeByItem(reports, entries, { upTo: report.report_date, excludeReportId: report.id })
  const today = new Map(report.dpr_work_entries.map((e) => [e.work_item_id, Number(e.quantity)]))
  const toDate = new Map(before)
  for (const [id, q] of today) toDate.set(id, round3((toDate.get(id) ?? 0) + q))

  const work: WorkRow[] = items
    .filter((i) => today.has(i.id) || (toDate.get(i.id) ?? 0) > 0)
    .map((i) => {
      const p = itemProgress(i.total_scope, toDate.get(i.id) ?? 0)
      return { id: i.id, name: i.name, unit: i.unit, today: today.get(i.id) ?? 0, toDate: p.done, scope: p.scope, pct: p.pct, balance: p.balance, over: p.over }
    })

  const trades = DPR_TRADES.map((trade) => {
    const of = (source: string) => report.dpr_manpower.filter((m) => m.trade === trade && m.source === source).reduce((s, m) => s + m.head_count, 0)
    const own = of('own')
    const agency = of('agency')
    return { trade, own, agency, total: own + agency }
  }).filter((t) => t.total > 0)
  const own = trades.reduce((s, t) => s + t.own, 0)
  const agency = trades.reduce((s, t) => s + t.agency, 0)

  const earlier = reports.filter((r) => r.id !== report.id && r.report_date <= report.report_date)
  const bySort = <T extends { sort_order: number }>(rows: T[]) => [...rows].sort((a, b) => a.sort_order - b.sort_order)

  return {
    work,
    overall: overallPct(items, toDate),
    trades,
    own,
    agency,
    total: own + agency,
    manDays: manDays(earlier, manpower) + own + agency,
    materials: bySort(report.dpr_materials),
    machinery: bySort(report.dpr_machinery),
  }
}

export type ReportSummary = ReturnType<typeof summariseReport>

const times = (r: DprReport) => (r.start_time || r.end_time ? `${r.start_time?.slice(0, 5) ?? '?'} to ${r.end_time?.slice(0, 5) ?? '?'}` : '')

/** The message for a WhatsApp group: *stars* make bold there. Empty parts are left out. */
export function whatsappText(projectName: string, r: DprReportFull, s: ReportSummary, photoCount: number): string {
  const lines: string[] = [`*Daily Progress Report*`, `*${projectName}* - ${fmtDate(r.report_date)}`]
  lines.push([`Prepared by: ${r.prepared_by}`, r.weather ? `Weather: ${r.weather}` : '', times(r)].filter(Boolean).join(' | '))

  lines.push('', `*Manpower: ${s.total}* (own ${s.own}, agency ${s.agency})`)
  if (s.trades.length) lines.push(s.trades.map((t) => `${t.trade} ${t.total}`).join(', '))

  const done = s.work.filter((w) => w.today > 0)
  if (done.length || r.other_work) {
    lines.push('', '*Work done today*')
    for (const w of done) {
      const total = w.scope !== null ? ` of ${qtyText(w.scope)}, ${Math.round(w.pct as number)}%` : ''
      lines.push(`- ${w.name}: ${qtyText(w.today)} ${w.unit} (to date ${qtyText(w.toDate)}${total})`)
    }
    if (r.other_work) lines.push(`Other: ${r.other_work}`)
  }
  if (s.overall !== null) lines.push(`Overall progress: ${Math.round(s.overall)}%`)

  if (s.materials.length) lines.push('', `*Materials:* ${s.materials.map((m) => `${m.name} ${qtyText(Number(m.quantity))} ${m.unit}`).join(', ')}`)
  if (s.machinery.length)
    lines.push('', `*Machinery:* ${s.machinery.map((m) => `${m.name} x${m.units}${Number(m.hours) ? ` (${qtyText(Number(m.hours))} h)` : ''}`).join(', ')}`)

  lines.push('')
  if (r.hindrances) lines.push(`*Hindrances:* ${r.hindrances}`)
  lines.push(`Toolbox talk: ${r.toolbox_talk ? 'Done' : 'Not done'}`)
  if (r.incident) lines.push(`*Incident:* ${r.incident_note ?? ''}`)
  if (r.plan_tomorrow) lines.push(`*Plan for tomorrow:* ${r.plan_tomorrow}`)
  if (r.remarks) lines.push(`*Remarks:* ${r.remarks}`)
  if (photoCount) lines.push(`Photos: ${photoCount}`)
  return lines.join('\n')
}

/** The PDF font has Latin letters and few symbols. Swap what it lacks, and say so where Hindi cannot be printed. */
export function pdfSafe(value: string | number): string {
  if (typeof value === 'number') return qtyText(value)
  return value
    .replace(/[\u0900-\u097F]+(?:\s+[\u0900-\u097F]+)*/g, '[Hindi text]')
    .replace(/×/g, 'x')
    .replace(/[·•]/g, '-')
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(/°/g, ' deg')
}

const section = (title: string, columns: string[], rows: (string | number)[][], numericColumns: number[] = []): ExportSection => ({
  title,
  columns,
  rows,
  numericColumns,
  pdfCell: pdfSafe,
})

/** One day's report, for its PDF. */
export function reportSections(r: DprReportFull, s: ReportSummary): ExportSection[] {
  const pct = (n: number | null) => (n === null ? '' : `${Math.round(n)}%`)
  const notes: (string | number)[][] = [
    ['Other work', r.other_work ?? '-'],
    ['Hindrances', r.hindrances ?? '-'],
    ['Toolbox talk', r.toolbox_talk ? 'Done' : 'Not done'],
    ['Incident', r.incident ? (r.incident_note ?? '') : 'None'],
    ['Plan for tomorrow', r.plan_tomorrow ?? '-'],
    ['Remarks / client instructions', r.remarks ?? '-'],
  ]
  return [
    section('Report', ['Detail', 'Value'], [
      ['Date', fmtDate(r.report_date)],
      ['Prepared by', r.prepared_by],
      ['Weather', r.weather ?? '-'],
      ['Time', times(r) || '-'],
      ['Overall progress to date', pct(s.overall) || '-'],
      ['Man-days to date', String(s.manDays)],
    ]),
    {
      ...section('Manpower', ['Trade', 'Own', 'Agency', 'Total'], [...s.trades.map((t) => [t.trade, t.own, t.agency, t.total]), ['Total', s.own, s.agency, s.total]], [1, 2, 3]),
      boldRows: [s.trades.length],
    },
    section(
      'Work done',
      ['Item', 'Unit', 'Today', 'To date', 'Total qty', '%', 'Balance'],
      s.work.map((w) => [w.name, w.unit, w.today, w.toDate, w.scope ?? '', pct(w.pct), w.balance ?? '']),
      [2, 3, 4, 5, 6]
    ),
    ...(s.materials.length ? [section('Materials', ['Material', 'Quantity', 'Unit'], s.materials.map((m) => [m.name, Number(m.quantity), m.unit]), [1])] : []),
    ...(s.machinery.length ? [section('Machinery', ['Machine', 'Number', 'Hours'], s.machinery.map((m) => [m.name, m.units, Number(m.hours)]), [1, 2])] : []),
    section('Site notes', ['Note', 'Details'], notes),
  ]
}

/** A project's progress and every report, for its PDF and Excel files. */
export function projectSections(items: DprWorkItem[], reports: DprReport[], entries: Entry[], manpower: Heads[]): ExportSection[] {
  const done = cumulativeByItem(reports, entries)
  const overall = overallPct(items, done)
  const heads = manpowerByReport(manpower)
  const bySource = (id: string, source: string) => manpower.filter((m) => m.report_id === id && m.source === source).reduce((s, m) => s + m.head_count, 0)
  const item = new Map(items.map((i) => [i.id, i]))
  const inOrder = [...reports].sort((a, b) => a.report_date.localeCompare(b.report_date))
  const workOf = (id: string) => entries.filter((e) => e.report_id === id && item.has(e.work_item_id))

  return [
    section('Summary', ['Detail', 'Value'], [
      ['Overall progress', overall !== null ? `${Math.round(overall)}%` : '-'],
      ['Man-days', manDays(reports, manpower)],
      ['Reports filed', reports.length],
    ]),
    section(
      'Work items',
      ['Item', 'Unit', 'Total qty', 'Done', '%', 'Balance'],
      items
        .filter((i) => !i.archived_at || (done.get(i.id) ?? 0) > 0)
        .map((i) => {
          const p = itemProgress(i.total_scope, done.get(i.id) ?? 0)
          return [i.archived_at ? `${i.name} (archived)` : i.name, i.unit, p.scope ?? '', p.done, p.pct !== null ? Math.round(p.pct) : '', p.balance ?? '']
        }),
      [2, 3, 4, 5]
    ),
    section(
      'Daily reports',
      ['Date', 'Prepared by', 'Own', 'Agency', 'Total', 'Work done', 'Hindrances', 'Incident'],
      inOrder.map((r) => [
        fmtDate(r.report_date),
        r.prepared_by,
        bySource(r.id, 'own'),
        bySource(r.id, 'agency'),
        heads.get(r.id) ?? 0,
        [...workOf(r.id).map((e) => `${item.get(e.work_item_id)!.name} ${qtyText(Number(e.quantity))} ${item.get(e.work_item_id)!.unit}`), r.other_work ?? ''].filter(Boolean).join('; '),
        r.hindrances ?? '',
        r.incident ? (r.incident_note ?? '') : '',
      ]),
      [2, 3, 4]
    ),
    section(
      'Quantities by date',
      ['Date', 'Item', 'Quantity', 'Unit'],
      inOrder.flatMap((r) => workOf(r.id).map((e) => [fmtDate(r.report_date), item.get(e.work_item_id)!.name, Number(e.quantity), item.get(e.work_item_id)!.unit])),
      [2]
    ),
  ]
}
