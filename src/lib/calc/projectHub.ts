// The figures behind the Project page: budget position, where the money went (by sub-head and by month) and the latest activity.

export type BudgetTone = 'good' | 'warn' | 'danger'

export interface BudgetStatus {
  budget: number | null
  /** Cost so far plus claims waiting for approval (money already committed against the budget). */
  utilised: number
  remaining: number | null
  /** Whole percent of the budget used; null when the project has no budget. */
  pct: number | null
  /** good below 80%, warn from 80% to 100%, danger above 100%; null when there is no budget. */
  tone: BudgetTone | null
}

export function budgetStatus(budget: number | null | undefined, utilised: number): BudgetStatus {
  const b = budget === null || budget === undefined ? null : Number(budget)
  if (b === null || b <= 0) return { budget: b, utilised, remaining: b === null ? null : b - utilised, pct: null, tone: null }
  const ratio = utilised / b
  return {
    budget: b,
    utilised,
    remaining: Math.round((b - utilised) * 100) / 100,
    pct: Math.round(ratio * 100),
    tone: ratio > 1 ? 'danger' : ratio >= 0.8 ? 'warn' : 'good',
  }
}

/** Profit as a share of what has been invoiced, in whole percent; null before anything is invoiced. */
export function marginPct(invoiced: number, cost: number): number | null {
  if (!(invoiced > 0)) return null
  return Math.round(((invoiced - cost) / invoiced) * 100)
}

export type CostKind = 'purchase' | 'expense' | 'trip' | 'salary'

export interface CostItem {
  date: string | null
  amount: number
  kind: CostKind
}

export interface MonthCost {
  /** YYYY-MM */
  month: string
  purchase: number
  expense: number
  trip: number
  salary: number
  total: number
}

/** What was spent in each month, by kind of cost, oldest month first. Items with no date are left out. */
export function monthlyCost(items: CostItem[]): MonthCost[] {
  const byMonth = new Map<string, MonthCost>()
  for (const it of items) {
    if (!it.date) continue
    const month = it.date.slice(0, 7)
    const row = byMonth.get(month) ?? { month, purchase: 0, expense: 0, trip: 0, salary: 0, total: 0 }
    const amt = Number(it.amount || 0)
    row[it.kind] += amt
    row.total += amt
    byMonth.set(month, row)
  }
  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month))
}

export interface SubHeadCost {
  subHeadId: string | null
  amount: number
}

/** Cost grouped by sub-head, biggest first. */
export function costBySubHead(items: { sub_head_id: string | null; amount: number }[]): SubHeadCost[] {
  const m = new Map<string | null, number>()
  for (const it of items) m.set(it.sub_head_id ?? null, (m.get(it.sub_head_id ?? null) ?? 0) + Number(it.amount || 0))
  return [...m.entries()].map(([subHeadId, amount]) => ({ subHeadId, amount })).sort((a, b) => b.amount - a.amount)
}

export interface ActivityItem {
  date: string
  /** Newest first when dates tie. */
  created: string
  label: string
  title: string
  amount: number
  direction: 'in' | 'out'
  sourceTable: string
  sourceId: string
}

/** The latest `n` things that happened on the project, newest first. */
export function latestActivity(items: ActivityItem[], n: number): ActivityItem[] {
  return [...items].sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created)).slice(0, n)
}
