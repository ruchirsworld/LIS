import { Modal } from '../../components/Modal'
import { useExpenses, useExpenseReimbursements } from '../../lib/queries/expenses'
import { useVendorBillPayments } from '../../lib/queries/purchases'
import { ReimbursementDue } from './ReimbursementDue'
import { useReimbursementDue } from './useReimbursementDue'

/** The dashboard's "Reimbursement due" list, with its Settle buttons, on its own: what the phone's "+" opens for Reimbursements. */
export function ReimbursementPopup({ onClose }: { onClose: () => void }) {
  const due = useReimbursementDue()
  const loading = [useExpenses(null).isLoading, useExpenseReimbursements().isLoading, useVendorBillPayments().isLoading].some(Boolean)

  return (
    <Modal title="Reimbursements" onClose={onClose} wide>
      {loading ? <div className="empty-state">Loading…</div> : due.length === 0 ? <div className="empty-state">No reimbursement is due.</div> : <ReimbursementDue />}
    </Modal>
  )
}
