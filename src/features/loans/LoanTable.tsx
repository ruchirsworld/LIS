import { Fragment, useState } from 'react'
import { PeriodFilterToggle } from '../../components/PeriodFilterToggle'
import { SortableTh } from '../../components/SortableTh'
import { Pagination } from '../../components/Pagination'
import { TableScroll } from '../../components/TableScroll'
import { useSort } from '../../lib/useSort'
import { usePagination } from '../../lib/usePagination'
import { TableSearch, matchesSearch } from '../../components/TableSearch'
import { RecordRow, useOpenRows } from '../../components/RecordRow'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { RecordDetails } from '../reports/RecordDetailModal'
import { LoanForm } from './LoanForm'
import { confirmAction } from '../../lib/feedback'
import { ReportExportButtons } from '../reports/ReportExportButtons'
import type { ExportSection } from '../../lib/export/report'
import { useLoans, useLoanPayments, useDeleteLoan, useDeleteLoanPayment } from '../../lib/queries/loans'
import { LoanPaymentFields, LoanPaymentForm, RecordLoanPaymentFields } from './LoanPaymentForm'
import { fmt, fmtDate } from '../../lib/calc/format'
import {
  loanPrincipalPaid,
  loanInterestPaid,
  loanOutstanding,
  monthlyInterestDue,
  monthsInterestDue,
  totalInterestDue,
} from '../../lib/calc/loans'
import type { DateRange } from '../../lib/calc/period'
import type { Database } from '../../types/database'

type Loan = Database['public']['Tables']['loans']['Row']
type LoanPayment = Database['public']['Tables']['loan_payments']['Row']

// The arrow, seven columns and the menu. The rest of a loan's figures are in its opened row.
const COL_SPAN = 9

const LOAN_TYPE_LABEL: Record<string, string> = { private: 'Private Party', bank: 'Bank' }

export function LoanTable() {
  const [range, setRange] = useState<DateRange | null>(null)
  const [search, setSearch] = useState('')
  const { data: loans, isLoading } = useLoans(range)
  const { data: payments } = useLoanPayments()
  const deleteLoan = useDeleteLoan()
  const [payFormId, setPayFormId] = useState<string | null>(null)
  const openRows = useOpenRows()
  const [editing, setEditing] = useState<Loan | null>(null)
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const deletePayment = useDeleteLoanPayment()
  // The "Record payment" popup: '' lets the loan be picked, an id arrives with that loan chosen.
  const [recordFor, setRecordFor] = useState<string | null>(null)
  const [editingPayment, setEditingPayment] = useState<LoanPayment | null>(null)

  async function removeLoan(l: Loan) {
    const ok = await confirmAction({
      title: 'Delete loan',
      message: `Delete loan ${l.display_id ?? ''} from ${l.lender}? Its repayments go with it. It moves to the Trash and can be restored.`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (ok) deleteLoan.mutate(l.id)
  }

  async function removePayment(p: LoanPayment) {
    const ok = await confirmAction({
      title: 'Delete repayment',
      message: `Delete repayment ${p.display_id ?? ''} of ${fmt(p.principal_paid + p.interest_paid)} dated ${fmtDate(p.date)}? It moves to the Trash and can be restored.`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (ok) deletePayment.mutate(p.id)
  }

  // A loan can be paid against while it has principal outstanding or interest still due.
  const owes = (l: Loan) => loanOutstanding(l, paymentsOf(l)) > 0 || totalInterestDue(l, paymentsOf(l)) > 0.005
  const paymentsOf = (l: NonNullable<typeof loans>[number]) => payments?.filter((p) => p.loan_id === l.id) ?? []

  const searchedLoans = search
    ? loans?.filter((l) => matchesSearch(search, [l.display_id, l.lender, l.notes, LOAN_TYPE_LABEL[l.loan_type] ?? l.loan_type, l.date_taken, l.principal, l.roi_pct, l.payment_mode]))
    : loans

  const { sorted: sortedLoans, sortKey, direction, toggleSort } = useSort(
    searchedLoans,
    {
      id: (l) => l.display_id,
      type: (l) => LOAN_TYPE_LABEL[l.loan_type] ?? l.loan_type,
      lender: (l) => l.lender,
      dateTaken: (l) => l.date_taken,
      principal: (l) => l.principal,
      roi: (l) => l.roi_pct,
      principalPaid: (l) => loanPrincipalPaid(paymentsOf(l)),
      interestPaid: (l) => loanInterestPaid(paymentsOf(l)),
      outstanding: (l) => loanOutstanding(l, paymentsOf(l)),
      monthlyInterest: (l) => monthlyInterestDue(l, paymentsOf(l)),
      interestDueMonths: (l) => monthsInterestDue(l, paymentsOf(l)),
      interestDue: (l) => totalInterestDue(l, paymentsOf(l)),
    },
    'dateTaken'
  )
  const { pageRows, page, setPage, totalPages, totalCount } = usePagination(sortedLoans, search)

  const exportSections: ExportSection[] = [
    {
      title: 'Loan records',
      columns: ['ID', 'Type', 'Lender', 'Date taken', 'Principal', 'ROI', 'Principal repaid', 'Interest paid', 'Outstanding', 'Monthly interest', 'Interest due (months)', 'Interest due (₹)'],
      rows: (sortedLoans ?? []).map((l) => {
        const loanPayments = paymentsOf(l)
        return [
          l.display_id ?? '',
          LOAN_TYPE_LABEL[l.loan_type] ?? l.loan_type,
          l.lender,
          l.date_taken ? fmtDate(l.date_taken) : '',
          l.principal,
          l.roi_pct ?? 0,
          loanPrincipalPaid(loanPayments),
          loanInterestPaid(loanPayments),
          loanOutstanding(l, loanPayments),
          monthlyInterestDue(l, loanPayments),
          monthsInterestDue(l, loanPayments),
          totalInterestDue(l, loanPayments),
        ]
      }),
    },
  ]

  return (
    <details className="toggle-section" open>
      <summary>Loan records</summary>

      <div className="toolbar">
        <div className="toolbar-group toolbar-fill">
          <PeriodFilterToggle range={range} onChange={setRange} />
          <TableSearch value={search} onChange={setSearch} inline />
        </div>
        <Button type="button" onClick={() => setRecordFor('')} disabled={!loans?.some((l) => owes(l))}>
          Record payment
        </Button>
        <ReportExportButtons title="Loan records" sections={exportSections} range={range} iconOnly style={{ marginTop: 0 }} />
      </div>

      <TableScroll>
        <table className="data compact-list">
          <thead>
            <tr>
              <th></th>
              <SortableTh label="ID" sortKey="id" activeKey={sortKey} direction={direction} onSort={toggleSort} />
              <SortableTh label="Lender" sortKey="lender" activeKey={sortKey} direction={direction} onSort={toggleSort} />
              <SortableTh label="Date taken" sortKey="dateTaken" activeKey={sortKey} direction={direction} onSort={toggleSort} />
              <SortableTh label="Principal" sortKey="principal" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
              <SortableTh label="Interest paid" sortKey="interestPaid" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
              <SortableTh label="Interest due" sortKey="interestDue" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
              <SortableTh label="Outstanding" sortKey="outstanding" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
              <th></th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={COL_SPAN} className="empty-row">
                  Loading…
                </td>
              </tr>
            )}
            {!isLoading && (!sortedLoans || sortedLoans.length === 0) && (
              <tr>
                <td colSpan={COL_SPAN} className="empty-row">
                  No loans in this period
                </td>
              </tr>
            )}
            {pageRows?.map((l) => {
              const loanPayments = payments?.filter((p) => p.loan_id === l.id) ?? []
              const principalPaid = loanPrincipalPaid(loanPayments)
              const interestPaid = loanInterestPaid(loanPayments)
              const outstanding = loanOutstanding(l, loanPayments)
              const monthlyInterest = monthlyInterestDue(l, loanPayments)
              const interestDueMonths = monthsInterestDue(l, loanPayments)
              const interestDue = totalInterestDue(l, loanPayments)
              const hasHistory = loanPayments.length > 0

              return (
                <Fragment key={l.id}>
                  <RecordRow
                    expanded={openRows.isOpen(l.id)}
                    onToggle={() => openRows.toggle(l.id)}
                    colSpan={COL_SPAN}
                    details={
                      <>
                        <dl className="loan-facts">
                          <div>
                            <dt>Type</dt>
                            <dd>{LOAN_TYPE_LABEL[l.loan_type] ?? l.loan_type}</dd>
                          </div>
                          <div>
                            <dt>ROI</dt>
                            <dd>{l.roi_pct || 0}% a year</dd>
                          </div>
                          <div>
                            <dt>Principal repaid</dt>
                            <dd>{fmt(principalPaid)}</dd>
                          </div>
                          <div>
                            <dt>Monthly interest</dt>
                            <dd>{outstanding > 0 ? fmt(monthlyInterest) : '—'}</dd>
                          </div>
                          <div>
                            <dt>Interest due (months)</dt>
                            <dd>{interestDue > 0.005 ? interestDueMonths : '—'}</dd>
                          </div>
                        </dl>
                        <RecordDetails sourceTable="loans" sourceId={l.id} />
                        <div className="pay-history-line" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                          {(outstanding > 0 || interestDue > 0.005) && (
                            <Button type="button" onClick={() => setPayFormId(l.id)}>
                              Record payment
                            </Button>
                          )}
                          <Button type="button" variant="secondary" onClick={() => setEditing(l)}>
                            Edit loan
                          </Button>
                        </div>
                        {hasHistory && (
                          <div className="pay-history" style={{ marginTop: 10 }}>
                            <strong>Repayments</strong>
                            {loanPayments.map((p) => (
                              <div key={p.id} className="pay-history-line">
                                <span>
                                  {p.display_id} — {fmtDate(p.date)} — principal {fmt(p.principal_paid)}, interest {fmt(p.interest_paid)}
                                  {p.reference ? ` · ${p.reference}` : ''}
                                </span>
                                <button type="button" className="pay-history-edit" onClick={() => setEditingPayment(p)}>
                                  Edit
                                </button>
                                {isAdmin && (
                                  <button type="button" className="pay-history-edit pay-history-delete" onClick={() => void removePayment(p)}>
                                    Delete
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    }
                    extraItems={outstanding > 0 || interestDue > 0.005 ? [{ label: 'Record payment', onClick: () => setPayFormId(l.id) }] : []}
                    onEdit={() => setEditing(l)}
                    onDelete={() => void removeLoan(l)}
                  >
                    <td>{l.display_id ?? '—'}</td>
                    <td>{l.lender}</td>
                    <td>{l.date_taken ? fmtDate(l.date_taken) : '—'}</td>
                    <td className="amt">{fmt(l.principal)}</td>
                    <td className="amt">{fmt(interestPaid)}</td>
                    <td className="amt">{interestDue > 0.005 ? fmt(interestDue) : '—'}</td>
                    <td className="amt">{fmt(outstanding)}</td>
                  </RecordRow>
                  {payFormId === l.id && (
                    <LoanPaymentForm loanId={l.id} colSpan={COL_SPAN} onClose={() => setPayFormId(null)} />
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
      <Pagination page={page} totalPages={totalPages} totalCount={totalCount} onChange={setPage} />

      {recordFor !== null && (
        <Modal title="Record loan payment" onClose={() => setRecordFor(null)}>
          <RecordLoanPaymentFields
            loans={(loans ?? []).filter((l) => owes(l))}
            outstandingOf={(l) => loanOutstanding(l, paymentsOf(l))}
            initialLoanId={recordFor || undefined}
            onClose={() => setRecordFor(null)}
          />
        </Modal>
      )}

      {editingPayment && (
        <Modal title={`Edit repayment ${editingPayment.display_id ?? ''}`} onClose={() => setEditingPayment(null)}>
          <LoanPaymentFields loanId={editingPayment.loan_id} payment={editingPayment} onClose={() => setEditingPayment(null)} />
        </Modal>
      )}

      {editing && (
        <Modal title={`Edit loan ${editing.display_id ?? ''}`} onClose={() => setEditing(null)}>
          <LoanForm editingLoan={editing} onDoneEditing={() => setEditing(null)} inModal />
        </Modal>
      )}
    </details>
  )
}
