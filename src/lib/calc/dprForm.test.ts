import { describe, expect, it } from 'vitest'
import { buildDprPayload, crewOnSite, emptyDprForm, formFromReport, lastManpower, manpowerTotals, manpowerGrid } from './dprForm'
import type { DprReportFull } from '../../types/dpr'

const target = { project_id: 'p', report_date: '2026-12-22' }
const names = new Map([['turf', 'Turfing']])
const form = () => emptyDprForm('Ramesh')

describe('live manpower total', () => {
  it('adds own and agency across trades, ignoring blanks and bad entries', () => {
    const grid = { Others: { own: '2', agency: '3' }, 'Unskilled Labour': { own: '', agency: '-4' }, 'Skilled Labour': { own: 'x', agency: '1' } }
    expect(manpowerTotals(grid)).toEqual({ own: 2, agency: 4, total: 6 })
  })
})

describe('saving', () => {
  it('leaves out zeros, blanks and empty rows', () => {
    const f = { ...form(), manpower: { Others: { own: '2', agency: '0' } }, work: { turf: '', other: '0' }, materials: [{ name: '', quantity: '', unit: 'bags' }], machinery: [{ name: '', units: '', hours: '' }] }
    const { payload } = buildDprPayload(f, target, names)
    expect(payload).toMatchObject({ manpower: [{ trade: 'Others', source: 'own', head_count: 2 }], work: [], materials: [], machinery: [] })
    expect(payload).not.toHaveProperty('id')
  })

  it('sends the report being edited and when it was last seen', () => {
    const { payload } = buildDprPayload(form(), { ...target, id: 'r', updated_at: 'then' }, names)
    expect(payload).toMatchObject({ id: 'r', updated_at: 'then' })
  })

  it('says what is wrong', () => {
    const bad = (f: Partial<ReturnType<typeof form>>) => buildDprPayload({ ...form(), ...f }, target, names).error
    expect(bad({ prepared_by: ' ' })).toMatch(/prepared/)
    expect(bad({ manpower: { Others: { own: '1.5', agency: '' } } })).toMatch(/whole number/)
    expect(bad({ work: { turf: '-1' } })).toMatch(/Turfing/)
    expect(bad({ materials: [{ name: 'Cement', quantity: '', unit: 'bags' }] })).toMatch(/Cement/)
    expect(bad({ machinery: [{ name: 'Mixer', units: '0', hours: '' }] })).toMatch(/Mixer/)
    expect(bad({ incident: true, incident_note: '' })).toMatch(/incident/i)
  })
})

describe('opening a saved report', () => {
  it('fills the form and saves back the same', () => {
    const report = {
      id: 'r', project_id: 'p', report_date: '2026-12-22', prepared_by: 'Ramesh', weather: 'Rain', start_time: '09:00:00', end_time: null,
      other_work: null, hindrances: null, toolbox_talk: true, incident: false, incident_note: null, plan_tomorrow: null, remarks: null,
      dpr_manpower: [{ trade: 'Others', source: 'agency', head_count: 3 }],
      dpr_work_entries: [{ work_item_id: 'turf', quantity: 12.5 }],
      dpr_materials: [{ name: 'Soil', quantity: 2, unit: 'trips', sort_order: 2 }, { name: 'Cement', quantity: 5, unit: 'bags', sort_order: 1 }],
      dpr_machinery: [{ name: 'Mixer', units: 1, hours: 0, sort_order: 1 }],
    } as unknown as DprReportFull
    const { payload } = buildDprPayload(formFromReport(report), target, names)
    expect(payload).toMatchObject({
      toolbox_talk: true,
      manpower: [{ trade: 'Others', source: 'agency', head_count: 3 }],
      work: [{ work_item_id: 'turf', quantity: 12.5 }],
      materials: [{ name: 'Cement', quantity: 5, unit: 'bags' }, { name: 'Soil', quantity: 2, unit: 'trips' }],
      machinery: [{ name: 'Mixer', units: 1, hours: 0 }],
    })
  })
})

describe('copy last report', () => {
  const reports = [{ id: 'a', report_date: '2026-12-18' }, { id: 'b', report_date: '2026-12-20' }, { id: 'c', report_date: '2026-12-21' }]
  const rows = [{ report_id: 'a', n: 1 }, { report_id: 'b', n: 2 }]

  it('takes the latest earlier report that has manpower', () => {
    expect(lastManpower(reports, rows, '2026-12-22')).toEqual({ date: '2026-12-20', rows: [{ report_id: 'b', n: 2 }] })
    expect(lastManpower(reports, rows, '2026-12-20')?.date).toBe('2026-12-18')
    expect(lastManpower(reports, rows, '2026-12-18')).toBeNull()
  })
})

describe('crew LIS shows on a site', () => {
  it('counts default and reassigned staff, not the absent', () => {
    const staff = [
      { id: '1', default_project_id: 'p', start_date: '2026-01-01' },
      { id: '2', default_project_id: 'p', start_date: '2026-01-01' },
      { id: '3', default_project_id: 'q', start_date: '2026-01-01' },
    ]
    const attendance = [{ staff_id: '2', date: '2026-12-22', day_type: 'absent' }]
    const moves = [{ staff_id: '3', date: '2026-12-22', project_id: 'p' }]
    expect(crewOnSite(staff, 'p', '2026-12-22', '2026-12-22', attendance, moves, new Set())).toBe(2)
  })
})

describe('earlier trade names', () => {
  it('are added into the four rows, so nothing saved is lost', () => {
    expect(
      manpowerGrid([
        { trade: 'Skilled Labour', source: 'own', head_count: 2 },
        { trade: 'Mali / Gardener', source: 'own', head_count: 3 },
        { trade: 'Helper', source: 'agency', head_count: 1 },
        { trade: 'Mason', source: 'agency', head_count: 4 },
        { trade: 'Plumber', source: 'agency', head_count: 1 },
      ])
    ).toEqual({ 'Skilled Labour': { own: '5', agency: '' }, 'Unskilled Labour': { own: '', agency: '1' }, Others: { own: '', agency: '5' } })
  })
})
