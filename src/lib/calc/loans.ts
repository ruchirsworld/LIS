// Ported 1:1 from LIS_v1.0.html (loanPrincipalPaid/loanInterestPaid/
// loanOutstanding, and the simple-interest repayment suggestion).

export interface LoanRow {
  principal: number
  roi_pct: number
  date_taken: string | null
}

export interface LoanPaymentRow {
  date: string
  principal_paid: number | null
  interest_paid: number | null
}

/** A private party loan is entered at 24% a year (2% a month) unless the rate is changed. */
export const DEFAULT_PRIVATE_LOAN_ROI = 24

/** Interest for one month on an amount at an annual rate: amount x rate / 100 / 12, to the paisa. */
export function monthlyInterestOn(amount: number, roiPct: number): number {
  return Math.round(((Number(amount) || 0) * (Number(roiPct) || 0)) / 12) / 100
}

export function loanPrincipalPaid(payments: LoanPaymentRow[]): number {
  return payments.reduce((s, p) => s + Number(p.principal_paid || 0), 0)
}

export function loanInterestPaid(payments: LoanPaymentRow[]): number {
  return payments.reduce((s, p) => s + Number(p.interest_paid || 0), 0)
}

export function loanOutstanding(loan: LoanRow, payments: LoanPaymentRow[]): number {
  return Math.max(0, Number(loan.principal || 0) - loanPrincipalPaid(payments))
}

/**
 * Reducing-balance monthly interest: outstanding_principal x (roi_pct / 100) / 12.
 * Both Private Party and Bank loans use this formula — it automatically
 * recalculates as principal is repaid. This is the at-a-glance "interest due
 * this month" figure; suggestedInterest above stays the day-precise amount
 * used when actually recording a payment.
 */
export function monthlyInterestDue(loan: LoanRow, payments: LoanPaymentRow[]): number {
  const outstanding = loanOutstanding(loan, payments)
  return (outstanding * (Number(loan.roi_pct) || 0)) / 100 / 12
}

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** Calendar months between a date and today (like Excel's DATEDIF(start, TODAY(), "m")). */
function monthsElapsed(fromDateStr: string, today: Date): number {
  const from = new Date(fromDateStr)
  let months = (today.getFullYear() - from.getFullYear()) * 12 + (today.getMonth() - from.getMonth())
  if (today.getDate() < from.getDate()) months -= 1
  return Math.max(0, months)
}

/** A date plus whole months, held to the last day of a shorter month (31 January plus a month is 28 February). */
function addMonths(dateStr: string, months: number): string {
  const d = new Date(dateStr)
  const day = d.getDate()
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1)
  target.setDate(Math.min(day, new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()))
  return iso(target)
}

/**
 * Interest that has built up on a loan since the day it was taken: each complete month earns the monthly interest on the
 * principal still outstanding when that month began (reducing balance). A month counts once it is complete.
 */
export function interestAccrued(loan: LoanRow, payments: LoanPaymentRow[], today: Date = new Date()): number {
  if (!loan.date_taken) return 0
  const months = monthsElapsed(loan.date_taken, today)
  let total = 0
  for (let k = 0; k < months; k++) {
    const start = addMonths(loan.date_taken, k)
    const repaid = payments.filter((p) => p.date <= start).reduce((sum, p) => sum + Number(p.principal_paid || 0), 0)
    total += (Math.max(0, Number(loan.principal || 0) - repaid) * (Number(loan.roi_pct) || 0)) / 100 / 12
  }
  return round2(total)
}

/**
 * Interest owed right now: what has built up since the loan was taken, less every interest payment made. Paying one month's
 * interest late, or only part of it, leaves the rest still due.
 */
export function totalInterestDue(loan: LoanRow, payments: LoanPaymentRow[], today: Date = new Date()): number {
  return Math.max(0, round2(interestAccrued(loan, payments, today) - loanInterestPaid(payments)))
}

/** The interest due, in months of the current monthly interest (to one decimal: part of a month shows as such). */
export function monthsInterestDue(loan: LoanRow, payments: LoanPaymentRow[], today: Date = new Date()): number {
  const monthly = monthlyInterestDue(loan, payments)
  if (monthly <= 0) return 0
  return Math.round((totalInterestDue(loan, payments, today) / monthly) * 10) / 10
}
