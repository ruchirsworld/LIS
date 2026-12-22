import { useState } from 'react'
import { VENDOR_CATEGORIES } from '../lib/vendorCategories'

/** A vendor's kinds: tap as many as apply, and type any that is not listed. */
export function CategoryPicker({
  id,
  picked,
  onChange,
  other,
  onOtherChange,
}: {
  id: string
  picked: string[]
  onChange: (picked: string[]) => void
  other: string
  onOtherChange: (other: string) => void
}) {
  // A vendor's own typed kinds stay on offer, so unticking one by mistake can be undone.
  const [options] = useState(() => [...VENDOR_CATEGORIES, ...picked.filter((c) => !VENDOR_CATEGORIES.includes(c))])

  return (
    <div className="field full">
      <label htmlFor={id}>Category (pick all that apply)</label>
      <div className="pill-tabs" role="group" aria-label="Category" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
        {options.map((c) => {
          const on = picked.includes(c)
          return (
            <button
              key={c}
              type="button"
              className={on ? 'pill active' : 'pill'}
              aria-pressed={on}
              onClick={() => onChange(on ? picked.filter((p) => p !== c) : [...picked, c])}
            >
              {on ? '✓ ' : ''}
              {c}
            </button>
          )
        })}
      </div>
      <input id={id} type="text" placeholder="Other category (optional)" value={other} onChange={(e) => onOtherChange(e.target.value)} />
    </div>
  )
}
