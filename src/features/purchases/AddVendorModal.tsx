import { useState, type FormEvent } from 'react'
import { Button } from '../../components/ui'
import { Modal } from '../../components/Modal'
import { useCreateVendorFull } from '../../lib/queries/admin'
import { getErrorMessage } from '../../lib/errors'
import { cleanGstin, isValidGstin, isValidPan, panOfGstin } from '../../lib/gst'
import type { Database } from '../../types/database'
import { CityField } from '../../components/CityField'
import { CategoryPicker } from '../../components/CategoryPicker'
import { joinCategories } from '../../lib/vendorCategories'

type Vendor = Database['public']['Tables']['vendors']['Row']

/** Full vendor-detail popup, opened from the "add a new vendor" checkbox
 * next to VendorCombobox — mirrors AdminPage's VendorForm fields, so a
 * vendor added on the fly while billing gets the same real record (name,
 * category, phone, GST/PAN, address) instead of a name-only stub. */
export function AddVendorModal({
  initialName,
  onClose,
  onCreated,
}: {
  initialName?: string
  onClose: () => void
  onCreated: (vendor: Vendor) => void
}) {
  const createVendor = useCreateVendorFull()

  const [name, setName] = useState(initialName ?? '')
  const [picked, setPicked] = useState<string[]>([])
  const [otherCategory, setOtherCategory] = useState('')
  const [contactPerson, setContactPerson] = useState('')
  const [phone, setPhone] = useState('')
  const [gstin, setGstin] = useState('')
  const [pan, setPan] = useState('')
  const [address, setAddress] = useState('')
  const [city, setCity] = useState('')
  const [isOneTime, setIsOneTime] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    if (!name.trim()) {
      setFormError('Vendor name is required.')
      return
    }
    const g = cleanGstin(gstin)
    const p = pan.trim().toUpperCase() || panOfGstin(g)
    if (g && !isValidGstin(g)) {
      setFormError('That GSTIN is not valid — it should be 15 characters, like 07ABCDE1234F1Z5.')
      return
    }
    if (p && !isValidPan(p)) {
      setFormError('That PAN is not valid — it should be 10 characters, like ABCDE1234F.')
      return
    }
    setSubmitting(true)
    try {
      const created = await createVendor.mutateAsync({
        name: name.trim(),
        category: joinCategories([...picked, otherCategory]),
        contact_person: contactPerson.trim() || null,
        phone: phone.trim() || null,
        gstin: g || null,
        pan: p || null,
        address: address.trim() || null,
        city: city.trim() || null,
        is_one_time: isOneTime,
      })
      onCreated(created)
    } catch (err) {
      setFormError(getErrorMessage(err, 'Could not save vendor.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal title="Add a new vendor" onClose={onClose}>
      <form className="form-grid" onSubmit={handleSubmit}>
        <div className="field full">
          <label>Vendor name</label>
          <input type="text" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <CategoryPicker id="av-category" picked={picked} onChange={setPicked} other={otherCategory} onOtherChange={setOtherCategory} />
        <div className="field">
          <label>Contact person</label>
          <input type="text" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} />
        </div>
        <div className="field">
          <label>Phone no.</label>
          <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <div className="field">
          <label>GSTIN</label>
          <input type="text" maxLength={15} placeholder="Leave blank if unregistered" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} />
        </div>
        <div className="field">
          <label>PAN (needed for TDS)</label>
          <input type="text" maxLength={10} placeholder={panOfGstin(gstin) || 'ABCDE1234F'} value={pan} onChange={(e) => setPan(e.target.value.toUpperCase())} />
        </div>
        <CityField id="av-city" value={city} onChange={setCity} />
        <div className="field full">
          <label>Address</label>
          <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        <div className="field full row-inline">
          <input type="checkbox" id="av-one-time" checked={isOneTime} onChange={(e) => setIsOneTime(e.target.checked)} />
          <label htmlFor="av-one-time">
            One-time vendor — use for this bill only and keep out of the vendor list
          </label>
        </div>

        <div className="field full" style={{ display: 'flex', gap: 8 }}>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Saving…' : 'Add vendor'}
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>

        {formError && (
          <div className="note" style={{ color: 'var(--red)' }}>
            {formError}
          </div>
        )}
      </form>
    </Modal>
  )
}
