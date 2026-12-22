import { describe, expect, it } from 'vitest'
import { addDays, canEditDate, cumulativeByItem, groupByStatus, indiaToday, itemProgress, manDays, manpowerTrend, overallPct } from './dpr'

describe('India date', () => {
  it('is already the next day before 5:30 in the morning there', () => {
    expect(indiaToday(new Date('2026-12-21T18:29:00Z'))).toBe('2026-12-21')
    expect(indiaToday(new Date('2026-12-21T18:30:00Z'))).toBe('2026-12-22')
  })

  it('adds and takes away days across a month end', () => {
    expect(addDays('2026-03-01', -2)).toBe('2026-02-27')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
})

describe('who can change a report of a date', () => {
  it('lets a supervisor change today and the two days before only', () => {
    expect(canEditDate('supervisor', '2026-12-22', '2026-12-22')).toBe(true)
    expect(canEditDate('supervisor', '2026-12-20', '2026-12-22')).toBe(true)
    expect(canEditDate('supervisor', '2026-12-19', '2026-12-22')).toBe(false)
  })

  it('lets admin and CXO change any past date, and nobody a future one', () => {
    expect(canEditDate('cxo', '2026-01-01', '2026-12-22')).toBe(true)
    expect(canEditDate('admin', '2026-12-23', '2026-12-22')).toBe(false)
    expect(canEditDate(undefined, '2026-12-22', '2026-12-22')).toBe(false)
  })
})

const reports = [
  { id: 'r1', report_date: '2026-12-01' },
  { id: 'r2', report_date: '2026-12-02' },
  { id: 'r3', report_date: '2026-12-03' },
]
const entries = [
  { report_id: 'r1', work_item_id: 'turf', quantity: 30 },
  { report_id: 'r2', work_item_id: 'turf', quantity: 20.5 },
  { report_id: 'r3', work_item_id: 'turf', quantity: 10 },
  { report_id: 'r2', work_item_id: 'trees', quantity: 4 },
]

describe('quantity done', () => {
  it('adds up to a date', () => {
    expect(cumulativeByItem(reports, entries, { upTo: '2026-12-02' }).get('turf')).toBe(50.5)
    expect(cumulativeByItem(reports, entries).get('turf')).toBe(60.5)
  })

  it('leaves out the report being edited', () => {
    expect(cumulativeByItem(reports, entries, { upTo: '2026-12-02', excludeReportId: 'r2' }).get('turf')).toBe(30)
  })
})

describe('progress', () => {
  it('shows the balance and flags work over scope', () => {
    expect(itemProgress(100, 40)).toMatchObject({ pct: 40, balance: 60, over: false })
    expect(itemProgress(100, 120)).toMatchObject({ pct: 120, balance: -20, over: true })
    expect(itemProgress(null, 5)).toMatchObject({ pct: null, balance: null, over: false })
  })

  it('averages active items with a scope, each held to 100', () => {
    const items = [
      { id: 'a', total_scope: 100, archived_at: null },
      { id: 'b', total_scope: 10, archived_at: null },
      { id: 'c', total_scope: null, archived_at: null },
      { id: 'd', total_scope: 10, archived_at: '2026-12-01' },
    ]
    const done = new Map([['a', 50], ['b', 30], ['c', 7], ['d', 0]])
    expect(overallPct(items, done)).toBe(75)
    expect(overallPct([items[2]], done)).toBeNull()
  })
})

describe('manpower', () => {
  const rows = [
    { report_id: 'r1', head_count: 4 },
    { report_id: 'r1', head_count: 2 },
    { report_id: 'r3', head_count: 5 },
  ]

  it('counts man-days across reports', () => {
    expect(manDays(reports, rows)).toBe(11)
  })

  it('gives the latest reports in date order', () => {
    expect(manpowerTrend([...reports].reverse(), rows, 2)).toEqual([
      { date: '2026-12-02', total: 0 },
      { date: '2026-12-03', total: 5 },
    ])
  })
})

describe('projects by status', () => {
  it('lists Active first, then Inactive, Completed and Closed, keeping the order inside each', () => {
    const groups = groupByStatus([
      { name: 'a', status: 'closed' },
      { name: 'b', status: 'active' },
      { name: 'c', status: 'completed' },
      { name: 'd', status: 'inactive' },
      { name: 'e', status: 'active' },
    ])
    expect(groups.map((g) => [g.label, g.projects.map((p) => p.name)])).toEqual([
      ['Active', ['b', 'e']],
      ['Inactive', ['d']],
      ['Completed', ['c']],
      ['Closed', ['a']],
    ])
  })

  it('leaves out a status with no project', () => {
    expect(groupByStatus([{ status: 'completed' }]).map((g) => g.label)).toEqual(['Completed'])
  })
})
