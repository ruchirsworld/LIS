import { confirmAction, toast } from '../../lib/feedback'
import { fmt, fmtDate } from '../../lib/calc/format'
import { useDeleteVendorBillPayment, useVendorBillPayments } from '../../lib/queries/purchases'
import { useExpenseReimbursements } from '../../lib/queries/expenses'

/** Delete a payment to a vendor, the same way from every list: it asks first, saying what else goes with it. Only Admin is offered this. */
export function useRemoveVendorPayment() {
  const { data: payments } = useVendorBillPayments()
  const { data: reimbursements } = useExpenseReimbursements()
  const deletePayment = useDeleteVendorBillPayment()

  return async function removeVendorPayment(id: string) {
    const p = payments?.find((x) => x.id === id)
    if (!p) {
      toast('error', 'This payment could not be found. Refresh the page and try again.')
      return
    }
    // Made by the database from a vendor advance: it follows the advance and the bill.
    if (p.payment_mode === 'Advance') {
      toast('error', 'This payment was made automatically from an advance. To change it, change the advance or the bill.')
      return
    }
    const linked = (reimbursements ?? []).filter((r) => r.vendor_bill_payment_id === id)
    const repaid = linked.reduce((s, r) => s + Number(r.amount || 0), 0)
    const ok = await confirmAction({
      title: 'Delete vendor payment',
      message:
        `Delete payment ${p.display_id ?? ''} of ${fmt(p.amount)} dated ${fmtDate(p.date)}? The bill will show this amount as due again.` +
        (linked.length ? ` The reimbursement of ${fmt(repaid)} recorded against this payment is deleted with it.` : '') +
        ' This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (ok) deletePayment.mutate(id)
  }
}
