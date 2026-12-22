import { useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button, KpiCard } from '../../components/ui'
import { CurrencyInput } from '../../components/CurrencyInput'
import { Modal } from '../../components/Modal'
import { useAuth } from '../../lib/auth'
import { getErrorMessage } from '../../lib/errors'
import { confirmAction, toast } from '../../lib/feedback'
import { RecordPanel } from '../reports/RecordPanel'
import { ReportExportButtons } from '../reports/ReportExportButtons'
import type { ExportSection } from '../../lib/export/report'
import { useProjects, useClients, useVendors, useExpenseSubHeads, useStaff, useBankAccounts } from '../../lib/queries/masters'
import { useProfiles, useProjectSupervisors, useUpdateProject } from '../../lib/queries/admin'
import { useExpenses } from '../../lib/queries/expenses'
import { useVendorBills, useVendorBillPayments } from '../../lib/queries/purchases'
import { useInvoices, useInvoicePayments } from '../../lib/queries/invoices'
import { useAllStaffAttendance, useAllStaffProjectAssignments } from '../../lib/queries/teamTracking'
import { useHolidays } from '../../lib/queries/hr'
import { useTrips } from '../../lib/queries/trips'
import { fmt, fmtDate, parseINR } from '../../lib/calc/format'
import { billDue, billPaid, billTotal } from '../../lib/calc/vendorBills'
import { dueAmount, effectiveStatus, gstAmt, netPayableExGst, tdsAmt, totalPaid } from '../../lib/calc/invoices'
import { PROJECT_STATUSES, projectStatusLabel, projectStatusPatch, projectWageDays, type ProjectStatus } from '../../lib/calc/projects'
import { budgetStatus, costBySubHead, latestActivity, marginPct, monthlyCost, type ActivityItem, type CostItem } from '../../lib/calc/projectHub'
import { clientLabel } from '../../lib/labels'
import { ExpensesTab, InvoicesTab, PurchasesTab, TeamTab, TripsTab, type CrewRow } from './ProjectLists'

type HubTab = 'overview' | 'expenses' | 'purchases' | 'invoices' | 'team' | 'trips'

const todayStr = () => new Date().toISOString().slice(0, 10)

function monthName(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/** A horizontal bar showing `value` out of `of` (the bar is held to 100% so an overspend does not run off the card). */
function Bar({ value, of, tone }: { value: number; of: number; tone?: 'good' | 'warn' | 'danger' | null }) {
  const pct = of > 0 ? Math.max(0, Math.min(100, (value / of) * 100)) : 0
  return (
    <div className="hub-bar" role="img" aria-label={`${Math.round(pct)}%`}>
      <div className={`hub-bar-fill${tone ? ` ${tone}` : ''}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

function Card({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="hub-card">
      <h3 className="hub-h3">{title}</h3>
      {note && <div className="note" style={{ marginTop: 0 }}>{note}</div>}
      {children}
    </section>
  )
}

/** Change the contract value and the budget of a project. Empty or zero clears the figure. */
function EditFiguresModal({ project, onClose }: { project: { id: string; name: string; budget: number | null; value_ex_gst: number | null }; onClose: () => void }) {
  const update = useUpdateProject()
  const [contract, setContract] = useState(project.value_ex_gst != null ? String(project.value_ex_gst) : '0')
  const [budget, setBudget] = useState(project.budget != null ? String(project.budget) : '0')
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setError(null)
    try {
      await update.mutateAsync({ id: project.id, patch: { value_ex_gst: parseINR(contract) || null, budget: parseINR(budget) || null } })
      onClose()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not save the changes.'))
    }
  }

  return (
    <Modal title={`${project.name}: contract value and budget`} onClose={onClose}>
      <div className="form-grid">
        <div className="field full">
          <label>Contract value, excluding GST (₹)</label>
          <CurrencyInput value={contract} onValueChange={setContract} />
        </div>
        <div className="field full">
          <label>Budget (₹)</label>
          <CurrencyInput value={budget} onValueChange={setBudget} />
        </div>
        <div className="note full" style={{ margin: 0 }}>
          The contract value is what the client agreed to pay, before GST. The budget is the most you plan to spend on the project. Leave a figure at 0 to clear it.
        </div>
        {error && (
          <div className="note full" style={{ color: 'var(--red)', margin: 0 }}>
            {error}
          </div>
        )}
        <div className="field full" style={{ display: 'flex', gap: 8 }}>
          <Button type="button" disabled={update.isPending} onClick={() => void save()}>
            {update.isPending ? 'Saving…' : 'Save'}
          </Button>
          <Button type="button" variant="secondary" disabled={update.isPending} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function ProjectHub({ project }: { project: NonNullable<ReturnType<typeof useProjects>['data']>[number] }) {
  const id = project.id
  const today = todayStr()
  const [tab, setTab] = useState<HubTab>('overview')
  const [openRecord, setOpenRecord] = useState<{ table: string; id: string } | null>(null)
  // Only an Admin changes the contract value and the budget.
  const isAdmin = useAuth().profile?.role === 'admin'
  const [editingFigures, setEditingFigures] = useState(false)
  // Admin and CXO, the two who can open this page, can both change the status.
  const statusUpdate = useUpdateProject()

  async function changeStatus(next: ProjectStatus) {
    // Leaving Active takes the project out of the entry forms, so ask first.
    if (project.status === 'active') {
      const label = projectStatusLabel(next)
      const ok = await confirmAction({
        title: `Change status to ${label}`,
        message: `Change ${project.name} to ${label}? Only Active projects are offered for new expenses, invoices, vendor bills and claims. Its existing records stay.`,
        confirmLabel: `Change to ${label}`,
      })
      if (!ok) return
    }
    try {
      await statusUpdate.mutateAsync({ id, patch: projectStatusPatch(next, today, project) })
    } catch (err) {
      toast('error', getErrorMessage(err, 'Could not change the status.'))
    }
  }

  const { data: clients } = useClients()
  const { data: vendors } = useVendors()
  const { data: subHeads } = useExpenseSubHeads()
  const { data: staff } = useStaff()
  const { data: banks } = useBankAccounts()
  const { data: profiles } = useProfiles()
  const { data: supervisorLinks } = useProjectSupervisors(id)
  const { data: approvedAll } = useExpenses(null)
  const { data: pendingAll } = useExpenses(null, 'pending')
  const { data: billsAll } = useVendorBills(null)
  const { data: billPaymentsAll } = useVendorBillPayments()
  const { data: invoicesAll } = useInvoices(null)
  const { data: invoicePaymentsAll } = useInvoicePayments()
  const { data: attendance } = useAllStaffAttendance()
  const { data: assignments } = useAllStaffProjectAssignments()
  const { data: holidays } = useHolidays()
  const { data: tripsAll } = useTrips()

  const client = clients?.find((c) => c.id === project.client_id)
  const subHeadName = (sid: string | null) => (sid ? subHeads?.find((s) => s.id === sid)?.name : undefined) ?? 'Uncategorized'
  const vendorName = (vid: string | null) => (vid ? vendors?.find((v) => v.id === vid)?.name ?? '—' : '—')

  // Everything linked to this project.
  const expenses = useMemo(() => (approvedAll ?? []).filter((e) => e.project_id === id), [approvedAll, id])
  const pending = useMemo(() => (pendingAll ?? []).filter((e) => e.project_id === id), [pendingAll, id])
  const bills = useMemo(() => (billsAll ?? []).filter((b) => b.project_id === id), [billsAll, id])
  const billPayments = useMemo(() => {
    const ids = new Set(bills.map((b) => b.id))
    return (billPaymentsAll ?? []).filter((p) => ids.has(p.bill_id))
  }, [billsAll, billPaymentsAll, id]) // eslint-disable-line react-hooks/exhaustive-deps
  const invoices = useMemo(() => (invoicesAll ?? []).filter((i) => i.project_id === id), [invoicesAll, id])
  const invoicePayments = useMemo(() => {
    const ids = new Set(invoices.map((i) => i.id))
    return (invoicePaymentsAll ?? []).filter((p) => ids.has(p.invoice_id))
  }, [invoices, invoicePaymentsAll])
  const trips = useMemo(() => (tripsAll ?? []).filter((t) => t.project_id === id), [tripsAll, id])

  const directExpenses = expenses.filter((e) => e.cost_center !== 'Trips')
  const tripExpenses = expenses.filter((e) => e.cost_center === 'Trips')

  // Wages for the days the crew actually worked this project (the same rule payroll and the Team Calendar use).
  const wageDays = useMemo(
    () =>
      projectWageDays(id, today, staff ?? [], attendance ?? [], assignments ?? [], new Set((holidays ?? []).map((h) => h.date)), '2000-01-01', today),
    [id, today, staff, attendance, assignments, holidays]
  )
  const crew: CrewRow[] = useMemo(() => {
    const m = new Map<string, CrewRow>()
    for (const d of wageDays) {
      const cur = m.get(d.staffId) ?? { staffId: d.staffId, name: d.name, days: 0, amount: 0, first: d.date, last: d.date }
      cur.days += 1
      cur.amount += d.amount
      if (d.date < cur.first) cur.first = d.date
      if (d.date > cur.last) cur.last = d.date
      m.set(d.staffId, cur)
    }
    return [...m.values()].filter((r) => r.amount > 0).sort((a, b) => b.amount - a.amount)
  }, [wageDays])

  // The figures.
  const sum = (rows: { amount: number | string | null }[]) => rows.reduce((s, r) => s + Number(r.amount || 0), 0)
  const purchasesTotal = bills.reduce((s, b) => s + billTotal(b), 0)
  const directTotal = sum(directExpenses)
  const tripTotal = sum(tripExpenses)
  const salaryTotal = crew.reduce((s, r) => s + r.amount, 0)
  const costTotal = purchasesTotal + directTotal + tripTotal + salaryTotal
  const pendingTotal = sum(pending)
  const budget = budgetStatus(project.budget, costTotal + pendingTotal)
  const sentInvoices = invoices.filter((i) => i.status === 'sent')
  const invoiced = sentInvoices.reduce((s, i) => s + netPayableExGst(i), 0)
  const received = sentInvoices.reduce((s, i) => s + totalPaid(invoicePayments.filter((p) => p.invoice_id === i.id)), 0)
  const due = invoiced - received
  const profit = invoiced - costTotal
  const margin = marginPct(invoiced, costTotal)
  const contract = project.value_ex_gst ? Number(project.value_ex_gst) : null
  const billsDue = bills.reduce((s, b) => s + Math.max(0, billDue(b, billPayments.filter((p) => p.bill_id === b.id))), 0)

  const bySubHead = costBySubHead([...bills.map((b) => ({ sub_head_id: b.sub_head_id, amount: billTotal(b) })), ...expenses.map((e) => ({ sub_head_id: e.sub_head_id, amount: Number(e.amount || 0) }))])
  const subHeadTotal = bySubHead.reduce((s, r) => s + r.amount, 0)
  const months = monthlyCost([
    ...bills.map((b): CostItem => ({ date: b.date, amount: billTotal(b), kind: 'purchase' })),
    ...directExpenses.map((e): CostItem => ({ date: e.date, amount: Number(e.amount || 0), kind: 'expense' })),
    ...tripExpenses.map((e): CostItem => ({ date: e.date, amount: Number(e.amount || 0), kind: 'trip' })),
    ...wageDays.map((d): CostItem => ({ date: d.date, amount: d.amount, kind: 'salary' })),
  ])
  const maxMonth = Math.max(0, ...months.map((m) => m.total))

  const personName = (pid: string) => profiles?.find((p) => p.id === pid)?.name ?? staff?.find((s) => s.id === pid)?.name ?? '—'
  const supervisors = (supervisorLinks ?? []).map((l) => ({ id: l.profile_id, name: profiles?.find((p) => p.id === l.profile_id)?.name ?? '—' })).sort((a, b) => a.name.localeCompare(b.name))
  const defaultStaff = (staff ?? []).filter((s) => s.default_project_id === id && !s.end_date).map((s) => ({ id: s.id, name: s.name, daily_rate: Number(s.daily_rate || 0), phone: s.phone }))
  const tripSpent = (tripId: string) => (approvedAll ?? []).filter((e) => e.trip_id === tripId).reduce((s, e) => s + Number(e.amount || 0), 0)
  const bankName = (bid: string | null) => (bid ? banks?.find((b) => b.id === bid)?.name ?? '—' : 'Cash')

  const activity = latestActivity(
    [
      ...expenses.map((e): ActivityItem => ({ date: e.date, created: e.created_at, label: e.cost_center === 'Trips' ? 'Trip expense' : 'Expense', title: e.description || e.display_id || 'Expense', amount: Number(e.amount || 0), direction: 'out', sourceTable: 'expenses', sourceId: e.id })),
      ...bills.filter((b) => b.date).map((b): ActivityItem => ({ date: b.date as string, created: b.created_at, label: 'Purchase', title: `${vendorName(b.vendor_id)}${b.description ? ` · ${b.description}` : ''}`, amount: billTotal(b), direction: 'out', sourceTable: 'vendor_bills', sourceId: b.id })),
      ...billPayments.map((p): ActivityItem => ({ date: p.date, created: p.created_at, label: 'Paid to vendor', title: vendorName(bills.find((b) => b.id === p.bill_id)?.vendor_id ?? null), amount: Number(p.amount || 0), direction: 'out', sourceTable: 'vendor_bill_payments', sourceId: p.id })),
      ...sentInvoices.filter((i) => i.invoice_date).map((i): ActivityItem => ({ date: i.invoice_date as string, created: i.created_at, label: 'Invoice raised', title: i.display_id ?? 'Invoice', amount: netPayableExGst(i), direction: 'in', sourceTable: 'invoices', sourceId: i.id })),
      ...invoicePayments.map((p): ActivityItem => ({ date: p.date, created: p.created_at, label: 'Receipt', title: invoices.find((i) => i.id === p.invoice_id)?.display_id ?? 'Payment received', amount: Number(p.amount || 0), direction: 'in', sourceTable: 'invoice_payments', sourceId: p.id })),
    ],
    10
  )

  // Full export: every list on this page.
  const exportSections: ExportSection[] = [
    {
      title: 'Summary',
      columns: ['Metric', 'Amount'],
      rows: [
        ['Contract value (ex GST)', contract ?? 0],
        ['Invoiced (ex GST)', invoiced],
        ['Received', received],
        ['Due from client', due],
        ['Budget', budget.budget ?? 0],
        ['Cost so far', costTotal],
        ['Claims waiting for approval', pendingTotal],
        ['Budget remaining', budget.remaining ?? 0],
        ['Profit', profit],
        ['Purchases', purchasesTotal],
        ['Direct expenses', directTotal],
        ['Trip-linked expenses', tripTotal],
        ['Salaries', salaryTotal],
        ['Still to pay vendors', billsDue],
      ],
    },
    {
      title: 'Cost month by month',
      columns: ['Month', 'Purchases', 'Direct expenses', 'Trip-linked', 'Salaries', 'Total'],
      rows: months.map((m) => [monthName(m.month), m.purchase, m.expense, m.trip, m.salary, m.total]),
    },
    { title: 'Cost by sub-head', columns: ['Sub-head', 'Amount'], rows: bySubHead.map((r) => [subHeadName(r.subHeadId), r.amount]) },
    {
      title: 'Expenses',
      columns: ['Date', 'ID', 'Type', 'Sub-head', 'Description', 'Amount'],
      rows: [...expenses].sort((a, b) => a.date.localeCompare(b.date)).map((e) => [fmtDate(e.date), e.display_id ?? '—', e.cost_center === 'Trips' ? 'Trip-linked' : 'Direct', subHeadName(e.sub_head_id), e.description || '—', Number(e.amount || 0)]),
    },
    {
      title: 'Purchases',
      columns: ['Date', 'ID', 'Vendor', 'Sub-head', 'Description', 'Total', 'Paid', 'Due'],
      rows: [...bills].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')).map((b) => {
        const own = billPayments.filter((p) => p.bill_id === b.id)
        return [b.date ? fmtDate(b.date) : '—', b.display_id ?? '—', vendorName(b.vendor_id), subHeadName(b.sub_head_id), b.description ?? '—', billTotal(b), billPaid(own), billDue(b, own)]
      }),
    },
    {
      title: 'Invoices',
      columns: ['Date', 'ID', 'Amount', 'GST', 'TDS', 'Net (ex GST)', 'Received', 'Due', 'Status'],
      rows: [...invoices].sort((a, b) => (a.invoice_date ?? '').localeCompare(b.invoice_date ?? '')).map((i) => {
        const own = invoicePayments.filter((p) => p.invoice_id === i.id)
        return [i.invoice_date ? fmtDate(i.invoice_date) : '—', i.display_id ?? '—', Number(i.amount || 0), gstAmt(i), tdsAmt(i), netPayableExGst(i), totalPaid(own), i.status === 'sent' ? dueAmount(i, own) : 0, effectiveStatus(i, own)]
      }),
    },
    {
      title: 'Receipts',
      columns: ['Date', 'ID', 'Invoice', 'Account', 'Amount'],
      rows: [...invoicePayments].sort((a, b) => a.date.localeCompare(b.date)).map((p) => [fmtDate(p.date), p.display_id ?? '—', invoices.find((i) => i.id === p.invoice_id)?.display_id ?? '—', bankName(p.bank_account_id), Number(p.amount || 0)]),
    },
    { title: 'Crew and wages', columns: ['Name', 'Days', 'First day', 'Last day', 'Wages'], rows: crew.map((r) => [r.name, r.days, fmtDate(r.first), fmtDate(r.last), r.amount]) },
    {
      title: 'Trips',
      columns: ['ID', 'Trip', 'Traveler', 'Start', 'End', 'Spent'],
      rows: trips.map((t) => [t.display_id ?? '—', t.name, personName(t.traveler_id), fmtDate(t.start_date), t.end_date ? fmtDate(t.end_date) : '—', tripSpent(t.id)]),
    },
  ]

  const tabs: { id: HubTab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'expenses', label: 'Expenses', count: expenses.length + pending.length },
    { id: 'purchases', label: 'Purchases', count: bills.length },
    { id: 'invoices', label: 'Invoices & receipts', count: invoices.length },
    { id: 'team', label: 'Team & wages', count: crew.length },
    { id: 'trips', label: 'Trips', count: trips.length },
  ]

  const costRows: { label: string; amount: number; tab: HubTab }[] = [
    { label: 'Purchases (vendor bills)', amount: purchasesTotal, tab: 'purchases' },
    { label: 'Direct expenses', amount: directTotal, tab: 'expenses' },
    { label: 'Trip-linked expenses', amount: tripTotal, tab: 'expenses' },
    { label: 'Salaries', amount: salaryTotal, tab: 'team' },
  ]

  return (
    <div className="hub">
      <header className="hub-head">
        <div style={{ minWidth: 0 }}>
          <div className="hub-title">
            <h2>{project.name}</h2>
            <span className={project.status === 'active' ? 'badge sent' : project.status === 'completed' ? 'badge paid' : 'badge draft'}>{projectStatusLabel(project.status)}</span>
          </div>
          <div className="hub-meta">
            <span>{clientLabel(client)}</span>
            {project.code && <span>{project.code}</span>}
            {project.project_location && <span>{project.project_location}</span>}
            <span>
              {project.start_date ? `Started ${fmtDate(project.start_date)}` : 'No start date'}
              {project.end_date ? ` · Finished ${fmtDate(project.end_date)}` : ''}
            </span>
            {supervisors.length > 0 && <span>Supervisor: {supervisors.map((s) => s.name).join(', ')}</span>}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, margin: 0 }}>
            Status
            <select value={project.status} disabled={statusUpdate.isPending} onChange={(e) => void changeStatus(e.target.value as ProjectStatus)} style={{ width: 'auto' }}>
              {PROJECT_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          {isAdmin && (
            <Button type="button" variant="secondary" onClick={() => setEditingFigures(true)}>
              Edit contract value and budget
            </Button>
          )}
          <ReportExportButtons title={project.name} sections={exportSections} range={null} iconOnly />
        </div>
      </header>

      <div className="hub-kpis">
        <div className="hub-kpi-group">
          <div className="hub-kpi-title">Billing</div>
          <div className="hub-kpi-row">
            <KpiCard label="Contract value" value={contract !== null ? fmt(contract) : '—'} hint="Project value, excluding GST" />
            <KpiCard label="Invoiced" value={fmt(invoiced)} sub={contract ? `${Math.round((invoiced / contract) * 100)}% of the contract` : undefined} />
            <KpiCard label="Received" value={fmt(received)} sub={invoiced > 0 ? `${Math.round((received / invoiced) * 100)}% of invoiced` : undefined} />
            <KpiCard label="Due from client" value={fmt(due)} tone={due > 0.005 ? 'warn' : undefined} />
          </div>
        </div>
        <div className="hub-kpi-group">
          <div className="hub-kpi-title">Cost and budget</div>
          <div className="hub-kpi-row">
            <KpiCard label="Budget" value={budget.budget !== null ? fmt(budget.budget) : '—'} />
            <KpiCard label="Cost so far" value={fmt(costTotal)} sub={pendingTotal > 0 ? `+ ${fmt(pendingTotal)} waiting for approval` : undefined} />
            <KpiCard
              label={budget.remaining !== null && budget.remaining < 0 ? 'Over budget by' : 'Budget left'}
              value={budget.remaining !== null ? fmt(Math.abs(budget.remaining)) : '—'}
              tone={budget.tone ?? undefined}
            />
            <KpiCard label="Profit" value={<span style={{ color: profit < 0 ? 'var(--red)' : undefined }}>{fmt(profit)}</span>} sub={margin !== null ? `${margin}% of invoiced` : undefined} />
          </div>
          {budget.pct !== null && (
            <div className="hub-budget">
              <div className="hub-budget-line">
                <span>Budget used</span>
                <strong>
                  {fmt(budget.utilised)} of {fmt(budget.budget)} ({budget.pct}%)
                </strong>
              </div>
              <Bar value={budget.utilised} of={budget.budget ?? 0} tone={budget.tone} />
            </div>
          )}
          {budget.pct === null && (
            <div className="note" style={{ marginTop: 8 }}>
              No budget is set for this project.{isAdmin ? ' Use "Edit contract value and budget" above to add one and track how much of it is used.' : ''}
            </div>
          )}
        </div>
      </div>

      <div className="subtabs hub-tabs" role="tablist" aria-label="Project sections">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'subtab active' : 'subtab'} onClick={() => setTab(t.id)}>
            {t.label}
            {t.count !== undefined && t.count > 0 && <span className="hub-count">{t.count}</span>}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="hub-grid">
          <Card title="Where the money went">
            <div className="hub-rows">
              {costRows.map((r) => (
                <button key={r.label} type="button" className="hub-row" onClick={() => setTab(r.tab)}>
                  <span className="hub-row-label">{r.label}</span>
                  <span className="hub-row-bar">
                    <Bar value={r.amount} of={costTotal} />
                  </span>
                  <span className="hub-row-pct">{costTotal > 0 ? `${Math.round((r.amount / costTotal) * 100)}%` : '—'}</span>
                  <strong className="hub-row-amt">{fmt(r.amount)}</strong>
                </button>
              ))}
              <div className="hub-row hub-row-total">
                <span className="hub-row-label">Total cost</span>
                <span className="hub-row-bar" />
                <span className="hub-row-pct" />
                <strong className="hub-row-amt">{fmt(costTotal)}</strong>
              </div>
              {pendingTotal > 0 && (
                <button type="button" className="hub-row hub-row-muted" onClick={() => setTab('expenses')}>
                  <span className="hub-row-label">Claims waiting for approval (not counted yet)</span>
                  <span className="hub-row-bar" />
                  <span className="hub-row-pct" />
                  <strong className="hub-row-amt">{fmt(pendingTotal)}</strong>
                </button>
              )}
              {billsDue > 0.005 && (
                <button type="button" className="hub-row hub-row-muted" onClick={() => setTab('purchases')}>
                  <span className="hub-row-label">Still to pay vendors</span>
                  <span className="hub-row-bar" />
                  <span className="hub-row-pct" />
                  <strong className="hub-row-amt">{fmt(billsDue)}</strong>
                </button>
              )}
            </div>
          </Card>

          <Card title="Billing and collection">
            <div className="hub-rows">
              <div className="hub-progress">
                <div className="hub-budget-line">
                  <span>Invoiced of the contract</span>
                  <strong>{contract ? `${fmt(invoiced)} of ${fmt(contract)}` : fmt(invoiced)}</strong>
                </div>
                {contract ? <Bar value={invoiced} of={contract} /> : <div className="note" style={{ margin: 0 }}>No contract value is set.</div>}
              </div>
              <div className="hub-progress">
                <div className="hub-budget-line">
                  <span>Received of the invoiced</span>
                  <strong>
                    {fmt(received)} of {fmt(invoiced)}
                  </strong>
                </div>
                <Bar value={received} of={invoiced} />
              </div>
              <div className="hub-progress">
                <div className="hub-budget-line">
                  <span>Vendors paid of the purchases</span>
                  <strong>
                    {fmt(billPayments.reduce((s, p) => s + Number(p.amount || 0), 0))} of {fmt(purchasesTotal)}
                  </strong>
                </div>
                <Bar value={billPayments.reduce((s, p) => s + Number(p.amount || 0), 0)} of={purchasesTotal} />
              </div>
            </div>
          </Card>

          <Card title="Cost by sub-head" note="Purchases and expenses together. Salaries are shown separately above.">
            {bySubHead.length === 0 ? (
              <div className="empty-state">Nothing recorded yet.</div>
            ) : (
              <div className="hub-rows">
                {bySubHead.map((r) => (
                  <div key={r.subHeadId ?? 'none'} className="hub-row">
                    <span className="hub-row-label">{subHeadName(r.subHeadId)}</span>
                    <span className="hub-row-bar">
                      <Bar value={r.amount} of={bySubHead[0].amount} />
                    </span>
                    <span className="hub-row-pct">{subHeadTotal > 0 ? `${Math.round((r.amount / subHeadTotal) * 100)}%` : '—'}</span>
                    <strong className="hub-row-amt">{fmt(r.amount)}</strong>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="Month by month">
            {months.length === 0 ? (
              <div className="empty-state">Nothing recorded yet.</div>
            ) : (
              <div className="table-scroll">
                <table className="data table-compact keep-table">
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th style={{ textAlign: 'right' }}>Purchases</th>
                      <th style={{ textAlign: 'right' }}>Expenses</th>
                      <th style={{ textAlign: 'right' }}>Trips</th>
                      <th style={{ textAlign: 'right' }}>Salaries</th>
                      <th style={{ textAlign: 'right' }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...months].reverse().map((m) => (
                      <tr key={m.month}>
                        <td>{monthName(m.month)}</td>
                        <td className="amt">{m.purchase ? fmt(m.purchase) : '—'}</td>
                        <td className="amt">{m.expense ? fmt(m.expense) : '—'}</td>
                        <td className="amt">{m.trip ? fmt(m.trip) : '—'}</td>
                        <td className="amt">{m.salary ? fmt(m.salary) : '—'}</td>
                        <td className="amt">
                          <strong>{fmt(m.total)}</strong>
                          <Bar value={m.total} of={maxMonth} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Latest activity">
            {activity.length === 0 ? (
              <div className="empty-state">Nothing has happened on this project yet.</div>
            ) : (
              <ul className="hub-activity">
                {activity.map((a) => (
                  <li key={`${a.sourceTable}:${a.sourceId}`}>
                    <button type="button" onClick={() => setOpenRecord({ table: a.sourceTable, id: a.sourceId })}>
                      <span className="hub-act-date">{fmtDate(a.date)}</span>
                      <span className={a.direction === 'in' ? 'badge paid' : 'badge draft'}>{a.label}</span>
                      <span className="hub-act-title">{a.title}</span>
                      <strong className="hub-act-amt">
                        {a.direction === 'in' ? '+' : ''}
                        {fmt(a.amount)}
                      </strong>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === 'expenses' && <ExpensesTab expenses={expenses} pending={pending} subHeadName={subHeadName} subHeads={subHeads} />}
      {tab === 'purchases' && <PurchasesTab bills={bills} payments={billPayments} vendorName={vendorName} subHeadName={subHeadName} />}
      {tab === 'invoices' && <InvoicesTab invoices={invoices} payments={invoicePayments} bankName={bankName} />}
      {tab === 'team' && <TeamTab supervisors={supervisors} crew={crew} defaultStaff={defaultStaff} />}
      {tab === 'trips' && <TripsTab trips={trips} tripTotal={tripSpent} travelerName={personName} />}

      {editingFigures && <EditFiguresModal project={project} onClose={() => setEditingFigures(false)} />}

      {openRecord &&
        createPortal(
          <div style={{ display: 'contents' }}>
            <RecordPanel sourceTable={openRecord.table} sourceId={openRecord.id} onClose={() => setOpenRecord(null)} />
          </div>,
          document.body
        )}
    </div>
  )
}
