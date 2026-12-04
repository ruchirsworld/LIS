import { useMemo, useState } from 'react'
import { RecordRow, useOpenRows } from '../../components/RecordRow'
import { Modal } from '../../components/Modal'
import { SortableTh } from '../../components/SortableTh'
import { TableSearch, matchesSearch } from '../../components/TableSearch'
import { SearchableSelect } from '../../components/SearchableSelect'
import { RecordDetails } from '../reports/RecordDetailModal'
import { ExpenseForm } from '../expenses/ExpenseForm'
import { VendorBillForm } from '../purchases/VendorBillForm'
import { confirmAction } from '../../lib/feedback'
import { useDeleteExpense } from '../../lib/queries/expenses'
import { useDeleteVendorBill } from '../../lib/queries/purchases'
import { useSort } from '../../lib/useSort'
import { fmt, fmtDate } from '../../lib/calc/format'
import { billDue, billPaid, billPayable, billTotal } from '../../lib/calc/vendorBills'
import { dueAmount, effectiveStatus, gstAmt, netPayableExGst, tdsAmt, totalPaid } from '../../lib/calc/invoices'
import type { useInvoices, useInvoicePayments } from '../../lib/queries/invoices'
import type { useExpenses } from '../../lib/queries/expenses'
import type { useVendorBills, useVendorBillPayments } from '../../lib/queries/purchases'
import type { useTrips } from '../../lib/queries/trips'

export type ExpenseRowT = NonNullable<ReturnType<typeof useExpenses>['data']>[number]
export type BillRowT = NonNullable<ReturnType<typeof useVendorBills>['data']>[number]
export type BillPaymentRowT = NonNullable<ReturnType<typeof useVendorBillPayments>['data']>[number]
export type InvoiceRowT = NonNullable<ReturnType<typeof useInvoices>['data']>[number]
export type InvoicePaymentRowT = NonNullable<ReturnType<typeof useInvoicePayments>['data']>[number]
export type TripRowT = NonNullable<ReturnType<typeof useTrips>['data']>[number]

function Empty({ children }: { children: string }) {
  return <div className="empty-state">{children}</div>
}

/** One line above a list: how many are shown and what they add up to. */
function ListSummary({ count, total, label = 'Total', extra }: { count: number; total: number; label?: string; extra?: string }) {
  return (
    <div className="hub-list-summary">
      <span>
        {count} shown{extra ? ` · ${extra}` : ''}
      </span>
      <strong>
        {label} {fmt(total)}
      </strong>
    </div>
  )
}

// ───────────────────────────── Expenses ─────────────────────────────

type ExpenseKind = 'direct' | 'trip' | 'pending'

export function ExpensesTab({
  expenses,
  pending,
  subHeadName,
  subHeads,
}: {
  /** Approved entries of the project, direct and trip-linked together. */
  expenses: ExpenseRowT[]
  /** Claims still waiting for approval. */
  pending: ExpenseRowT[]
  subHeadName: (id: string | null) => string
  subHeads: { id: string; name: string }[] | undefined
}) {
  const openRows = useOpenRows()
  const deleteExpense = useDeleteExpense()
  const [kind, setKind] = useState<ExpenseKind | 'all'>('all')
  const [subHead, setSubHead] = useState('')
  const [search, setSearch] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)

  const all = useMemo(
    () => [
      ...expenses.map((e) => ({ e, kind: (e.cost_center === 'Trips' ? 'trip' : 'direct') as ExpenseKind })),
      ...pending.map((e) => ({ e, kind: 'pending' as ExpenseKind })),
    ],
    [expenses, pending]
  )
  const counts = { all: all.length, direct: all.filter((x) => x.kind === 'direct').length, trip: all.filter((x) => x.kind === 'trip').length, pending: pending.length }
  const shown = all.filter(
    (x) =>
      (kind === 'all' || x.kind === kind) &&
      (!subHead || (x.e.sub_head_id ?? 'none') === subHead) &&
      matchesSearch(search, [x.e.display_id, x.e.description, subHeadName(x.e.sub_head_id), x.e.payment_mode, x.e.remarks, x.e.amount, x.e.date])
  )
  const { sorted, sortKey, direction, toggleSort } = useSort(
    shown,
    { date: (x) => x.e.date, id: (x) => x.e.display_id, description: (x) => x.e.description, subhead: (x) => subHeadName(x.e.sub_head_id), amount: (x) => Number(x.e.amount || 0) },
    'date',
    'desc'
  )
  const booked = shown.filter((x) => x.kind !== 'pending').reduce((s, x) => s + Number(x.e.amount || 0), 0)
  const waiting = shown.filter((x) => x.kind === 'pending').reduce((s, x) => s + Number(x.e.amount || 0), 0)
  const editing = editingId ? expenses.find((x) => x.id === editingId) : undefined

  async function remove(e: ExpenseRowT) {
    const ok = await confirmAction({ title: 'Delete expense', message: `Delete ${e.display_id ?? 'this expense'} of ${fmt(e.amount)}? It moves to the Trash and can be restored.`, confirmLabel: 'Delete', danger: true })
    if (ok) deleteExpense.mutate(e.id)
  }

  const chips: { id: ExpenseKind | 'all'; label: string }[] = [
    { id: 'all', label: `All (${counts.all})` },
    { id: 'direct', label: `Direct (${counts.direct})` },
    { id: 'trip', label: `Trip-linked (${counts.trip})` },
    { id: 'pending', label: `Waiting for approval (${counts.pending})` },
  ]

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-group toolbar-fill">
          <div className="pill-tabs">
            {chips.map((c) => (
              <button key={c.id} type="button" className={kind === c.id ? 'pill active' : 'pill'} onClick={() => setKind(c.id)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div className="toolbar-group">
          <SearchableSelect
            items={[{ id: 'none', name: 'Uncategorized' }, ...(subHeads ?? [])]}
            value={subHead}
            onChange={setSubHead}
            getId={(s) => s.id}
            getLabel={(s) => s.name}
            placeholder="— All sub-heads —"
          />
        </div>
        <div className="toolbar-group toolbar-fill">
          <TableSearch value={search} onChange={setSearch} inline />
        </div>
      </div>
      <ListSummary count={shown.length} total={booked} label="Booked" extra={waiting > 0 ? `${fmt(waiting)} waiting for approval, not counted` : undefined} />
      {shown.length === 0 ? (
        <Empty>{all.length === 0 ? 'No expenses recorded for this project yet.' : 'Nothing matches.'}</Empty>
      ) : (
        <div className="table-scroll">
          <table className="data compact-list">
            <thead>
              <tr>
                <th></th>
                <SortableTh label="Date" sortKey="date" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                <SortableTh label="ID" sortKey="id" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                <SortableTh label="Description" sortKey="description" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                <SortableTh label="Sub-head" sortKey="subhead" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                <th>Type</th>
                <SortableTh label="Amount" sortKey="amount" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
                <th></th>
              </tr>
            </thead>
            <tbody>
              {(sorted ?? []).map(({ e, kind: k }) => (
                <RecordRow
                  key={e.id}
                  className={e.reimbursable ? 'row-reimb' : undefined}
                  expanded={openRows.isOpen(e.id)}
                  onToggle={() => openRows.toggle(e.id)}
                  colSpan={8}
                  details={<RecordDetails sourceTable="expenses" sourceId={e.id} />}
                  // Trip entries are changed in Trips; claims still waiting are decided in Approvals.
                  onEdit={k === 'direct' ? () => setEditingId(e.id) : undefined}
                  onDelete={k === 'direct' ? () => void remove(e) : undefined}
                >
                  <td>{fmtDate(e.date)}</td>
                  <td>{e.display_id ?? '—'}</td>
                  <td>{e.description || '—'}</td>
                  <td>{subHeadName(e.sub_head_id)}</td>
                  <td>
                    <span className={k === 'pending' ? 'badge sent' : 'badge draft'}>{k === 'pending' ? 'Waiting' : k === 'trip' ? 'Trip' : 'Direct'}</span>
                  </td>
                  <td className="amt">{fmt(e.amount)}</td>
                </RecordRow>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <Modal title="Edit expense" onClose={() => setEditingId(null)}>
          <ExpenseForm editingExpense={editing} onDoneEditing={() => setEditingId(null)} />
        </Modal>
      )}
    </div>
  )
}

// ───────────────────────────── Purchases ─────────────────────────────

export function PurchasesTab({
  bills,
  payments,
  vendorName,
  subHeadName,
}: {
  bills: BillRowT[]
  payments: BillPaymentRowT[]
  vendorName: (id: string | null) => string
  subHeadName: (id: string | null) => string
}) {
  const openRows = useOpenRows()
  const deleteBill = useDeleteVendorBill()
  const [search, setSearch] = useState('')
  const [onlyDue, setOnlyDue] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)

  const paidOf = (b: BillRowT) => billPaid(payments.filter((p) => p.bill_id === b.id))
  const dueOf = (b: BillRowT) => billDue(b, payments.filter((p) => p.bill_id === b.id))
  const shown = bills.filter(
    (b) =>
      (!onlyDue || dueOf(b) > 0.005) &&
      matchesSearch(search, [b.display_id, vendorName(b.vendor_id), b.description, subHeadName(b.sub_head_id), b.vendor_invoice_no, b.remarks, billTotal(b), b.date])
  )
  const { sorted, sortKey, direction, toggleSort } = useSort(
    shown,
    { date: (b) => b.date, id: (b) => b.display_id, vendor: (b) => vendorName(b.vendor_id), subhead: (b) => subHeadName(b.sub_head_id), total: (b) => billTotal(b), paid: (b) => paidOf(b), due: (b) => dueOf(b) },
    'date',
    'desc'
  )
  const total = shown.reduce((s, b) => s + billTotal(b), 0)
  const paid = shown.reduce((s, b) => s + paidOf(b), 0)
  const due = shown.reduce((s, b) => s + Math.max(0, dueOf(b)), 0)
  const editing = editingId ? bills.find((x) => x.id === editingId) : undefined

  async function remove(b: BillRowT) {
    const ok = await confirmAction({ title: 'Delete vendor bill', message: `Delete bill ${b.display_id ?? ''}? Its payments go with it. This cannot be undone.`, confirmLabel: 'Delete', danger: true })
    if (ok) deleteBill.mutate(b.id)
  }

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-group toolbar-fill">
          <div className="pill-tabs">
            <button type="button" className={!onlyDue ? 'pill active' : 'pill'} onClick={() => setOnlyDue(false)}>
              All bills ({bills.length})
            </button>
            <button type="button" className={onlyDue ? 'pill active' : 'pill'} onClick={() => setOnlyDue(true)}>
              Unpaid ({bills.filter((b) => dueOf(b) > 0.005).length})
            </button>
          </div>
        </div>
        <div className="toolbar-group toolbar-fill">
          <TableSearch value={search} onChange={setSearch} inline />
        </div>
      </div>
      <ListSummary count={shown.length} total={total} label="Billed" extra={`${fmt(paid)} paid · ${fmt(due)} still to pay`} />
      {shown.length === 0 ? (
        <Empty>{bills.length === 0 ? 'No purchases recorded for this project yet.' : 'Nothing matches.'}</Empty>
      ) : (
        <div className="table-scroll">
          <table className="data compact-list">
            <thead>
              <tr>
                <th></th>
                <SortableTh label="Date" sortKey="date" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                <SortableTh label="ID" sortKey="id" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                <SortableTh label="Vendor" sortKey="vendor" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                <SortableTh label="Sub-head" sortKey="subhead" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                <SortableTh label="Total" sortKey="total" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
                <SortableTh label="Paid" sortKey="paid" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
                <SortableTh label="Due" sortKey="due" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
                <th></th>
              </tr>
            </thead>
            <tbody>
              {(sorted ?? []).map((b) => {
                const d = dueOf(b)
                return (
                  <RecordRow
                    key={b.id}
                    expanded={openRows.isOpen(b.id)}
                    onToggle={() => openRows.toggle(b.id)}
                    colSpan={9}
                    details={<RecordDetails sourceTable="vendor_bills" sourceId={b.id} />}
                    onEdit={() => setEditingId(b.id)}
                    onDelete={() => void remove(b)}
                  >
                    <td>{b.date ? fmtDate(b.date) : '—'}</td>
                    <td>{b.display_id ?? '—'}</td>
                    <td>
                      {vendorName(b.vendor_id)}
                      {b.description && <div className="retention-note">{b.description}</div>}
                    </td>
                    <td>{subHeadName(b.sub_head_id)}</td>
                    <td className="amt" title={`Payable to the vendor after TDS: ${fmt(billPayable(b))}`}>
                      {fmt(billTotal(b))}
                    </td>
                    <td className="amt">{fmt(paidOf(b))}</td>
                    <td className={d > 0.005 ? 'amt amt-due' : 'amt'}>{fmt(d)}</td>
                  </RecordRow>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <Modal title="Edit vendor bill" onClose={() => setEditingId(null)}>
          <VendorBillForm editingBill={editing} onDoneEditing={() => setEditingId(null)} inModal />
        </Modal>
      )}
    </div>
  )
}

// ───────────────────────────── Invoices and receipts ─────────────────────────────

export function InvoicesTab({
  invoices,
  payments,
  bankName,
}: {
  invoices: InvoiceRowT[]
  payments: InvoicePaymentRowT[]
  bankName: (id: string | null) => string
}) {
  const invoiceRows = useOpenRows()
  const receiptRows = useOpenRows()
  const [search, setSearch] = useState('')
  const paymentsOf = (i: InvoiceRowT) => payments.filter((p) => p.invoice_id === i.id)
  const shown = invoices.filter((i) => matchesSearch(search, [i.display_id, i.invoice_number, i.description, i.invoice_date, i.status, i.amount]))
  const { sorted, sortKey, direction, toggleSort } = useSort(
    shown,
    { date: (i) => i.invoice_date, id: (i) => i.display_id, net: (i) => netPayableExGst(i), received: (i) => totalPaid(paymentsOf(i)), due: (i) => dueAmount(i, paymentsOf(i)) },
    'date',
    'desc'
  )
  const sent = shown.filter((i) => i.status === 'sent')
  const invoiced = sent.reduce((s, i) => s + netPayableExGst(i), 0)
  const received = sent.reduce((s, i) => s + totalPaid(paymentsOf(i)), 0)
  const invoiceById = new Map(invoices.map((i) => [i.id, i]))
  const receipts = payments
    .filter((p) => invoiceById.has(p.invoice_id))
    .sort((a, b) => b.date.localeCompare(a.date))
  const receiptsTotal = receipts.reduce((s, p) => s + Number(p.amount || 0), 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div>
        <div className="toolbar">
          <div className="toolbar-group toolbar-fill">
            <TableSearch value={search} onChange={setSearch} inline />
          </div>
        </div>
        <ListSummary count={shown.length} total={invoiced} label="Invoiced (sent, ex GST)" extra={`${fmt(received)} received`} />
        {shown.length === 0 ? (
          <Empty>{invoices.length === 0 ? 'No invoices raised for this project yet.' : 'Nothing matches.'}</Empty>
        ) : (
          <div className="table-scroll">
            <table className="data compact-list">
              <thead>
                <tr>
                  <th></th>
                  <SortableTh label="Date" sortKey="date" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                  <SortableTh label="ID" sortKey="id" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                  <th>Amount</th>
                  <th>GST</th>
                  <th>TDS</th>
                  <SortableTh label="Net (ex GST)" sortKey="net" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
                  <SortableTh label="Received" sortKey="received" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
                  <SortableTh label="Due" sortKey="due" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {(sorted ?? []).map((i) => {
                  const own = paymentsOf(i)
                  const status = effectiveStatus(i, own)
                  const due = i.status === 'sent' ? dueAmount(i, own) : 0
                  return (
                    <RecordRow
                      key={i.id}
                      expanded={invoiceRows.isOpen(i.id)}
                      onToggle={() => invoiceRows.toggle(i.id)}
                      colSpan={11}
                      details={<RecordDetails sourceTable="invoices" sourceId={i.id} />}
                    >
                      <td>{i.invoice_date ? fmtDate(i.invoice_date) : '—'}</td>
                      <td>
                        {i.display_id ?? '—'}
                        {i.invoice_number && <div className="retention-note">No. {i.invoice_number}</div>}
                      </td>
                      <td className="amt">{fmt(i.amount)}</td>
                      <td className="amt">{fmt(gstAmt(i))}</td>
                      <td className="amt">{tdsAmt(i) ? fmt(tdsAmt(i)) : '—'}</td>
                      <td className="amt">{fmt(netPayableExGst(i))}</td>
                      <td className="amt">{fmt(totalPaid(own))}</td>
                      <td className={due > 0.005 ? 'amt amt-due' : 'amt'}>{fmt(due)}</td>
                      <td>
                        <span className={`badge ${status}`}>{status}</span>
                      </td>
                    </RecordRow>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <h3 className="hub-h3">Receipts from the client</h3>
        <ListSummary count={receipts.length} total={receiptsTotal} label="Received" />
        {receipts.length === 0 ? (
          <Empty>No payments received against this project's invoices yet.</Empty>
        ) : (
          <div className="table-scroll">
            <table className="data compact-list">
              <thead>
                <tr>
                  <th></th>
                  <th>Date</th>
                  <th>ID</th>
                  <th>Invoice</th>
                  <th>Account</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {receipts.map((p) => (
                  <RecordRow
                    key={p.id}
                    expanded={receiptRows.isOpen(p.id)}
                    onToggle={() => receiptRows.toggle(p.id)}
                    colSpan={7}
                    details={<RecordDetails sourceTable="invoice_payments" sourceId={p.id} />}
                  >
                    <td>{fmtDate(p.date)}</td>
                    <td>{p.display_id ?? '—'}</td>
                    <td>{invoiceById.get(p.invoice_id)?.display_id ?? '—'}</td>
                    <td>{bankName(p.bank_account_id)}</td>
                    <td className="amt">{fmt(p.amount)}</td>
                  </RecordRow>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

// ───────────────────────────── Team and wages ─────────────────────────────

export interface CrewRow {
  staffId: string
  name: string
  days: number
  amount: number
  first: string
  last: string
}

export function TeamTab({
  supervisors,
  crew,
  defaultStaff,
}: {
  supervisors: { id: string; name: string }[]
  crew: CrewRow[]
  /** Staff whose home project is this one. */
  defaultStaff: { id: string; name: string; daily_rate: number; phone: string | null }[]
}) {
  const total = crew.reduce((s, r) => s + r.amount, 0)
  const days = crew.reduce((s, r) => s + r.days, 0)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div>
        <h3 className="hub-h3">Supervisors on this project</h3>
        {supervisors.length === 0 ? (
          <Empty>No supervisor is assigned to this project.</Empty>
        ) : (
          <div className="hub-chips">
            {supervisors.map((s) => (
              <span key={s.id} className="badge draft">
                {s.name}
              </span>
            ))}
          </div>
        )}
      </div>

      <div>
        <h3 className="hub-h3">Crew and wages</h3>
        <div className="note" style={{ marginTop: 0 }}>
          Wages for the days each person actually worked on this project, at their daily rate, as payroll works it out.
        </div>
        <ListSummary count={crew.length} total={total} label="Wages" extra={`${days} worked days`} />
        {crew.length === 0 ? (
          <Empty>No worked days are attributed to this project yet.</Empty>
        ) : (
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th style={{ textAlign: 'right' }}>Days</th>
                  <th>First day</th>
                  <th>Last day</th>
                  <th style={{ textAlign: 'right' }}>Wages</th>
                </tr>
              </thead>
              <tbody>
                {crew.map((r) => (
                  <tr key={r.staffId}>
                    <td>{r.name}</td>
                    <td className="amt">{r.days}</td>
                    <td>{fmtDate(r.first)}</td>
                    <td>{fmtDate(r.last)}</td>
                    <td className="amt">{fmt(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {defaultStaff.length > 0 && (
        <div>
          <h3 className="hub-h3">Staff based on this project</h3>
          <div className="note" style={{ marginTop: 0 }}>
            Their home project is set to this one, so they count here on days with no other site recorded.
          </div>
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th style={{ textAlign: 'right' }}>Daily rate</th>
                </tr>
              </thead>
              <tbody>
                {defaultStaff.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>{s.phone ?? '—'}</td>
                    <td className="amt">{fmt(s.daily_rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

// ───────────────────────────── Trips ─────────────────────────────

export function TripsTab({ trips, tripTotal, travelerName }: { trips: TripRowT[]; tripTotal: (id: string) => number; travelerName: (id: string) => string }) {
  const openRows = useOpenRows()
  const total = trips.reduce((s, t) => s + tripTotal(t.id), 0)
  return (
    <div>
      <ListSummary count={trips.length} total={total} label="Spent on trips" />
      {trips.length === 0 ? (
        <Empty>No trips are linked to this project.</Empty>
      ) : (
        <div className="table-scroll">
          <table className="data compact-list">
            <thead>
              <tr>
                <th></th>
                <th>ID</th>
                <th>Trip</th>
                <th>Traveler</th>
                <th>Dates</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Spent</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {trips.map((t) => (
                <RecordRow
                  key={t.id}
                  expanded={openRows.isOpen(t.id)}
                  onToggle={() => openRows.toggle(t.id)}
                  colSpan={8}
                  details={<RecordDetails sourceTable="trips" sourceId={t.id} />}
                >
                  <td>{t.display_id ?? '—'}</td>
                  <td>{t.name}</td>
                  <td>{travelerName(t.traveler_id)}</td>
                  <td>
                    {fmtDate(t.start_date)}
                    {t.end_date ? ` – ${fmtDate(t.end_date)}` : ''}
                  </td>
                  <td>
                    <span className={t.status === 'open' ? 'badge sent' : 'badge paid'}>{t.status}</span>
                  </td>
                  <td className="amt">{fmt(tripTotal(t.id))}</td>
                </RecordRow>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
