import { describe, expect, it } from 'vitest'
import { budgetStatus, costBySubHead, latestActivity, marginPct, monthlyCost, type ActivityItem } from './projectHub'

describe('budgetStatus', () => {
  it('is green under 80%, amber from 80%, red over 100%', () => {
    expect(budgetStatus(100000, 50000)).toMatchObject({ pct: 50, remaining: 50000, tone: 'good' })
    expect(budgetStatus(100000, 80000)).toMatchObject({ pct: 80, tone: 'warn' })
    expect(budgetStatus(100000, 100000)).toMatchObject({ pct: 100, tone: 'warn' })
    expect(budgetStatus(100000, 125000)).toMatchObject({ pct: 125, remaining: -25000, tone: 'danger' })
  })

  it('has no percent or tone when no budget is set', () => {
    expect(budgetStatus(null, 5000)).toEqual({ budget: null, utilised: 5000, remaining: null, pct: null, tone: null })
    expect(budgetStatus(0, 5000).pct).toBeNull()
  })
})

describe('marginPct', () => {
  it('is profit over invoiced, and null before invoicing', () => {
    expect(marginPct(200000, 150000)).toBe(25)
    expect(marginPct(100000, 120000)).toBe(-20)
    expect(marginPct(0, 5000)).toBeNull()
  })
})

describe('monthlyCost', () => {
  it('adds each kind of cost per month, oldest first, and skips undated items', () => {
    const rows = monthlyCost([
      { date: '2026-09-10', amount: 100, kind: 'purchase' },
      { date: '2026-08-05', amount: 40, kind: 'expense' },
      { date: '2026-09-20', amount: 60, kind: 'salary' },
      { date: '2026-09-21', amount: 25, kind: 'trip' },
      { date: null, amount: 999, kind: 'purchase' },
    ])
    expect(rows.map((r) => r.month)).toEqual(['2026-08', '2026-09'])
    expect(rows[1]).toEqual({ month: '2026-09', purchase: 100, expense: 0, trip: 25, salary: 60, total: 185 })
  })
})

describe('costBySubHead', () => {
  it('groups by sub-head, biggest first, with no sub-head kept as null', () => {
    const rows = costBySubHead([
      { sub_head_id: 'a', amount: 10 },
      { sub_head_id: null, amount: 70 },
      { sub_head_id: 'a', amount: 15 },
      { sub_head_id: 'b', amount: 5 },
    ])
    expect(rows).toEqual([
      { subHeadId: null, amount: 70 },
      { subHeadId: 'a', amount: 25 },
      { subHeadId: 'b', amount: 5 },
    ])
  })
})

describe('latestActivity', () => {
  const mk = (id: string, date: string, created: string): ActivityItem => ({ date, created, label: 'Expense', title: id, amount: 1, direction: 'out', sourceTable: 'expenses', sourceId: id })
  it('is newest first and cut to n', () => {
    const out = latestActivity([mk('a', '2026-09-01', '1'), mk('b', '2026-09-03', '1'), mk('c', '2026-09-03', '2'), mk('d', '2026-08-01', '1')], 3)
    expect(out.map((i) => i.title)).toEqual(['c', 'b', 'a'])
  })
})
