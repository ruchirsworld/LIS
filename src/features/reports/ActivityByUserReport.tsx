import { Fragment, useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { SearchableSelect } from '../../components/SearchableSelect'
import { TableScroll } from '../../components/TableScroll'
import { Pagination } from '../../components/Pagination'
import { Modal } from '../../components/Modal'
import { Button, CostCentreTag, EmptyState, InitialsBadge, TableSkeleton, costCentreKind } from '../../components/ui'
import { usePagination } from '../../lib/usePagination'
import { useSort } from '../../lib/useSort'
import { SortableTh } from '../../components/SortableTh'
import { fmt, fmtDate } from '../../lib/calc/format'
import { resolveEntryTarget } from '../../lib/entryTarget'
import { toast } from '../../lib/feedback'
import { useGoTo } from '../../lib/navContext'
import { useProfiles } from '../../lib/queries/admin'
import { useActivityFeed, useEntryRemarks, type FeedRow } from '../../lib/queries/activityFeed'
import { useMediaQuery } from '../../lib/useMediaQuery'
import { RowMenu } from '../../components/RowMenu'
import { RecordPanel } from './RecordPanel'
import { useRemoveVendorPayment } from '../purchases/useRemoveVendorPayment'
import { EditEntryModal } from './EditEntryModal'
import { confirmAction } from '../../lib/feedback'
import { refreshAfterTrash, trashRecord, type TrashTable } from '../../lib/queries/trash'
import { useQueryClient } from '@tanstack/react-query'
import { useSetReviewed } from '../../lib/queries/reviews'
import { useAuth } from '../../lib/auth'
import { useUpdateExpense } from '../../lib/queries/expenses'
import { useUpdateVendorBillPayment } from '../../lib/queries/purchases'
import { getErrorMessage } from '../../lib/errors'
import type { DateRange } from '../../lib/calc/reportPeriod'
import type { ExportSection } from '../../lib/export/report'
import { ReportExportButtons } from './ReportExportButtons'
import { TableSearch, matchesSearch } from '../../components/TableSearch'
import { PeriodFilterToggle } from '../../components/PeriodFilterToggle'
import { RecordDetails, canShowRecord } from './RecordDetailModal'
import { RecordRow, useOpenRows } from '../../components/RecordRow'
import { DailySummaryCard } from './DailySummaryCard'

const COLS = 11

/** The tick: has someone looked at this entry and found it right? Anyone in the back office can tick or untick. */
function CheckTick({ row }: { row: FeedRow }) {
  const set = useSetReviewed(row.source_table, row.source_id)
  const checked = !!row.checked_at
  return (
    <button
      type="button"
      className={checked ? 'check-tick checked' : 'check-tick'}
      aria-pressed={checked}
      aria-label={checked ? 'Checked. Click to remove the tick' : 'Not checked. Click to tick'}
      title={checked ? 'Checked' : 'Not checked yet'}
      disabled={set.isPending}
      onClick={async () => {
        try {
          await set.mutateAsync(!checked)
        } catch (err) {
          toast('error', getErrorMessage(err, 'Could not save the tick.'))
        }
      }}
    >
      {checked ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : null}
    </button>
  )
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })

/** Everything entered, in every module, newest first, with who entered it and on whose behalf. For one person it covers both what they
 * entered and what was entered for them. */
export function ActivityByUserReport() {
  const [range, setRange] = useState<DateRange | null>(null)
  const goTo = useGoTo()
  const { profile: me } = useAuth()
  const isAdmin = me?.role === 'admin'
  const { data: profiles } = useProfiles()
  const updateExpense = useUpdateExpense()
  const updatePayment = useUpdateVendorBillPayment()
  const [userId, setUserId] = useState('')
  const [byRecorded, setByRecorded] = useState(true)
  const [kind, setKind] = useState('')
  const [onlyUnchecked, setOnlyUnchecked] = useState(false)
  const [onlyReimbursable, setOnlyReimbursable] = useState(false)
  const [search, setSearch] = useState('')
  const [changing, setChanging] = useState<FeedRow | null>(null)
  const [newOwed, setNewOwed] = useState('')
  const openRows = useOpenRows()
  // In a narrow window (a phone, or half a laptop screen) each entry is a card instead of a table row.
  const compact = useMediaQuery('(max-width: 900px)')
  const [panelRow, setPanelRow] = useState<FeedRow | null>(null)
  // An Admin can change or delete an entry here, in a popup, without leaving the page.
  const [editingRow, setEditingRow] = useState<FeedRow | null>(null)
  const queryClient = useQueryClient()
  const TRASHABLE = ['expenses', 'expense_reimbursements', 'capital_transactions', 'transfers', 'other_receipts', 'loans', 'loan_payments']
  const removeVendorPayment = useRemoveVendorPayment()
  // A vendor payment has no Trash: it is deleted for good, after its own warning.
  const canDelete = (r: FeedRow) => isAdmin && (TRASHABLE.includes(r.source_table) || r.source_table === 'vendor_bill_payments')

  async function deleteRow(r: FeedRow) {
    if (r.source_table === 'vendor_bill_payments') {
      await removeVendorPayment(r.source_id)
      return
    }
    const ok = await confirmAction({
      title: 'Delete this entry?',
      message: `${r.display_id ?? 'This entry'}${r.amount === null ? '' : ` of ${fmt(r.amount)}`} dated ${fmtDate(r.activity_date)}. It moves to the Trash and can be restored.`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    try {
      await trashRecord(r.source_table as TrashTable, r.source_id, { qc: queryClient })
      refreshAfterTrash(queryClient)
    } catch (err) {
      toast('error', getErrorMessage(err, 'Could not delete.'))
    }
  }
  const asLine = (r: FeedRow) => ({
    description: r.description ?? r.kind,
    date: r.activity_date,
    deposit: r.direction === 'in' ? Number(r.amount ?? 0) : 0,
    withdrawal: r.direction === 'out' ? Number(r.amount ?? 0) : 0,
    sourceTable: r.source_table,
    sourceId: r.source_id,
  })
  const { data, isLoading, error } = useActivityFeed(userId || null, range, byRecorded)

  const nameOf = (id: string | null | undefined) => (id ? profiles?.find((p) => p.id === id)?.name ?? '—' : '')
  const person = profiles?.find((p) => p.id === userId)
  /** Who a reimbursable entry is to be paid back: the person named, else whoever entered an expense. */
  const owedTo = (r: FeedRow): string | null => (r.reimbursable ? r.reimburse_to ?? (r.source_table === 'expenses' ? r.entered_by : null) : null)
  const canChangeOwed = (r: FeedRow) => isAdmin && r.reimbursable && (r.source_table === 'expenses' || r.source_table === 'vendor_bill_payments')

  const rows = data ?? []
  const kinds = useMemo(() => [...new Set(rows.map((r) => r.kind))].sort(), [rows])
  const shown = rows.filter(
    (r) =>
      (!kind || r.kind === kind) &&
      (!onlyUnchecked || !r.checked_at) &&
      (!onlyReimbursable || r.reimbursable) &&
      matchesSearch(search, [r.display_id, r.description, r.kind, r.activity_date, r.recorded_at.slice(0, 10), r.amount, r.cost_center, r.project_name, r.trip_name, nameOf(r.entered_by), nameOf(r.on_behalf_of)])
  )
  // Latest transaction date first to begin with; the Entered on, Date, Module and Amount headings sort the list either way.
  const { sorted, sortKey, direction, toggleSort } = useSort(
    shown,
    { entered: (r) => r.recorded_at, date: (r) => r.activity_date, module: (r) => r.kind, amount: (r) => (r.amount === null ? null : Number(r.amount)) },
    'date',
    'desc'
  )
  const { pageRows, page, setPage, totalPages, totalCount } = usePagination(sorted ?? shown, `${search}|${kind}|${onlyUnchecked}|${onlyReimbursable}|${userId}|${sortKey}|${direction}`)

  // Grouped by the month of the transaction's own date (not when it was entered): a heading per month with its count and money in and out.
  // Within a month the rows keep the chosen order. Every month starts folded; a search opens them all. Sorting by module or amount shows one plain list.
  const [groupByMonth, setGroupByMonth] = useState(true)
  const [openMonths, setOpenMonths] = useState<Set<string>>(new Set())
  const grouped = groupByMonth && (sortKey === 'entered' || sortKey === 'date')
  const monthOf = (r: FeedRow) => r.activity_date.slice(0, 7)
  const monthFolded = (month: string) => !search && !openMonths.has(month)
  const monthTotals = (month: string) => {
    const list = shown.filter((r) => monthOf(r) === month)
    const sum = (d: string) => list.filter((r) => r.direction === d).reduce((s, r) => s + Number(r.amount ?? 0), 0)
    return { count: list.length, moneyIn: sum('in'), moneyOut: sum('out') }
  }
  const monthLabel = (month: string) => new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
  // Months run newest first (or oldest first when the order is reversed); the sort is stable, so each month keeps the order chosen.
  const visibleRows = (grouped ? (sorted ?? shown) : pageRows ?? []).filter((r) => !grouped || !monthFolded(monthOf(r)))
  const { data: remarks } = useEntryRemarks(visibleRows, compact)
  const listRows = grouped
    ? [...(sorted ?? shown)].sort((a, b) => (direction === 'desc' ? monthOf(b).localeCompare(monthOf(a)) : monthOf(a).localeCompare(monthOf(b))))
    : pageRows
  const uncheckedCount = rows.filter((r) => !r.checked_at).length

  async function openScreen(r: FeedRow) {
    const target = await resolveEntryTarget(r.source_table, r.source_id, r.activity_date)
    if (!target || !goTo) {
      toast('info', `I cannot open this one directly. Look for it dated ${fmtDate(r.activity_date)} in its own screen.`)
      return
    }
    goTo(target.tab, { costCenter: target.costCenter, filter: target.filter })
  }

  async function saveOwed() {
    if (!changing) return
    try {
      if (changing.source_table === 'expenses') await updateExpense.mutateAsync({ id: changing.source_id, patch: { reimburse_to: newOwed || null } })
      else await updatePayment.mutateAsync({ id: changing.source_id, patch: { paid_by: newOwed || null } })
      setChanging(null)
    } catch (err) {
      toast('error', getErrorMessage(err, 'Could not change who this is reimbursed to.'))
    }
  }

  const whereText = (r: FeedRow) => [r.project_name, r.trip_name].filter(Boolean).join(' · ')

  const sections: ExportSection[] = [
    {
      title: person ? `Entries by or for ${person.name}` : 'All entries',
      columns: ['Entered on', 'Date', 'Type', 'ID', 'Details', 'Cost centre / project / trip', 'Amount', 'Entered by', 'On behalf of', 'Checked'],
      rows: shown.map((r) => [
        `${fmtDate(r.recorded_at.slice(0, 10))} ${timeOf(r.recorded_at)}`,
        fmtDate(r.activity_date),
        r.kind,
        r.display_id ?? '',
        r.description ?? '',
        [r.cost_center, whereText(r)].filter(Boolean).join(' · '),
        r.amount ?? '',
        nameOf(r.entered_by),
        nameOf(r.on_behalf_of),
        r.checked_at ? 'Yes' : 'No',
      ]),
      numericColumns: [6],
    },
  ]

  return (
    <div className="report-panel">
      <DailySummaryCard />

      <div className="toolbar">
        <div className="toolbar-group toolbar-fill">
          <PeriodFilterToggle range={range} onChange={setRange} />
          <div className="field" style={{ flex: '0 1 220px', minWidth: 160 }}>
            <label>Person</label>
            <SearchableSelect
              items={profiles}
              value={userId}
              onChange={setUserId}
              getId={(p) => p.id}
              getLabel={(p) => `${p.name} (${p.role})`}
              placeholder="— Everyone —"
            />
          </div>
          <div className="field" style={{ flex: '0 1 170px' }}>
            <label htmlFor="act-kind">Module</label>
            <select id="act-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">All modules</option>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ flex: '0 1 170px' }}>
            <label htmlFor="act-by">Dates are for</label>
            <select id="act-by" value={byRecorded ? 'recorded' : 'entry'} onChange={(e) => setByRecorded(e.target.value === 'recorded')}>
              <option value="recorded">Day it was entered</option>
              <option value="entry">Date of the entry</option>
            </select>
          </div>
          <label className="check-inline" style={{ alignSelf: 'flex-end', paddingBottom: 8 }}>
            <input type="checkbox" checked={groupByMonth} onChange={(e) => setGroupByMonth(e.target.checked)} />
            Group by month
          </label>
          <label className="check-inline" style={{ alignSelf: 'flex-end', paddingBottom: 8 }}>
            <input type="checkbox" checked={onlyUnchecked} onChange={(e) => setOnlyUnchecked(e.target.checked)} />
            Unchecked only{rows.length > 0 ? ` (${uncheckedCount})` : ''}
          </label>
          <label className="check-inline" style={{ alignSelf: 'flex-end', paddingBottom: 8 }}>
            <input type="checkbox" checked={onlyReimbursable} onChange={(e) => setOnlyReimbursable(e.target.checked)} />
            To be reimbursed only{rows.length > 0 ? ` (${rows.filter((r) => r.reimbursable).length})` : ''}
          </label>
          <TableSearch value={search} onChange={setSearch} inline />
        </div>
        <ReportExportButtons title="Activity by user" sections={sections} range={range} iconOnly style={{ marginTop: 0 }} fileNamePrefix={`Activity_${person?.name ?? 'all'}`} />
      </div>

      {isLoading && <TableSkeleton rows={6} columns={6} />}
      {error && <div className="note" style={{ color: 'var(--error)' }}>Could not load this list. Please try again.</div>}
      {data && shown.length === 0 && <EmptyState title="Nothing to show">No entries match these filters.</EmptyState>}

      {data && shown.length > 0 && (
        <>
          <div className="note" style={{ fontWeight: 600 }}>
            {totalCount} entr{totalCount === 1 ? 'y' : 'ies'}, sorted by {sortKey === 'date' ? 'date' : sortKey === 'amount' ? 'amount' : sortKey === 'module' ? 'module' : 'when entered'} ({sortKey === 'module' ? (direction === 'desc' ? 'Z to A' : 'A to Z') : direction === 'desc' ? (sortKey === 'amount' ? 'largest first' : 'newest first') : sortKey === 'amount' ? 'smallest first' : 'oldest first'}).
          </div>
          {compact ? (
            <div className="act-cards">
              {(listRows ?? []).map((r, idx) => {
                const month = monthOf(r)
                const isNewMonth = grouped && (idx === 0 || monthOf((listRows ?? [])[idx - 1]) !== month)
                const folded = grouped && monthFolded(month)
                const totals = isNewMonth ? monthTotals(month) : null
                const owed = owedTo(r)
                const ccKind = costCentreKind(r.cost_center)
                const remark = remarks?.get(r.source_id)
                const menu = [
                  ...(isAdmin ? [{ label: 'Edit', onClick: () => setEditingRow(r) }] : []),
                  ...(canDelete(r) ? [{ label: 'Delete', onClick: () => void deleteRow(r) }] : []),
                  { label: 'Open its screen', onClick: () => void openScreen(r) },
                  ...(canChangeOwed(r) ? [{ label: 'Change who is reimbursed', onClick: () => { setChanging(r); setNewOwed(owed ?? '') } }] : []),
                ]
                return (
                  <Fragment key={`${r.source_table}-${r.source_id}`}>
                    {totals && (
                      <button type="button" className="act-month" onClick={() => setOpenMonths((cur) => { const next = new Set(cur); if (next.has(month)) next.delete(month); else next.add(month); return next })}>
                        <span>
                          <span className="act-month-arrow">{folded ? '▸' : '▾'}</span>
                          {monthLabel(month)}
                        </span>
                        <span className="act-month-sum">
                          {[`${totals.count} entr${totals.count === 1 ? 'y' : 'ies'}`, totals.moneyIn ? `in ${fmt(totals.moneyIn)}` : '', totals.moneyOut ? `out ${fmt(totals.moneyOut)}` : ''].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                    )}
                    {!folded && (
                      <div className={r.reimbursable ? 'act-card act-card-reimb' : 'act-card'}>
                        <div className="act-r1">
                          <CheckTick row={r} />
                          <span className="act-amt">{r.amount === null ? '—' : fmt(r.amount)}</span>
                          <span className="act-date">{fmtDate(r.activity_date)}</span>
                          <span className="act-cc">
                            {ccKind && <CostCentreTag kind={ccKind} />}
                            {whereText(r) && <span className="act-where">{whereText(r)}</span>}
                          </span>
                          <RowMenu items={menu} />
                        </div>
                        <button type="button" className="act-r2" onClick={() => setPanelRow(r)} aria-label={`Open ${r.display_id ?? 'this entry'}`}>
                          <span className="tag">{r.kind}</span>
                          <span className="act-desc">
                            {r.display_id && <span className="mono act-id">{r.display_id}</span>}
                            {r.description}
                            {owed && <InitialsBadge name={nameOf(owed)} title={`To be reimbursed to ${nameOf(owed)}`} />}
                          </span>
                          {remark && <span className="act-remark">{remark}</span>}
                        </button>
                        <div className="act-r3">
                          <span>
                            Entered {fmtDate(r.recorded_at.slice(0, 10))}, {timeOf(r.recorded_at)}
                          </span>
                          {r.entered_by && <span>by {nameOf(r.entered_by)}</span>}
                          {r.on_behalf_of && <span>for {nameOf(r.on_behalf_of)}</span>}
                        </div>
                      </div>
                    )}
                  </Fragment>
                )
              })}
            </div>
          ) : (
          <TableScroll>
            <table className="data">
              <thead>
                <tr>
                  <th title="Tick when you have checked the entry">Checked</th>
                  <th></th>
                  <SortableTh label="Entered on" sortKey="entered" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                  <SortableTh label="Date" sortKey="date" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                  <SortableTh label="Module" sortKey="module" activeKey={sortKey} direction={direction} onSort={toggleSort} />
                  <th>Description</th>
                  <th>Cost centre / project / trip</th>
                  <SortableTh label="Amount" sortKey="amount" activeKey={sortKey} direction={direction} onSort={toggleSort} align="right" />
                  <th>Entered by</th>
                  <th>On behalf of</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {listRows?.map((r, idx) => {
                  const month = monthOf(r)
                  const isNewMonth = grouped && (idx === 0 || monthOf((listRows ?? [])[idx - 1]) !== month)
                  const folded = grouped && monthFolded(month)
                  const totals = isNewMonth ? monthTotals(month) : null
                  const key = `${r.source_table}-${r.source_id}`
                  const owed = owedTo(r)
                  const ccKind = costCentreKind(r.cost_center)
                  return (
                    <Fragment key={key}>
                    {totals && (
                      <tr className="expense-month-group-row" onClick={() => setOpenMonths((cur) => { const next = new Set(cur); if (next.has(month)) next.delete(month); else next.add(month); return next })} style={{ cursor: 'pointer' }}>
                        <td colSpan={COLS}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                            <span>
                              <span style={{ display: 'inline-block', width: 16, fontSize: 12, opacity: 0.6 }}>{folded ? '▸' : '▾'}</span>
                              {monthLabel(month)}
                            </span>
                            <span style={{ whiteSpace: 'nowrap', fontSize: 13, fontWeight: 600 }}>
                              {[`${totals.count} entr${totals.count === 1 ? 'y' : 'ies'}`, totals.moneyIn ? `in ${fmt(totals.moneyIn)}` : '', totals.moneyOut ? `out ${fmt(totals.moneyOut)}` : ''].filter(Boolean).join(' · ')}
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}
                    {!folded && (
                    <RecordRow
                      key={key}
                      expanded={openRows.isOpen(key)}
                      onToggle={() => openRows.toggle(key)}
                      colSpan={COLS}
                      leading={<CheckTick row={r} />}
                      details={
                        canShowRecord(r.source_table) ? (
                          <RecordDetails sourceTable={r.source_table} sourceId={r.source_id} recordedBy={nameOf(r.entered_by)} />
                        ) : (
                          <div className="note">No more details are kept for this kind of entry.</div>
                        )
                      }
                      onEdit={isAdmin ? () => setEditingRow(r) : () => void openScreen(r)}
                      onDelete={canDelete(r) ? () => void deleteRow(r) : undefined}
                      extraItems={
                        canChangeOwed(r)
                          ? [
                              {
                                label: 'Change who is reimbursed',
                                onClick: () => {
                                  setChanging(r)
                                  setNewOwed(owed ?? '')
                                },
                              },
                            ]
                          : undefined
                      }
                      className={r.reimbursable ? 'row-reimb' : undefined}
                      title={r.reimbursable ? 'Recorded as reimbursement' : undefined}
                    >
                      <td className="act-entered">
                        {fmtDate(r.recorded_at.slice(0, 10))}
                        <div>{timeOf(r.recorded_at)}</div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.activity_date)}</td>
                      <td>
                        <span className="tag">{r.kind}</span>
                      </td>
                      <td>
                        {r.display_id && <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>{r.display_id} </span>}
                        {r.description}
                        {owed && (
                          <span style={{ marginLeft: 6 }}>
                            <InitialsBadge name={nameOf(owed)} title={`To be reimbursed to ${nameOf(owed)}`} />
                          </span>
                        )}
                      </td>
                      <td>
                        {ccKind && <CostCentreTag kind={ccKind} />} {whereText(r)}
                      </td>
                      <td className="amt">{r.amount === null ? '' : fmt(r.amount)}</td>
                      <td>{nameOf(r.entered_by)}</td>
                      <td>{nameOf(r.on_behalf_of)}</td>
                    </RecordRow>
                    )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </TableScroll>
          )}
          {!grouped && <Pagination page={page} totalPages={totalPages} totalCount={totalCount} onChange={setPage} />}
        </>
      )}

      {panelRow && (
        <RecordPanel
          sourceTable={panelRow.source_table}
          sourceId={panelRow.source_id}
          onClose={() => setPanelRow(null)}
          onEdit={() => {
            const r = panelRow
            setPanelRow(null)
            if (isAdmin) setEditingRow(r)
            else void openScreen(r)
          }}
          onDelete={canDelete(panelRow) ? () => void deleteRow(panelRow) : undefined}
        />
      )}
      {editingRow && (
        <EditEntryModal
          context="list"
          line={asLine(editingRow)}
          onClose={() => setEditingRow(null)}
          onOpenScreen={() => {
            const r = editingRow
            setEditingRow(null)
            void openScreen(r)
          }}
        />
      )}
      {changing && (
        <Modal title="Who is this reimbursed to?" onClose={() => setChanging(null)}>
          <p style={{ marginTop: 0 }}>
            {changing.display_id} {changing.description} · {changing.amount === null ? '' : fmt(changing.amount)}
          </p>
          <div className="field">
            <label>Reimburse to</label>
            <SearchableSelect items={profiles} value={newOwed} onChange={setNewOwed} getId={(p) => p.id} getLabel={(p) => p.name} placeholder="— Whoever entered it —" />
          </div>
          <div className="save-actions">
            <Button type="button" variant="secondary" onClick={() => setChanging(null)}>
              Cancel
            </Button>
            <Button type="button" onClick={saveOwed}>
              Save
            </Button>
          </div>
        </Modal>
      )}
    </div>
  )
}
