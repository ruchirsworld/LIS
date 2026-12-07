import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '../../components/ui'
import { CurrencyInput } from '../../components/CurrencyInput'
import { SearchableSelect } from '../../components/SearchableSelect'
import { useClients, useBankAccounts } from '../../lib/queries/masters'
import { useInvoices, useInvoicePayments, useCreateInvoicePayment } from '../../lib/queries/invoices'
import { dueAmount, gstHeld, retentionHeld, isRetentionReleaseDue } from '../../lib/calc/invoices'
import { fmt, fmtDate, parseINR } from '../../lib/calc/format'
import { clientLabel } from '../../lib/labels'
import { dueKey, gstKey, pickedTotal, splitReceipt, type SplitRow } from '../../lib/calc/receiptSplit'

const CASH = 'cash'
const BANK_ORDER = ['Kotak', 'CBI']

function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

export function InvoiceReceiptForm() {
  const { data: clients } = useClients()
  const { data: invoices } = useInvoices(null)
  const { data: payments } = useInvoicePayments()
  const { data: bankAccounts } = useBankAccounts()
  const createPayment = useCreateInvoicePayment()
  // Kotak first, then CBI, then anything else alphabetically, Cash always
  // last — same order and pill-button treatment as Expenses/Imprest.
  const sortedBankAccounts = [...(bankAccounts ?? [])].sort((a, b) => {
    const ai = BANK_ORDER.indexOf(a.name)
    const bi = BANK_ORDER.indexOf(b.name)
    if (ai === -1 && bi === -1) return a.name.localeCompare(b.name)
    if (ai === -1) return 1
    if (bi === -1) return -1
    return ai - bi
  })
  const accountOptions = [...sortedBankAccounts, { id: CASH, name: 'Cash' }]
  const cbiAccountId = sortedBankAccounts.find((a) => a.name.trim().toLowerCase() === 'cbi')?.id ?? CASH

  const [clientId, setClientId] = useState('')
  // The invoices this receipt is for. None ticked means oldest due first.
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  // Ticking invoices fills in their total, until the amount is typed by hand.
  const [amountTyped, setAmountTyped] = useState(false)
  const [date, setDate] = useState(todayStr())
  const [amount, setAmount] = useState('0')
  const [accountId, setAccountId] = useState(CASH)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Defaults Account to CBI once bank accounts load — only ever once, so it
  // doesn't fight a deliberate later choice of Cash (also represented by
  // '' internally).
  const defaultedAccountRef = useRef(false)
  useEffect(() => {
    if (defaultedAccountRef.current || !cbiAccountId) return
    defaultedAccountRef.current = true
    setAccountId(cbiAccountId)
  }, [cbiAccountId])

  const clientOpenInvoices = (invoices ?? [])
    .filter((inv) => inv.client_id === clientId)
    .map((inv) => {
      const invPayments = payments?.filter((p) => p.invoice_id === inv.id) ?? []
      // Retention counts as receivable only once its release date has arrived.
      const releasable = isRetentionReleaseDue(inv, invPayments) ? retentionHeld(inv, invPayments) : 0
      const collectible = dueAmount(inv, invPayments)
      // GST the client is holding back until proof of deposit: it can be ticked and received here as well.
      const gst = gstHeld(inv, invPayments)
      return { invoice: inv, collectible, releasable, due: collectible + releasable, gst }
    })
    .filter((row) => row.due > 0.005 || row.gst > 0.005)
    .sort((a, b) => (a.invoice.invoice_date ?? '9999-99-99').localeCompare(b.invoice.invoice_date ?? '9999-99-99'))
  const splitRows: SplitRow[] = clientOpenInvoices.map((r) => ({ invoiceId: r.invoice.id, collectible: r.collectible, releasable: r.releasable, gstHeld: r.gst }))
  // Everything that can be ticked: each invoice's balance due, and its held GST.
  const allKeys = clientOpenInvoices.flatMap((r) => [...(r.due > 0.005 ? [dueKey(r.invoice.id)] : []), ...(r.gst > 0.005 ? [gstKey(r.invoice.id)] : [])])
  const tickedTotal = pickedTotal(splitRows, picked)
  const typed = parseINR(amount)
  // What each invoice would receive from the amount entered.
  const preview = splitReceipt(typed, splitRows, picked)
  const gets = (id: string) => preview.filter((p) => p.invoiceId === id).reduce((sum, p) => sum + p.amount, 0)
  const spill = picked.size > 0 ? preview.filter((p) => !p.gst && !p.extra && !picked.has(dueKey(p.invoiceId))).reduce((sum, p) => sum + p.amount, 0) : 0
  const over = preview.filter((p) => p.extra).reduce((sum, p) => sum + p.amount, 0)
  const nameOf = (inv: (typeof clientOpenInvoices)[number]['invoice']) => inv.invoice_number ?? inv.display_id ?? 'Invoice'

  function pick(next: ReadonlySet<string>) {
    setPicked(next)
    if (!amountTyped) setAmount(next.size ? String(pickedTotal(splitRows, next)) : '0')
  }

  function toggle(id: string) {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    pick(next)
  }

  function handleClientChange(id: string) {
    setClientId(id)
    setPicked(new Set())
    setAmountTyped(false)
    setAmount('0')
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    if (!clientId) {
      setFormError('Pick a client.')
      return
    }
    if (clientOpenInvoices.length === 0) {
      setFormError('This client has no outstanding invoices.')
      return
    }
    const amt = parseINR(amount)
    if (amt <= 0) {
      setFormError('Enter a receipt amount.')
      return
    }
    setSubmitting(true)
    try {
      // The ticked (or oldest) invoices take what they are owed; anything more carries on to the client's other open invoices in date
      // order. Whatever is left once every open invoice is settled stays on the last one as an extra payment, shown in green, to adjust
      // against a future invoice.
      // Ties together the rows one receipt is split into across invoices.
      const receiptId = crypto.randomUUID()
      for (const part of splitReceipt(amt, splitRows, picked)) {
        await createPayment.mutateAsync({
          invoice_id: part.invoiceId,
          date,
          amount: part.amount,
          payment_mode: accountId === CASH ? 'Cash' : 'Bank',
          bank_account_id: accountId === CASH ? null : accountId,
          is_retention_release: part.release,
          // Held GST that the client released: the whole part is GST.
          gst_component: part.gst ? part.amount : 0,
          receipt_id: receiptId,
        })
      }
      setClientId('')
      setPicked(new Set())
      setAmountTyped(false)
      setDate(todayStr())
      setAmount('0')
      setAccountId(cbiAccountId)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not record receipt.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <details className="toggle-section" open>
      <summary>Record receipts</summary>
      <form className="form-grid" onSubmit={handleSubmit} style={{ marginTop: 16 }}>
        <div className="field full rr-client">
          <label>Client</label>
          <SearchableSelect
            items={clients}
            value={clientId}
            onChange={handleClientChange}
            getId={(c) => c.id}
            getLabel={(c) => clientLabel(c)}
            placeholder="— Select client —"
          />
        </div>

        {clientId && (
          <div className="field full rr-invoice">
            <label>Invoices (optional): tick one or more</label>
            {clientOpenInvoices.length === 0 ? (
              <div className="note" style={{ marginTop: 2, color: 'var(--red)' }}>
                No outstanding invoices for this client.
              </div>
            ) : (
              <>
                <div className="invoice-picks" role="group" aria-label="Invoices this receipt is for">
                  {clientOpenInvoices.map((row) => {
                    const id = row.invoice.id
                    const share = gets(id)
                    const ticked = picked.has(dueKey(id)) || picked.has(gstKey(id))
                    return (
                      <div key={id} className={ticked ? 'invoice-pick active' : 'invoice-pick'}>
                        <span className="ip-main">
                          <span className="ip-no">{nameOf(row.invoice)}</span>
                          <span className="ip-date">
                            {fmtDate(row.invoice.invoice_date)}
                            {share > 0.005 && <span className="ip-gets"> · receives {fmt(share)}</span>}
                          </span>
                        </span>
                        <span className="ip-ticks">
                          {row.due > 0.005 && (
                            <label className={picked.has(dueKey(id)) ? 'ip-tick active' : 'ip-tick'}>
                              <input type="checkbox" checked={picked.has(dueKey(id))} onChange={() => toggle(dueKey(id))} />
                              <span>
                                Due <strong>{fmt(row.due)}</strong>
                              </span>
                            </label>
                          )}
                          {row.gst > 0.005 && (
                            <label className={picked.has(gstKey(id)) ? 'ip-tick ip-tick-gst active' : 'ip-tick ip-tick-gst'}>
                              <input type="checkbox" checked={picked.has(gstKey(id))} onChange={() => toggle(gstKey(id))} />
                              <span>
                                GST <strong>{fmt(row.gst)}</strong>
                              </span>
                            </label>
                          )}
                        </span>
                      </div>
                    )
                  })}
                </div>
                <div className="ip-foot">
                  <span>{picked.size ? `${picked.size} ticked · ${fmt(tickedTotal)}` : 'Nothing ticked: the money goes to the oldest balance due first. GST is received only when ticked.'}</span>
                  <span className="ip-actions">
                    <button type="button" className="btn link" onClick={() => pick(new Set(allKeys))}>
                      Tick all
                    </button>
                    {picked.size > 0 && (
                      <button type="button" className="btn link" onClick={() => pick(new Set())}>
                        Clear
                      </button>
                    )}
                    {picked.size > 0 && Math.abs(typed - tickedTotal) > 0.005 && (
                      <button
                        type="button"
                        className="btn link"
                        onClick={() => {
                          setAmount(String(tickedTotal))
                          setAmountTyped(false)
                        }}
                      >
                        Use {fmt(tickedTotal)}
                      </button>
                    )}
                  </span>
                </div>
                {spill > 0.005 && (
                  <div className="note" style={{ marginTop: 2 }}>
                    {fmt(spill)} is more than the ticked invoices owe, so it goes to the client's other open invoices, oldest first.
                  </div>
                )}
                {over > 0.005 && (
                  <div className="note" style={{ marginTop: 2 }}>
                    {fmt(over)} is more than everything owed. It stays as an extra payment, to adjust against a future invoice.
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <div className="field-row rr-row2">
          <div className="field rr-date">
            <label>Date</label>
            <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="field rr-amount">
            <label>Amount (₹)</label>
            <CurrencyInput
              value={amount}
              onValueChange={(v) => {
                setAmount(v)
                setAmountTyped(parseINR(v) > 0)
              }}
              required
            />
          </div>
        </div>

        <div className="field full rr-account">
          <label>Account</label>
          <div className="pill-tabs">
            {accountOptions.map((a) => (
              <button
                key={a.id}
                type="button"
                className={accountId === a.id ? 'pill active' : 'pill'}
                onClick={() => setAccountId(a.id)}
              >
                {a.name}
              </button>
            ))}
          </div>
        </div>

        <div className="field full rr-submit">
          <Button type="submit" disabled={submitting || (!!clientId && clientOpenInvoices.length === 0)}>
            {submitting ? 'Adding…' : 'Add receipt'}
          </Button>
        </div>
      </form>

      {formError && (
        <div className="note" style={{ color: 'var(--red)', marginTop: -10 }}>
          {formError}
        </div>
      )}
    </details>
  )
}
