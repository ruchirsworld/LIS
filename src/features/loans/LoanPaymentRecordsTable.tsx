import { useState } from 'react'
import { PeriodFilterToggle } from '../../components/PeriodFilterToggle'
import { SortableTh } from '../../components/SortableTh'
import { Pagination } from '../../components/Pagination'
import { TableScroll } from '../../components/TableScroll'
import { TableSearch, matchesSearch } from '../../components/TableSearch'
import { RecordRow, useOpenRows } from '../../components/RecordRow'
import { Modal } from '../../components/Modal'
import { RecordDetails } from '../reports/RecordDetailModal'
import { ReportExportButtons } from '../reports/ReportExportButtons'
import { confirmAction } from '../../lib/feedback'
import { useSort } from '../../lib/useSort'
import { usePagination } from '../../lib/usePagination'
import { useBankAccounts } from '../../lib/queries/masters'
import { useLoans, useLoanPayments, useDeleteLoanPayment } from '../../lib/queries/loans'
import { fmt, fmtDateNum as fmtDate } from '../../lib/calc/format'
import { LoanPaymentFields } from './LoanPaymentForm'
import type { DateRange } from '../../lib/calc/period'
import type { ExportSection } from '../../lib/export/report'
import type { Database } from '../../types/database'

type LoanPayment = Database['public']['Tables']['loan_payments']['Row']

// The arrow, six columns and the menu. The loan, the account and the rest are in the opened record.
const COL_SPAN = 8

/** Every loan repayment in one list. Admin and CXO can change a repayment; only Admin sees Delete (RecordRow leaves it out for everyone else). */
export function LoanPaymentRecordsTable() {
  const { data: payments, isLoading } = useLoanPayments()
  // The full list of loans, so a repayment always finds its loan whatever period the loan table above is showing.
  const { data: loans } = useLoans(null)
  const { data: banks } = useBankAccounts()
  const deletePayment = useDeleteLoanPayment()
  const openRows = useOpenRows()
  const [search, setSearch] = useState('')
  const [range, setRange] = useState<DateRange | null>(null)
  const [editing, setEditing] = useState<LoanPayment | null>(null)

  const loanOf = (p: LoanPayment) => loans?.find((l) => l.id === p.loan_id)
  const bankOrModeOf = (p: LoanPayment) => banks?.find((b) => b.id === p.bank_account_id)?.name ?? p.payment_mode ?? '—'
  const totalOf = (p: LoanPayment) => Number(p.principal_paid || 0) + Number(p.interest_paid || 0)

  async function removePayment(p: LoanPayment) {
    const ok = await confirmAction({
      title: 'Delete repayment',
      message: `Delete repayment ${p.display_id ?? ''} of ${fmt(totalOf(p))} dated ${fmtDate(p.date)}? It moves to the Trash and can be restored.`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (ok) deletePayment.mutate(p.id)
  }

  const inRange = (payments ?? []).filter((p) => (!range?.from || p.date >= range.from) && (!range?.to || p.date <= range.to))
  const searched = search
    ? inRange.filter((p) => matchesSearch(search, [p.display_id, p.date, loanOf(p)?.lender, loanOf(p)?.display_id, p.principal_paid, p.interest_paid, p.reference, bankOrModeOf(p)]))
    : inRange

  const { sorted, sortKey, direction, toggleSort } = useSort(
    searched,
    {
      id: (p) => p.display_id,
      date: (p) => p.date,
      lender: (p) => loanOf(p)?.lender,
      loan: (p) => loanOf(p)?.display_id,
      principal: (p) => p.principal_paid,
      interest: (p) => p.interest_paid,
      total: (p) => totalOf(p),
    },
    'date'
  )
  const { pageRows, page, setPage, totalPages, totalCount } = usePagination(sorted, search)

  const exportSections: ExportSection[] = [
    {
      title: 'Loan payment records',
      columns: ['ID', 'Date', 'Lender', 'Loan', 'Principal', 'Interest', 'Total', 'Reference', 'Bank / mode'],
      rows: (sorted ?? []).map((p) => [
        p.display_id ?? '',
        fmtDate(p.date),
        loanOf(p)?.lender ?? '',
        loanOf(p)?.display_id ?? '',
        p.principal_paid,
        p.interest_paid,
        totalOf(p),
        p.reference ?? '',
        bankOrModeOf(p),
      ]),
    },
  ]

  return (
    <details className="toggle-section" open>
      <summary>Loan payment records</summary>

      <div className="toolbar">
        <div className="toolbar-group toolbar-fill">
          <PeriodFilterToggle range={range} onChange={setRange} />
          <TableSearch value={search} onChange={setSearch} inline />
        </div>
        <ReportExportButtons title="Loan payment records" sections={exportSections} range={range} iconOnly style={{ marginTop: 0 }} />
      </div>

      <TableScroll>
        <table className="data compact-list">
          <thead>
            <tr>
              <th></th>
              <SortableTh label="ID" sortKey="id" activeKey={sortKey} direction={direction} onSort={toggleSort} />
              <SortableTh label="Date" sortKey="date" activeKey={sortKey} direction={direction} onSort={toggleSort} />
              <SortableTh label="Lender" sortKey="lender" activeKey={sortKey} direction={direction} onSort={toggleSort} />
              <SortableTh label="Principal" sortKey="principal" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
              <SortableTh label="Interest" sortKey="interest" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
              <SortableTh label="Total" sortKey="total" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
              <th>Reference</th>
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
            {!isLoading && (!sorted || sorted.length === 0) && (
              <tr>
                <td colSpan={COL_SPAN} className="empty-row">
                  No loan payments recorded
                </td>
              </tr>
            )}
            {pageRows?.map((p) => (
              <RecordRow
                key={p.id}
                expanded={openRows.isOpen(p.id)}
                onToggle={() => openRows.toggle(p.id)}
                colSpan={COL_SPAN}
                details={<RecordDetails sourceTable="loan_payments" sourceId={p.id} />}
                onEdit={() => setEditing(p)}
                onDelete={() => void removePayment(p)}
              >
                <td>{p.display_id ?? '—'}</td>
                <td>{fmtDate(p.date)}</td>
                <td>
                  {loanOf(p)?.lender ?? '—'}
                  {loanOf(p)?.display_id ? <span className="cell-sub"> · {loanOf(p)?.display_id}</span> : null}
                </td>
                <td className="amt">{fmt(p.principal_paid)}</td>
                <td className="amt">{fmt(p.interest_paid)}</td>
                <td className="amt">{fmt(totalOf(p))}</td>
                <td>{p.reference ?? '—'}</td>
              </RecordRow>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <Pagination page={page} totalPages={totalPages} totalCount={totalCount} onChange={setPage} />

      {editing && (
        <Modal title={`Edit repayment ${editing.display_id ?? ''}`} onClose={() => setEditing(null)}>
          <LoanPaymentFields loanId={editing.loan_id} payment={editing} onClose={() => setEditing(null)} />
        </Modal>
      )}
    </details>
  )
}
