import { describe, expect, it } from 'vitest'
import { pdfSafe, projectSections, reportSections, summariseReport, whatsappText } from './dprReport'
import type { DprReport, DprReportFull, DprWorkItem } from '../../types/dpr'

const items = [
  { id: 'turf', name: 'Turfing', unit: 'sqm', total_scope: 100, archived_at: null },
  { id: 'trees', name: 'Trees', unit: 'nos', total_scope: 10, archived_at: null },
] as unknown as DprWorkItem[]
const report = (id: string, date: string, more: object = {}) => ({ id, report_date: date, prepared_by: 'Ramesh', ...more }) as unknown as DprReport
const reports = [report('r1', '2026-12-01'), report('r2', '2026-12-02'), report('r3', '2026-12-03')]
const entries = [
  { report_id: 'r1', work_item_id: 'turf', quantity: 30 },
  { report_id: 'r2', work_item_id: 'turf', quantity: 20 },
  { report_id: 'r3', work_item_id: 'turf', quantity: 40 },
]
const manpower = [
  { report_id: 'r1', source: 'own', head_count: 4 },
  { report_id: 'r2', source: 'agency', head_count: 3 },
  { report_id: 'r3', source: 'own', head_count: 9 },
]
const second = {
  ...reports[1],
  weather: 'Rain',
  start_time: '09:00:00',
  end_time: '17:00:00',
  toolbox_talk: true,
  incident: false,
  hindrances: 'No water',
  dpr_manpower: [{ trade: 'Mason', source: 'agency', head_count: 3 }],
  dpr_work_entries: [{ work_item_id: 'turf', quantity: 20 }],
  dpr_materials: [{ name: 'Cement', quantity: 5, unit: 'bags', sort_order: 1 }],
  dpr_machinery: [{ name: 'Mixer', units: 1, hours: 4, sort_order: 1 }],
  dpr_photos: [],
} as unknown as DprReportFull

const summary = summariseReport(second, items, reports, entries, manpower)

describe('totals up to a report', () => {
  it('counts this day and earlier, not later ones', () => {
    expect(summary.work).toEqual([{ id: 'turf', name: 'Turfing', unit: 'sqm', today: 20, toDate: 50, scope: 100, pct: 50, balance: 50, over: false }])
    expect(summary.overall).toBe(25)
    expect(summary.manDays).toBe(7)
    expect(summary).toMatchObject({ own: 0, agency: 3, total: 3 })
  })
})

describe('WhatsApp message', () => {
  it('carries only the date, manpower, work done, materials and machinery', () => {
    const full = { ...second, contractor_name: 'Verma Labour', other_work: 'Edging', remarks: 'Client visit', incident: true, incident_note: 'Cut finger' } as DprReportFull
    expect(whatsappText(full, summariseReport(full, items, reports, entries, manpower))).toBe(
      [
        '*Date:* 02 Dec 2026',
        '',
        '*Manpower: 3* (own 0, agency 3)',
        'Contractor: Verma Labour',
        '- Others: 3',
        '',
        '*Work done*',
        '- Turfing: 20 sqm',
        '- Edging',
        '',
        '*Materials*',
        '- Cement: 5 bags',
        '',
        '*Machinery*',
        '- Mixer x1 (4 h)',
      ].join('\n')
    )
  })

  it('leaves out what was not filled in', () => {
    const bare = { ...second, dpr_work_entries: [], dpr_materials: [], dpr_machinery: [] } as DprReportFull
    const text = whatsappText(bare, summariseReport(bare, items, reports, [], manpower))
    expect(text).not.toContain('Work done')
    expect(text).not.toContain('Materials')
    expect(text).not.toContain('Contractor')
  })
})

describe('export rows', () => {
  it('lists the reports oldest first with their work', () => {
    const [, work, daily, byDate] = projectSections(items, [...reports].reverse(), entries, manpower)
    expect(work.rows[0]).toEqual(['Turfing', 'sqm', 100, 90, 90, 10])
    expect(daily.rows.map((r) => [r[0], r[4], r[5]])).toEqual([
      ['01 Dec 2026', 4, 'Turfing 30 sqm'],
      ['02 Dec 2026', 3, 'Turfing 20 sqm'],
      ['03 Dec 2026', 9, 'Turfing 40 sqm'],
    ])
    expect(byDate.rows).toHaveLength(3)
  })

  it('totals the manpower of one day', () => {
    const manpowerSection = reportSections(second, summary).find((s) => s.title === 'Manpower')!
    expect(manpowerSection.rows.at(-1)).toEqual(['Total', 0, 3, 3])
  })

  it('keeps to characters the PDF font has', () => {
    expect(pdfSafe(1234.5)).toBe('1,234.5')
    expect(pdfSafe('Mixer × 2 · 30° पानी नहीं')).toBe('Mixer x 2 - 30 deg [Hindi text]')
  })
})
