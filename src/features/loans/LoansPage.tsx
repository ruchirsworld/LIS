import { KpiCard, ModuleHeader } from '../../components/ui'
import { useLoans, useLoanPayments } from '../../lib/queries/loans'
import { fmt } from '../../lib/calc/format'
import { loanInterestPaid, loanOutstanding, totalInterestDue } from '../../lib/calc/loans'
import { LoanForm } from './LoanForm'
import { LoanTable } from './LoanTable'
import { LoanPaymentRecordsTable } from './LoanPaymentRecordsTable'

/** All loans together: the interest paid so far, the interest now due and the principal still outstanding. */
function LoanTotals() {
  const { data: loans } = useLoans(null)
  const { data: payments } = useLoanPayments()
  const paymentsOf = (id: string) => payments?.filter((p) => p.loan_id === id) ?? []
  const interestPaid = (loans ?? []).reduce((s, l) => s + loanInterestPaid(paymentsOf(l.id)), 0)
  const interestDue = (loans ?? []).reduce((s, l) => s + totalInterestDue(l, paymentsOf(l.id)), 0)
  const outstanding = (loans ?? []).reduce((s, l) => s + loanOutstanding(l, paymentsOf(l.id)), 0)
  const loading = !loans || !payments
  return (
    <div className="loan-totals">
      <KpiCard label="Total interest paid" value={fmt(interestPaid)} loading={loading} />
      <KpiCard label="Interest due" value={fmt(interestDue)} loading={loading} tone={interestDue > 0.005 ? 'warn' : undefined} />
      <KpiCard label="Principal outstanding" value={fmt(outstanding)} loading={loading} />
    </div>
  )
}

export function LoansPage() {
  return (
    <div>
      <ModuleHeader>Loans</ModuleHeader>
      <LoanTotals />
      <LoanForm editingLoan={null} onDoneEditing={() => {}} />
      <LoanTable />
      <LoanPaymentRecordsTable />
    </div>
  )
}
