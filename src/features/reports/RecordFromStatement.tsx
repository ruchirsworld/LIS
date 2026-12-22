import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/ui'
import { Modal } from '../../components/Modal'
import { SearchableSelect } from '../../components/SearchableSelect'
import { hasCategory } from '../../lib/vendorCategories'
import { billBaseFromPaid, billDue, billPayable } from '../../lib/calc/vendorBills'
import { dueAmount, retentionHeld, round2 } from '../../lib/calc/invoices'
import { fmt2, fmtDate, parseINR } from '../../lib/calc/format'
import { getErrorMessage } from '../../lib/errors'
import { toast } from '../../lib/feedback'
import { useGoTo } from '../../lib/navContext'
import type { StatementLine } from '../../lib/import/bankStatement'
import { useBankAccounts, useClients, useExpenseSubHeads, useProjects, useVendors } from '../../lib/queries/masters'
import { useCreateTransfer } from '../../lib/queries/transfers'
import { useProfiles } from '../../lib/queries/admin'
import { useTrips } from '../../lib/queries/trips'
import { TRIP_QUICK_CATEGORIES } from '../../lib/tripQuickCategories'
import { useCreateCapitalTx } from '../../lib/queries/capital'
import { useCreateLoan, useCreateLoanPayment, useLoanPayments, useLoans } from '../../lib/queries/loans'
import { loanOutstanding } from '../../lib/calc/loans'
import { useCreateExpense, useCreateExpenseReimbursement } from '../../lib/queries/expenses'
import { allocateSettlement, chosenSettlementProblem, chosenToAllocations, oldestFirstChoices, type ChosenAmounts } from '../../lib/calc/expenses'
import { SettlementEntryPicker } from '../dashboard/SettlementEntryPicker'
import { useCreateOtherReceipt } from '../../lib/queries/otherReceipts'
import { OTHER_RECEIPT_KINDS, type OtherReceiptKind } from '../../lib/calc/otherReceipts'
import { useReimbursementDue } from '../dashboard/useReimbursementDue'
import { BillItemsEditor } from '../purchases/BillItemsEditor'
import { emptyItem, itemsProblem, itemsToSave, itemsTotal, usableItems, type BillItemDraft } from '../../lib/calc/billItems'
import { fetchBillPaid, replaceBillItems, useCreateVendorAdvance, useCreateVendorBill, useCreateVendorBillPayment, useVendorBillPayments, useVendorBills } from '../../lib/queries/purchases'
import { AddVendorModal } from '../purchases/AddVendorModal'
import { TDS_SECTIONS } from '../purchases/tdsSections'
import { useCreateInvoicePayment, useInvoicePayments, useInvoices } from '../../lib/queries/invoices'

type Kind = 'transfer' | 'expense' | 'trip' | 'reimbursement' | 'vendor' | 'vendorbill' | 'vendoradvance' | 'receipt' | 'otherreceipt' | 'capital' | 'loan' | 'loanpay'

const CASH = 'cash'
const KIND_LABEL: Record<Kind, string> = {
  transfer: 'Transfer between my accounts',
  expense: 'Expense (bank charges, site cost ...)',
  trip: 'Trip expense (fuel, meals, tickets, lodging ...)',
  reimbursement: 'Reimbursement to an employee (money they paid out of pocket)',
  vendor: 'Payment to a vendor (against a bill)',
  vendorbill: 'Vendor bill and payment (the bill is not entered yet)',
  vendoradvance: 'Advance to a vendor (no bill yet)',
  receipt: 'Receipt from a client',
  otherreceipt: 'Other money received (deposit given back, interest, refund, scrap sold ...)',
  capital: 'Capital (money a partner puts in or takes out)',
  loan: 'A new loan received',
  loanpay: 'Repayment of a loan',
}

/** A form opened from a bank statement line that is not in the books yet. The date, amount, account and
 * text come from the statement; you choose what it was and fill in what only you know. */
export function RecordFromStatement({
  line,
  bankAccountId,
  bankName,
  onClose,
}: {
  line: StatementLine
  bankAccountId: string
  bankName: string
  onClose: () => void
}) {
  const qc = useQueryClient()
  const goTo = useGoTo()
  const incoming = line.deposit > 0
  const amount = incoming ? line.deposit : line.withdrawal
  const kinds: Kind[] = incoming ? ['transfer', 'receipt', 'otherreceipt', 'capital', 'loan'] : ['transfer', 'expense', 'trip', 'reimbursement', 'vendor', 'vendorbill', 'vendoradvance', 'capital', 'loanpay']

  const { data: banks } = useBankAccounts()
  const { data: clients } = useClients()
  const { data: vendors } = useVendors()
  const { data: projects } = useProjects()
  const { data: subHeads } = useExpenseSubHeads()
  const { data: invoices } = useInvoices(null, { sentOnly: true })
  const { data: invoicePayments } = useInvoicePayments()
  const { data: bills } = useVendorBills(null)
  const { data: billPayments } = useVendorBillPayments()

  const createTransfer = useCreateTransfer()
  const createExpense = useCreateExpense()
  const createVendorPayment = useCreateVendorBillPayment()
  const createVendorAdvance = useCreateVendorAdvance()
  const createOtherReceipt = useCreateOtherReceipt()
  const createVendorBill = useCreateVendorBill()
  const createReceipt = useCreateInvoicePayment()
  const createCapital = useCreateCapitalTx()
  const createLoan = useCreateLoan()
  const createLoanPayment = useCreateLoanPayment()
  const createReimbursement = useCreateExpenseReimbursement()
  const dueRows = useReimbursementDue()
  const { data: profiles } = useProfiles()
  const { data: loans } = useLoans(null)
  const { data: loanPayments } = useLoanPayments()
  const { data: trips } = useTrips()

  const [kind, setKind] = useState<Kind>(kinds[0])
  const [date, setDate] = useState(line.date)
  const [reference, setReference] = useState(line.reference || '')
  const [notes, setNotes] = useState(line.description)
  const [otherId, setOtherId] = useState('')
  const [costCenter, setCostCenter] = useState<'Admin' | 'Project'>('Admin')
  const [projectId, setProjectId] = useState('')
  const [subHeadId, setSubHeadId] = useState('')
  const [gstPct, setGstPct] = useState('0')
  const [expenseVendorId, setExpenseVendorId] = useState('')
  const [vendorId, setVendorId] = useState('')
  const [billId, setBillId] = useState('')
  const [clientId, setClientId] = useState('')
  // What part of the payment goes to each invoice (typed amounts), so one transfer can settle several invoices.
  const [invAlloc, setInvAlloc] = useState<Record<string, string>>({})
  const [isRelease, setIsRelease] = useState(false)
  const [partnerId, setPartnerId] = useState('')
  const [tripId, setTripId] = useState('')
  const [reimbUserId, setReimbUserId] = useState('')
  const [otherKind, setOtherKind] = useState<OtherReceiptKind>('security_deposit')
  const [otherPayer, setOtherPayer] = useState('')
  const [reimbChoose, setReimbChoose] = useState(false)
  const [reimbPicks, setReimbPicks] = useState<ChosenAmounts>({})
  // A bill made from this payment.
  const [showAddVendor, setShowAddVendor] = useState(false)
  const [billDate, setBillDate] = useState(line.date)
  const [billSubHeadId, setBillSubHeadId] = useState('')
  const [billGst, setBillGst] = useState('0')
  const [billTdsKey, setBillTdsKey] = useState('')
  const [partOfBigger, setPartOfBigger] = useState(false)
  const [billValue, setBillValue] = useState('')
  const [vendorInvNo, setVendorInvNo] = useState('')
  const [vendorInvDate, setVendorInvDate] = useState('')
  const [billItems, setBillItems] = useState<BillItemDraft[]>([])
  const [tripCategory, setTripCategory] = useState('')
  const [loanType, setLoanType] = useState<'private' | 'bank'>('bank')
  const [lender, setLender] = useState('')
  const [roiPct, setRoiPct] = useState('')
  const [loanId, setLoanId] = useState('')
  const [interestPart, setInterestPart] = useState('0')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const otherAccounts = [{ id: CASH, name: 'Cash' }, ...(banks ?? []).filter((b) => b.id !== bankAccountId)]

  // Partners are Admin and CXO only; a supervisor is an employee with no stake in capital.
  const partners = (profiles ?? []).filter((p) => p.role === 'admin' || p.role === 'cxo')
  // Open trips first, then the closed ones, so the current trip is easy to find.
  const tripOptions = useMemo(() => [...(trips ?? [])].sort((a, b) => (a.status === b.status ? b.start_date.localeCompare(a.start_date) : a.status === 'open' ? -1 : 1)), [trips])
  // People the firm owes money to, and (for the one chosen) the entries that money is for, oldest first.
  const owedPeople = dueRows.filter((r) => r.userId)
  const owed = owedPeople.find((r) => r.userId === reimbUserId) ?? null
  const reimbAllocations = owed ? (reimbChoose ? chosenToAllocations(reimbPicks, owed.outstanding) : allocateSettlement(amount, owed.outstanding)) : []
  // The bill this payment belongs to: its value before GST is worked back from the payment, unless it is only part of a bigger bill.
  const billVendor = (vendors ?? []).find((v) => v.id === vendorId)
  const billIsSupervisor = hasCategory(billVendor?.category, 'Supervisor')
  const billGstN = billIsSupervisor ? 0 : Number(billGst) || 0
  const billTds = billIsSupervisor ? undefined : TDS_SECTIONS.find((t) => t.value === billTdsKey)
  const billTdsN = billTds?.pct ?? 0
  const procSubHeads = ['20.1', '20.7', '20.6', '20.4'].map((code) => (subHeads ?? []).find((s) => s.code === code)).filter((s): s is NonNullable<typeof s> => !!s)
  // A contractor's bill is Sub-Contract; anything else defaults to Project Materials, as on the bill form.
  const billSubHeadEffective = billSubHeadId || procSubHeads.find((s) => s.code === (hasCategory(billVendor?.category, 'Contractor') ? '20.6' : '20.1'))?.id || ''
  const fromPayment = billBaseFromPaid(amount, billGstN, billTdsN)
  // With items, the bill value is their total; otherwise it is worked back from the payment, or typed.
  const billItemsOn = usableItems(billItems).length > 0
  const billBase = billItemsOn ? itemsTotal(billItems) : partOfBigger ? parseINR(billValue) : fromPayment.base
  const billPayableN = round2(billPayable({ amount: billBase, gst_pct: billGstN, tds_pct: billTdsN }))
  const billStillDue = round2(billPayableN - amount)
  const openLoans = useMemo(
    () =>
      (loans ?? [])
        .map((l) => ({ loan: l, outstanding: loanOutstanding(l, (loanPayments ?? []).filter((p) => p.loan_id === l.id)) }))
        .filter((x) => x.outstanding > 0.01),
    [loans, loanPayments]
  )

  const openBills = useMemo(
    () =>
      (bills ?? [])
        .filter((b) => b.vendor_id === vendorId)
        .map((b) => ({ bill: b, due: billDue(b, (billPayments ?? []).filter((p) => p.bill_id === b.id)) }))
        .filter((x) => x.due > 0.01),
    [bills, billPayments, vendorId]
  )
  const openInvoices = useMemo(
    () =>
      (invoices ?? [])
        .filter((i) => i.client_id === clientId)
        .map((i) => {
          const pays = (invoicePayments ?? []).filter((p) => p.invoice_id === i.id)
          return { inv: i, due: dueAmount(i, pays), held: retentionHeld(i, pays) }
        })
        .filter((x) => x.due > 0.01 || x.held > 0.01)
        .sort((a, b) => (a.inv.invoice_date ?? '').localeCompare(b.inv.invoice_date ?? '')),
    [invoices, invoicePayments, clientId]
  )
  const allocated = round2(Object.values(invAlloc).reduce((t, v) => t + (Number(v) || 0), 0))
  const leftToAllocate = round2(amount - allocated)
  /** Fill the invoices oldest first until the payment is used up. */
  function fillOldestFirst() {
    let left = amount
    const next: Record<string, string> = {}
    for (const { inv, due, held } of openInvoices) {
      const cap = isRelease ? held : due
      const part = Math.min(left, cap)
      if (part > 0.005) {
        next[inv.id] = String(round2(part))
        left = round2(left - part)
      }
    }
    setInvAlloc(next)
  }

  async function save() {
    setError(null)
    if (!date) return setError('Pick a date.')
    setSaving(true)
    try {
      if (kind === 'transfer') {
        if (!otherId) throw new Error(incoming ? 'Pick the account the money came from.' : 'Pick the account the money went to.')
        const other = otherId === CASH ? null : otherId
        await createTransfer.mutateAsync({
          from_account_id: incoming ? other : bankAccountId,
          to_account_id: incoming ? bankAccountId : other,
          amount,
          date,
          notes: notes.trim() || null,
        })
      } else if (kind === 'trip') {
        const trip = (trips ?? []).find((t) => t.id === tripId)
        if (!trip) throw new Error('Pick the trip.')
        const subHead = (subHeads ?? []).find((s) => s.code === tripCategory)
        if (!subHead) throw new Error('Pick what the money was spent on.')
        const label = TRIP_QUICK_CATEGORIES.flatMap((c) => c.options ?? []).find((o) => o.subHeadCode === tripCategory)?.label ?? subHead.name
        await createExpense.mutateAsync({
          description: label,
          amount,
          gst_pct: 0,
          date,
          cost_center: trip.cost_center || 'Trips',
          project_id: trip.project_id,
          sub_head_id: subHead.id,
          trip_id: trip.id,
          reimbursable: false,
          paid_from_imprest: false,
          payment_mode: 'Bank',
          bank_account_id: bankAccountId,
          remarks: notes.trim() ? notes.trim().slice(0, 200) : null,
        })
      } else if (kind === 'reimbursement') {
        if (!owed) throw new Error('Pick the person who is being repaid.')
        if (amount > owed.due + 0.005) throw new Error(`The statement amount (${fmt2(amount)}) is more than the ${fmt2(owed.due)} owed to ${owed.name}. If part of it is something else, record that separately.`)
        if (reimbChoose) {
          const problem = chosenSettlementProblem(amount, reimbPicks, owed.outstanding)
          if (problem) throw new Error(problem)
        }
        // One reimbursement per expense it settles: oldest first, or the entries the person chose.
        for (const alloc of reimbChoose ? chosenToAllocations(reimbPicks, owed.outstanding) : allocateSettlement(amount, owed.outstanding)) {
          await createReimbursement.mutateAsync({
            ...(alloc.source === 'vendor_payment' ? { vendor_bill_payment_id: alloc.expenseId } : { expense_id: alloc.expenseId }),
            date,
            amount: alloc.amount,
            reference: reference.trim() || null,
            payment_mode: 'Bank',
            bank_account_id: bankAccountId,
          })
        }
      } else if (kind === 'capital') {
        if (!partnerId) throw new Error('Pick the partner.')
        await createCapital.mutateAsync({
          partner_id: partnerId,
          type: incoming ? 'injection' : 'withdrawal',
          amount,
          date,
          notes: notes.trim() || null,
          payment_mode: 'Bank',
          bank_account_id: bankAccountId,
        })
      } else if (kind === 'loan') {
        if (!lender.trim()) throw new Error('Write who the loan is from.')
        await createLoan.mutateAsync({
          loan_type: loanType,
          lender: lender.trim(),
          principal: amount,
          roi_pct: Number(roiPct) || 0,
          date_taken: date,
          notes: notes.trim() || null,
          payment_mode: 'Bank',
          bank_account_id: bankAccountId,
        })
      } else if (kind === 'loanpay') {
        if (!loanId) throw new Error('Pick the loan.')
        const interest = Math.max(0, Number(interestPart) || 0)
        if (interest > amount) throw new Error('The interest part cannot be more than the amount on the statement.')
        const principal = round2(amount - interest)
        const chosen = openLoans.find((x) => x.loan.id === loanId)
        if (chosen && principal > chosen.outstanding + 0.01) throw new Error(`The principal part (${fmt2(principal)}) is more than what is still owed on this loan (${fmt2(chosen.outstanding)}). Put the extra in the interest part.`)
        await createLoanPayment.mutateAsync({
          loan_id: loanId,
          date,
          principal_paid: principal,
          interest_paid: round2(interest),
          reference: reference.trim() || null,
          payment_mode: 'Bank',
          bank_account_id: bankAccountId,
        })
      } else if (kind === 'expense') {
        if (!subHeadId) throw new Error('Pick the type of cost.')
        if (costCenter === 'Project' && !projectId) throw new Error('Pick the project.')
        if (!notes.trim()) throw new Error('Write a short description.')
        const g = Number(gstPct) || 0
        // The statement shows what left the bank, so any GST is already inside it.
        const base = g > 0 ? round2((amount * 100) / (100 + g)) : amount
        await createExpense.mutateAsync({
          description: notes.trim(),
          amount: base,
          gst_pct: g,
          date,
          cost_center: costCenter,
          project_id: costCenter === 'Project' ? projectId : null,
          sub_head_id: subHeadId,
          vendor_id: expenseVendorId || null,
          reimbursable: false,
          paid_from_imprest: false,
          payment_mode: 'Bank',
          bank_account_id: bankAccountId,
          remarks: reference.trim() ? `Bank ref ${reference.trim()}` : null,
        })
      } else if (kind === 'vendorbill') {
        if (!vendorId) throw new Error('Pick the vendor, or add a new one.')
        if (!projectId) throw new Error('Pick the project this bill is for.')
        if (!billSubHeadEffective) throw new Error('Pick the type of purchase.')
        if (!billDate) throw new Error('Pick the bill date.')
        if (!notes.trim()) throw new Error('Write what was bought, as a short description.')
        const itemsError = itemsProblem(billItems)
        if (itemsError) throw new Error(itemsError)
        if (billBase <= 0) throw new Error('Enter the bill value.')
        if (amount - billPayableN > 0.05) {
          throw new Error(`The bill comes to ${fmt2(billPayableN)} after GST and TDS, which is less than the ${fmt2(amount)} paid. Check the bill value, GST and TDS.`)
        }
        const project = (projects ?? []).find((p) => p.id === projectId)
        const bill = await createVendorBill.mutateAsync({
          vendor_id: vendorId,
          sub_head_id: billSubHeadEffective,
          description: notes.trim(),
          remarks: null,
          client_id: project?.client_id ?? null,
          project_id: projectId,
          date: billDate,
          amount: billBase,
          gst_pct: billGstN,
          qty: null,
          rate: null,
          other_cost: 0,
          tds_pct: billTdsN,
          tds_section: billTds?.section || null,
          vendor_invoice_no: vendorInvNo.trim() || null,
          vendor_invoice_date: vendorInvDate || null,
          receipt_path: null,
        })
        if (billItemsOn) {
          try {
            await replaceBillItems(bill.id, itemsToSave(billItems))
          } catch (err) {
            toast('error', `The bill was saved, but its items could not be saved: ${getErrorMessage(err, 'unknown error')}`)
          }
        }
        // An advance already held for this vendor is set against the bill as it is saved, so only what is still due is paid
        // from the bank; anything beyond that stays with the vendor as a new advance.
        const due = round2(billPayableN - (await fetchBillPaid(bill.id)))
        const pay = amount - due <= 0.05 ? amount : Math.min(amount, Math.max(0, due))
        if (pay > 0.004) {
          await createVendorPayment.mutateAsync({
            bill_id: bill.id,
            date,
            amount: pay,
            reference: reference.trim() || null,
            payment_mode: 'Bank',
            bank_account_id: bankAccountId,
            paid_by: null,
          })
        }
        const left = round2(amount - pay)
        if (left > 0.004) {
          await createVendorAdvance.mutateAsync({
            vendor_id: vendorId,
            date,
            amount: left,
            reference: reference.trim() || null,
            notes: `Left over after bill ${bill.display_id ?? ''}`.trim(),
            payment_mode: 'Bank',
            bank_account_id: bankAccountId,
          })
          toast('info', `${fmt2(left)} of this payment is held as an advance for the vendor, because an earlier advance already covered part of the bill.`)
        }
      } else if (kind === 'otherreceipt') {
        await createOtherReceipt.mutateAsync({
          kind: otherKind,
          date,
          amount,
          payer: otherPayer.trim() || null,
          notes: notes.trim() || null,
          reference: reference.trim() || null,
          payment_mode: 'Bank',
          bank_account_id: bankAccountId,
        })
      } else if (kind === 'vendoradvance') {
        if (!vendorId) throw new Error('Pick the vendor.')
        await createVendorAdvance.mutateAsync({
          vendor_id: vendorId,
          date,
          amount,
          reference: reference.trim() || null,
          notes: notes.trim() || null,
          payment_mode: 'Bank',
          bank_account_id: bankAccountId,
        })
      } else if (kind === 'vendor') {
        if (!billId) throw new Error('Pick the bill this payment is for.')
        await createVendorPayment.mutateAsync({
          bill_id: billId,
          date,
          amount,
          reference: reference.trim() || null,
          payment_mode: 'Bank',
          bank_account_id: bankAccountId,
          paid_by: null,
        })
      } else {
        const parts = openInvoices.map((x) => ({ ...x, part: round2(Number(invAlloc[x.inv.id]) || 0) })).filter((x) => x.part > 0)
        if (parts.length === 0) throw new Error('Say which invoice this payment is for, and how much of it.')
        if (Math.abs(leftToAllocate) > 0.005) {
          throw new Error(
            leftToAllocate > 0
              ? `${fmt2(leftToAllocate)} of the ${fmt2(amount)} is not given to any invoice yet.`
              : `The invoices add up to ${fmt2(allocated)}, which is ${fmt2(-leftToAllocate)} more than the statement amount.`
          )
        }
        for (const x of parts) {
          const cap = isRelease ? x.held : x.due
          if (x.part > cap + 0.005) throw new Error(`${x.inv.invoice_number || x.inv.display_id}: ${fmt2(x.part)} is more than the ${fmt2(cap)} that can still be received on it.`)
        }
        // One payment entry per invoice, all dated the day the money arrived.
        for (const x of parts) {
          await createReceipt.mutateAsync({
            invoice_id: x.inv.id,
            date,
            amount: x.part,
            reference: reference.trim() || null,
            payment_mode: 'Bank',
            bank_account_id: bankAccountId,
            is_retention_release: isRelease,
            gst_component: 0,
          })
        }
      }
      // The new entry should appear in this account's books straight away so it can be matched.
      await qc.invalidateQueries({ queryKey: ['bank_lines'] })
      onClose()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not save.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title="Record this in the books" onClose={onClose}>
      <div className="note" style={{ marginTop: 0 }}>
        <strong>
          {fmtDate(line.date)} · {incoming ? '+' : '-'}
          {fmt2(amount)}
        </strong>{' '}
        on the {bankName} statement
        <div className="retention-note">{line.description}</div>
      </div>

      <div className="field">
        <label htmlFor="rfs-kind">What was it?</label>
        <select id="rfs-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label htmlFor="rfs-date">Date</label>
        <input id="rfs-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>

      {kind === 'transfer' && (
        <div className="field">
          <label>{incoming ? 'Came from' : 'Went to'}</label>
          <SearchableSelect items={otherAccounts} value={otherId} onChange={setOtherId} getId={(a) => a.id} getLabel={(a) => a.name} />
        </div>
      )}

      {kind === 'expense' && (
        <>
          <div className="field">
            <label htmlFor="rfs-cc">Is it an office cost or a project cost?</label>
            <select id="rfs-cc" value={costCenter} onChange={(e) => setCostCenter(e.target.value as 'Admin' | 'Project')}>
              <option value="Admin">Office (Admin)</option>
              <option value="Project">Project</option>
            </select>
          </div>
          {costCenter === 'Project' && (
            <div className="field">
              <label>Project</label>
              <SearchableSelect items={projects} value={projectId} onChange={setProjectId} getId={(p) => p.id} getLabel={(p) => p.name} />
            </div>
          )}
          <div className="field">
            <label>Type of cost</label>
            <SearchableSelect
              items={subHeads}
              value={subHeadId}
              onChange={setSubHeadId}
              getId={(s) => s.id}
              getLabel={(s) => `${s.major_head} › ${s.name}`}
              placeholder="Bank charges? pick Finance and Banking"
            />
          </div>
          <div className="field">
            <label htmlFor="rfs-gst">GST included in this amount</label>
            <select id="rfs-gst" value={gstPct} onChange={(e) => setGstPct(e.target.value)}>
              <option value="0">No GST</option>
              <option value="5">5 percent</option>
              <option value="12">12 percent</option>
              <option value="18">18 percent (bank charges usually have this)</option>
              <option value="28">28 percent</option>
            </select>
          </div>
          <div className="field">
            <label>Vendor (optional)</label>
            <SearchableSelect items={vendors} value={expenseVendorId} onChange={setExpenseVendorId} getId={(v) => v.id} getLabel={(v) => v.name} placeholder="None" />
          </div>
        </>
      )}

      {kind === 'trip' && (
        <>
          <div className="field">
            <label htmlFor="rfs-trip">Which trip?</label>
            <select id="rfs-trip" value={tripId} onChange={(e) => setTripId(e.target.value)}>
              <option value="">Pick a trip</option>
              {tripOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.display_id}
                  {t.status === 'open' ? '' : ' (closed)'}
                </option>
              ))}
            </select>
          </div>
          {tripOptions.length === 0 && <div className="note">There are no trips yet. Create the trip first on the Expenses page, under Trips.</div>}
          <div className="field">
            <label htmlFor="rfs-trip-cat">What was it spent on?</label>
            <select id="rfs-trip-cat" value={tripCategory} onChange={(e) => setTripCategory(e.target.value)}>
              <option value="">Pick one</option>
              {TRIP_QUICK_CATEGORIES.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {(group.options ?? []).map((o) => (
                    <option key={`${group.label}-${o.label}`} value={o.subHeadCode}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="note">It is recorded against the trip and its project, as paid from {bankName}.</div>
        </>
      )}

      {kind === 'reimbursement' && (
        <>
          {owedPeople.length === 0 ? (
            <div className="note">Nobody is owed a reimbursement right now. A cost counts as owed when it was entered as "reimbursable" (paid by a person from their own pocket).</div>
          ) : (
            <>
              <div className="field">
                <label htmlFor="rfs-reimb-user">Who is being repaid?</label>
                <select
                  id="rfs-reimb-user"
                  value={reimbUserId}
                  onChange={(e) => {
                    setReimbUserId(e.target.value)
                    setReimbChoose(false)
                    setReimbPicks({})
                  }}
                >
                  <option value="">Pick a person</option>
                  {owedPeople.map((r) => (
                    <option key={r.userId} value={r.userId ?? ''}>
                      {r.name} · owed {fmt2(r.due)}
                    </option>
                  ))}
                </select>
              </div>
              {owed && (
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, margin: '4px 0 8px' }}>
                  <input
                    type="checkbox"
                    checked={reimbChoose}
                    onChange={(e) => {
                      setReimbChoose(e.target.checked)
                      if (e.target.checked) setReimbPicks(oldestFirstChoices(amount, owed.outstanding))
                    }}
                  />
                  Choose which entries this payment settles (otherwise the oldest are settled first)
                </label>
              )}
              {owed && reimbChoose && (
                <SettlementEntryPicker
                  entries={owed.details}
                  outstanding={owed.outstanding}
                  amount={amount}
                  value={reimbPicks}
                  onChange={setReimbPicks}
                  idPrefix="rfs-sep"
                />
              )}
              {owed && (
                <div className="note">
                  {fmt2(amount)} is split over {reimbAllocations.length} entr{reimbAllocations.length === 1 ? 'y' : 'ies'}
                  {reimbChoose ? ', as you chose' : ', oldest first'}
                  {amount < owed.due - 0.005 ? `, and ${fmt2(owed.due - amount)} is still owed after this` : ', which clears everything owed to them'}.
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {reimbAllocations.map((a) => {
                      const d = owed.details.find((x) => x.id === a.expenseId)
                      return (
                        <li key={a.expenseId}>
                          {d ? `${fmtDate(d.date)} · ${d.description}` : 'Entry'} · {fmt2(a.amount)}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
            </>
          )}
        </>
      )}

      {kind === 'vendor' && (
        <>
          <div className="field">
            <label>Vendor</label>
            <SearchableSelect
              items={vendors}
              value={vendorId}
              onChange={(v) => {
                setVendorId(v)
                setBillId('')
              }}
              getId={(v) => v.id}
              getLabel={(v) => v.name}
            />
          </div>
          {vendorId && openBills.length === 0 && (
            <div className="note">
              This vendor has no unpaid bill. If this money was paid before the bill, record it as an advance: it is set against the vendor&rsquo;s bills automatically, oldest first, when they are entered.{' '}
              <Button type="button" onClick={() => setKind('vendoradvance')}>
                Record as an advance
              </Button>{' '}
              Or make the bill now and record this payment against it.{' '}
              <Button type="button" onClick={() => setKind('vendorbill')}>
                Make the bill and payment
              </Button>{' '}
              {goTo && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    goTo('purchases')
                    onClose()
                  }}
                >
                  Open Procurements
                </Button>
              )}
            </div>
          )}
          {openBills.length > 0 && (
            <div className="field">
              <label htmlFor="rfs-bill">Which bill is this for?</label>
              <select id="rfs-bill" value={billId} onChange={(e) => setBillId(e.target.value)}>
                <option value="">Pick a bill</option>
                {openBills.map(({ bill, due }) => (
                  <option key={bill.id} value={bill.id}>
                    {bill.display_id} · {fmtDate(bill.date)} · still due {fmt2(due)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </>
      )}

      {kind === 'vendorbill' && (
        <>
          <div className="field">
            <label>Vendor</label>
            <SearchableSelect items={vendors} value={vendorId} onChange={setVendorId} getId={(v) => v.id} getLabel={(v) => v.name} getSearchValue={(v) => `${v.name} ${v.phone ?? ''}`} />
            <button type="button" className="btn link" style={{ padding: 0, fontSize: 12, marginTop: 4 }} onClick={() => setShowAddVendor(true)}>
              + Add a new vendor
            </button>
          </div>
          <div className="field">
            <label>Project</label>
            <SearchableSelect items={(projects ?? []).filter((p) => p.status === 'active')} value={projectId} onChange={setProjectId} getId={(p) => p.id} getLabel={(p) => p.name} />
          </div>
          <div className="field">
            <label htmlFor="rfs-bill-subhead">Type of purchase</label>
            <select id="rfs-bill-subhead" value={billSubHeadEffective} onChange={(e) => setBillSubHeadId(e.target.value)}>
              {procSubHeads.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rfs-bill-date">Bill date</label>
            <input id="rfs-bill-date" type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="rfs-bill-invno">Vendor&rsquo;s invoice number (optional)</label>
            <input id="rfs-bill-invno" value={vendorInvNo} onChange={(e) => setVendorInvNo(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="rfs-bill-invdate">Vendor&rsquo;s invoice date (optional)</label>
            <input id="rfs-bill-invdate" type="date" value={vendorInvDate} onChange={(e) => setVendorInvDate(e.target.value)} />
          </div>
          {!billIsSupervisor && (
            <>
              <div className="field">
                <label htmlFor="rfs-bill-gst">GST on the bill</label>
                <select id="rfs-bill-gst" value={billGst} onChange={(e) => setBillGst(e.target.value)}>
                  <option value="0">No GST</option>
                  <option value="5">5 percent</option>
                  <option value="12">12 percent</option>
                  <option value="18">18 percent</option>
                  <option value="28">28 percent</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="rfs-bill-tds">TDS you held back (optional)</label>
                <select id="rfs-bill-tds" value={billTdsKey} onChange={(e) => setBillTdsKey(e.target.value)}>
                  {TDS_SECTIONS.filter((t) => t.value !== 'other').map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
          {billGstN > 0 && billVendor && !billVendor.gstin && (
            <div className="note">This vendor has no GST number on file, so the GST on this bill cannot be claimed as input credit. Add it in Settings when you have it.</div>
          )}
          {billItems.length === 0 ? (
            <button type="button" className="btn link" style={{ padding: 0, marginBottom: 8 }} onClick={() => setBillItems([emptyItem()])}>
              + Add the items bought
            </button>
          ) : (
            <>
              <label>Items bought (the bill value is their total)</label>
              <BillItemsEditor items={billItems} onChange={setBillItems} idPrefix="rfs-bi" />
              <button type="button" className="btn link" style={{ padding: 0, marginBottom: 8 }} onClick={() => setBillItems([])}>
                Remove all items
              </button>
            </>
          )}
          {!billItemsOn && (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, margin: '4px 0 10px' }}>
              <input type="checkbox" checked={partOfBigger} onChange={(e) => setPartOfBigger(e.target.checked)} />
              This payment is only part of a bigger bill
            </label>
          )}
          {partOfBigger && !billItemsOn && (
            <div className="field">
              <label htmlFor="rfs-bill-value">Whole bill value before GST (₹)</label>
              <input id="rfs-bill-value" inputMode="decimal" value={billValue} onChange={(e) => setBillValue(e.target.value)} />
            </div>
          )}
          <div className="note">
            {partOfBigger || billItemsOn ? 'The bill' : 'The bill, worked back from this payment,'} is {fmt2(billBase)}
            {billGstN > 0 ? ` plus ${billGstN} percent GST` : ''}
            {billTdsN > 0 ? ` less ${billTdsN} percent TDS` : ''}, so you owe {fmt2(billPayableN)}. Paid now: {fmt2(amount)}.{' '}
            {billStillDue > 0.004
              ? `${fmt2(billStillDue)} is still due on the bill.`
              : partOfBigger || billItemsOn || Math.abs(billStillDue) < 0.005
                ? 'The bill is fully paid.'
                : `The bill is ${fmt2(-billStillDue)} short of the payment.`}
            {!partOfBigger && !billItemsOn && !fromPayment.exact ? ' Taxes are rounded to the paisa, so it is a few paise off the statement.' : ''}
          </div>
          <div className="note">Any advance already paid to this vendor is set against the new bill first, so the bank is only charged what is left.</div>
        </>
      )}

      {kind === 'otherreceipt' && (
        <>
          <div className="field">
            <label htmlFor="rfs-other-kind">What was it?</label>
            <select id="rfs-other-kind" value={otherKind} onChange={(e) => setOtherKind(e.target.value as OtherReceiptKind)}>
              {OTHER_RECEIPT_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rfs-other-payer">Received from (optional)</label>
            <input id="rfs-other-payer" value={otherPayer} onChange={(e) => setOtherPayer(e.target.value)} />
          </div>
          <div className="note">
            {otherKind === 'security_deposit' ? 'A returned deposit reduces Security Deposits. It does not count as income.' : 'This is recorded as Other Income, so it adds to your profit.'}
          </div>
        </>
      )}

      {kind === 'vendoradvance' && (
        <>
          <div className="field">
            <label>Vendor</label>
            <SearchableSelect items={vendors} value={vendorId} onChange={setVendorId} getId={(v) => v.id} getLabel={(v) => v.name} />
          </div>
          <div className="note">
            Recorded as money paid to the vendor ahead of a bill, not as a cost. When you enter their bill, the oldest advance is set against it automatically and only the rest is left to pay.
            {vendors && vendors.length > 0 ? '' : ' There are no vendors yet. Add the vendor first in Procurements.'}
          </div>
        </>
      )}

      {kind === 'capital' && (
        <>
          <div className="field">
            <label>Partner</label>
            <SearchableSelect items={partners} value={partnerId} onChange={setPartnerId} getId={(p) => p.id} getLabel={(p) => p.name} placeholder="— Select partner —" />
          </div>
          <div className="note">
            {incoming ? 'This is recorded as money the partner put into the business.' : 'This is recorded as money the partner took out of the business.'} It does not change profit.
          </div>
        </>
      )}

      {kind === 'loan' && (
        <>
          <div className="field">
            <label htmlFor="rfs-loan-type">Type of loan</label>
            <select id="rfs-loan-type" value={loanType} onChange={(e) => setLoanType(e.target.value as 'private' | 'bank')}>
              <option value="bank">Bank loan</option>
              <option value="private">Private loan</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="rfs-lender">Lender (who gave the money)</label>
            <input id="rfs-lender" value={lender} onChange={(e) => setLender(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="rfs-roi">Interest rate per year, in percent (optional)</label>
            <input id="rfs-roi" inputMode="decimal" value={roiPct} onChange={(e) => setRoiPct(e.target.value)} />
          </div>
          <div className="note">The whole amount on the statement is recorded as the loan taken. Borrowed money is not income.</div>
        </>
      )}

      {kind === 'loanpay' && (
        <>
          {openLoans.length === 0 ? (
            <div className="note">
              There is no loan with money still owed. Record the loan first on the Loans page.{' '}
              {goTo && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    goTo('loans')
                    onClose()
                  }}
                >
                  Open Loans
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="field">
                <label htmlFor="rfs-loan">Which loan?</label>
                <select id="rfs-loan" value={loanId} onChange={(e) => setLoanId(e.target.value)}>
                  <option value="">Pick a loan</option>
                  {openLoans.map(({ loan, outstanding }) => (
                    <option key={loan.id} value={loan.id}>
                      {loan.lender} · {loan.display_id} · still owed {fmt2(outstanding)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="rfs-interest">How much of {fmt2(amount)} was interest?</label>
                <input id="rfs-interest" inputMode="decimal" value={interestPart} onChange={(e) => setInterestPart(e.target.value)} />
              </div>
              <div className="note">
                The rest, {fmt2(Math.max(0, round2(amount - (Number(interestPart) || 0))))}, reduces what you owe. Only the interest part counts as a cost in the Profit and Loss.
              </div>
            </>
          )}
        </>
      )}

      {kind === 'receipt' && (
        <>
          <div className="field">
            <label>Client</label>
            <SearchableSelect
              items={clients}
              value={clientId}
              onChange={(v) => {
                setClientId(v)
                setInvAlloc({})
              }}
              getId={(c) => c.id}
              getLabel={(c) => c.name}
            />
          </div>
          {clientId && openInvoices.length === 0 && <div className="note">This client has no invoice that is due or holding retention. Check that the invoice is marked Sent.</div>}
          {openInvoices.length > 0 && (
            <>
              <div className="note" style={{ marginTop: 0 }}>
                Which invoice or invoices is this payment for? If one transfer paid several invoices, give each its part. The parts must add up to {fmt2(amount)}.
              </div>
              <div className="table-scroll">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th style={{ textAlign: 'right' }}>{isRelease ? 'Retention held' : 'Still due'}</th>
                      <th style={{ textAlign: 'right' }}>This payment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openInvoices.map(({ inv, due, held }) => (
                      <tr key={inv.id}>
                        <td>
                          {inv.invoice_number || inv.display_id}
                          {inv.invoice_date && <div className="retention-note">{fmtDate(inv.invoice_date)}</div>}
                        </td>
                        <td className="amt">{fmt2(isRelease ? held : due)}</td>
                        <td style={{ textAlign: 'right' }}>
                          <input
                            aria-label={`Part of the payment for ${inv.invoice_number || inv.display_id}`}
                            inputMode="decimal"
                            style={{ width: 110, textAlign: 'right' }}
                            value={invAlloc[inv.id] ?? ''}
                            onChange={(e) => setInvAlloc({ ...invAlloc, [inv.id]: e.target.value })}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '6px 0', fontSize: 13, flexWrap: 'wrap' }}>
                <Button type="button" variant="secondary" onClick={fillOldestFirst}>
                  Fill oldest first
                </Button>
                <span style={{ color: Math.abs(leftToAllocate) < 0.005 ? 'var(--green)' : 'var(--amber)' }}>
                  {Math.abs(leftToAllocate) < 0.005
                    ? 'All of the payment is given to invoices.'
                    : leftToAllocate > 0
                      ? `${fmt2(leftToAllocate)} still to give to an invoice.`
                      : `${fmt2(-leftToAllocate)} too much.`}
                </span>
              </div>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, margin: '4px 0 10px' }}>
                <input type="checkbox" checked={isRelease} onChange={(e) => setIsRelease(e.target.checked)} />
                The client is releasing retention money
              </label>
            </>
          )}
        </>
      )}

      {kind !== 'expense' && (
        <div className="field">
          <label htmlFor="rfs-ref">Reference (optional)</label>
          <input id="rfs-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
      )}
      {(kind === 'transfer' || kind === 'expense' || kind === 'trip' || kind === 'vendorbill' || kind === 'vendoradvance' || kind === 'otherreceipt' || kind === 'capital' || kind === 'loan') && (
        <div className="field">
          <label htmlFor="rfs-notes">{kind === 'expense' ? 'Description' : kind === 'vendorbill' ? 'What was bought' : 'Note (optional)'}</label>
          <input id="rfs-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      )}

      <div className="note">
        It is entered against <strong>{bankName}</strong> for <strong>{fmt2(amount)}</strong>, the amount on the statement. After you save, it matches this line automatically.
      </div>
      {error && (
        <div role="alert" style={{ color: 'var(--red)', fontSize: 13, margin: '6px 0' }}>
          {error}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" onClick={() => void save()} disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </div>
      {showAddVendor && (
        <AddVendorModal
          onClose={() => setShowAddVendor(false)}
          onCreated={(v) => {
            setVendorId(v.id)
            setShowAddVendor(false)
          }}
        />
      )}
    </Modal>
  )
}
