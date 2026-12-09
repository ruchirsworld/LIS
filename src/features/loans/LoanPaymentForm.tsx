import { useState } from 'react'
import { Button } from '../../components/ui'
import { CurrencyInput } from '../../components/CurrencyInput'
import { SearchableSelect } from '../../components/SearchableSelect'
import { PaymentAccountPicker, CASH_ACCOUNT, bankAccountIdOf, paymentModeOf } from '../../components/PaymentAccountPicker'
import { useCreateLoanPayment, useUpdateLoanPayment } from '../../lib/queries/loans'
import { fmt, parseINR } from '../../lib/calc/format'
import { getErrorMessage } from '../../lib/errors'
import type { Database } from '../../types/database'

type Loan = Database['public']['Tables']['loans']['Row']
type LoanPayment = Database['public']['Tables']['loan_payments']['Row']

function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

/** The fields and the save for one loan repayment: a new one against `loanId`, or an existing one being changed. */
export function LoanPaymentFields({
  loanId,
  payment,
  onClose,
}: {
  loanId: string
  /** Given: the repayment is changed. Left out: a new one is recorded. */
  payment?: LoanPayment
  onClose: () => void
}) {
  const createPayment = useCreateLoanPayment()
  const updatePayment = useUpdateLoanPayment()

  const [date, setDate] = useState(payment?.date ?? todayStr())
  const [principalPaid, setPrincipalPaid] = useState(String(payment?.principal_paid ?? 0))
  const [interestPaid, setInterestPaid] = useState(String(payment?.interest_paid ?? 0))
  const [reference, setReference] = useState(payment?.reference ?? '')
  // '' picks the default account once the list has loaded; a saved repayment keeps its own.
  const [accountId, setAccountId] = useState(payment ? payment.bank_account_id ?? CASH_ACCOUNT : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    const principal = parseINR(principalPaid)
    const interest = parseINR(interestPaid)
    if (!date || principal + interest <= 0) {
      setError('Enter a principal or interest amount.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const patch = {
        date,
        principal_paid: principal,
        interest_paid: interest,
        reference: reference.trim() || null,
        payment_mode: paymentModeOf(accountId),
        bank_account_id: bankAccountIdOf(accountId),
      }
      if (payment) await updatePayment.mutateAsync({ id: payment.id, patch })
      else await createPayment.mutateAsync({ loan_id: loanId, ...patch })
      onClose()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not save payment.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="pay-form">
      <div className="field">
        <label>Payment date</label>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div className="field">
        <label>Principal paid (₹)</label>
        <CurrencyInput value={principalPaid} onValueChange={setPrincipalPaid} />
      </div>
      <div className="field">
        <label>Interest paid (₹)</label>
        <CurrencyInput value={interestPaid} onValueChange={setInterestPaid} />
      </div>
      <PaymentAccountPicker style={{ flexBasis: '100%' }} value={accountId} onChange={setAccountId} />

      <div className="field">
        <label>Reference</label>
        <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} />
      </div>
      <Button type="button" onClick={save} disabled={saving}>
        {saving ? 'Saving…' : payment ? 'Save changes' : 'Save payment'}
      </Button>
      <Button type="button" variant="secondary" onClick={onClose}>
        Cancel
      </Button>
      {error && (
        <div className="note" style={{ color: 'var(--red)', flexBasis: '100%' }}>
          {error}
        </div>
      )}
    </div>
  )
}

/** The form under a loan's row in the table. */
export function LoanPaymentForm({ loanId, colSpan, onClose }: { loanId: string; colSpan: number; onClose: () => void }) {
  return (
    <tr className="pay-form-row">
      <td colSpan={colSpan}>
        <LoanPaymentFields loanId={loanId} onClose={onClose} />
      </td>
    </tr>
  )
}

/** The popup behind the "Record payment" button: pick the loan (or arrive with one chosen), then enter the repayment. */
export function RecordLoanPaymentFields({
  loans,
  outstandingOf,
  initialLoanId,
  onClose,
}: {
  loans: Loan[]
  outstandingOf: (loan: Loan) => number
  initialLoanId?: string
  onClose: () => void
}) {
  const [loanId, setLoanId] = useState(initialLoanId ?? '')
  const loan = loans.find((l) => l.id === loanId)
  return (
    <div>
      <div className="field" style={{ marginBottom: 12 }}>
        <label>Loan</label>
        <SearchableSelect
          items={loans}
          value={loanId}
          onChange={setLoanId}
          getId={(l) => l.id}
          getLabel={(l) => `${l.display_id ?? 'Loan'} · ${l.lender} · outstanding ${fmt(outstandingOf(l))}`}
          placeholder="— Select loan —"
        />
      </div>
      {loan ? (
        // Keyed so choosing another loan starts a fresh form.
        <LoanPaymentFields key={loan.id} loanId={loan.id} onClose={onClose} />
      ) : (
        <div className="note">Pick the loan this payment is for.</div>
      )}
    </div>
  )
}
