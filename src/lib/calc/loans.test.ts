import { describe, expect, it } from 'vitest'
import { DEFAULT_PRIVATE_LOAN_ROI, interestAccrued, monthlyInterestDue, monthlyInterestOn, monthsInterestDue, totalInterestDue } from './loans'

describe('private loan interest', () => {
  it('is preset to 24% a year, which is 2% a month', () => {
    expect(DEFAULT_PRIVATE_LOAN_ROI).toBe(24)
    expect(monthlyInterestOn(100000, 24)).toBe(2000)
  })

  it('follows whatever rate is entered', () => {
    expect(monthlyInterestOn(250000, 18)).toBe(3750)
    expect(monthlyInterestOn(100000, 0)).toBe(0)
    expect(monthlyInterestOn(100000, Number.NaN)).toBe(0)
  })

  it('rounds to the paisa', () => {
    expect(monthlyInterestOn(12345, 24)).toBe(246.9)
    expect(monthlyInterestOn(1001, 24)).toBe(20.02)
  })

  it('falls as the principal is repaid (reducing balance)', () => {
    const loan = { principal: 100000, roi_pct: 24, date_taken: '2026-01-01' }
    const paid = [{ date: '2026-02-01', principal_paid: 40000, interest_paid: 2000 }]
    expect(monthlyInterestDue(loan, [])).toBe(2000)
    expect(monthlyInterestDue(loan, paid)).toBe(1200)
  })
})

describe('interest due', () => {
  const loan = { principal: 100000, roi_pct: 24, date_taken: '2026-01-15' }

  it('is nothing before the first month is complete', () => {
    expect(totalInterestDue(loan, [], new Date('2026-02-10'))).toBe(0)
  })

  it('builds up a month at a time from the day the loan was taken', () => {
    expect(interestAccrued(loan, [], new Date('2026-07-15'))).toBe(12000)
    expect(totalInterestDue(loan, [], new Date('2026-07-15'))).toBe(12000)
  })

  it('takes off the interest paid: Rs 2,000 paid in July leaves Rs 10,000 of the six months due', () => {
    const paid = [{ date: '2026-07-15', principal_paid: 0, interest_paid: 2000 }]
    expect(totalInterestDue(loan, paid, new Date('2026-07-15'))).toBe(10000)
    expect(monthsInterestDue(loan, paid, new Date('2026-07-15'))).toBe(5)
  })

  it('does not call the earlier months settled just because a later one was paid', () => {
    const paid = [{ date: '2026-07-15', principal_paid: 0, interest_paid: 2000 }]
    expect(totalInterestDue(loan, paid, new Date('2026-12-15'))).toBe(20000)
  })

  it('is nothing once all the interest built up has been paid', () => {
    const paid = [{ date: '2026-07-15', principal_paid: 0, interest_paid: 12000 }]
    expect(totalInterestDue(loan, paid, new Date('2026-07-15'))).toBe(0)
  })

  it('earns less after part of the principal is repaid', () => {
    const paid = [{ date: '2026-03-15', principal_paid: 50000, interest_paid: 0 }]
    // January and February at Rs 2,000, then three months at Rs 1,000 on the half left.
    expect(interestAccrued(loan, paid, new Date('2026-06-15'))).toBe(7000)
  })

  it('counts part of a month as such', () => {
    const paid = [{ date: '2026-07-15', principal_paid: 0, interest_paid: 3000 }]
    expect(monthsInterestDue(loan, paid, new Date('2026-07-15'))).toBe(4.5)
  })

  it('has no interest without a date taken', () => {
    expect(totalInterestDue({ ...loan, date_taken: null }, [], new Date('2026-07-15'))).toBe(0)
  })
})
