import { useState } from 'react'
import type { Database } from '../../types/database'
import { categoriesInUse, hasCategory } from '../../lib/vendorCategories'

type Vendor = Database['public']['Tables']['vendors']['Row']

/** Shared "pick a vendor type, then narrow the vendor list to it" behavior
 * for the Purchase forms (Expenses' Purchase category, Vendor bills, Record
 * payments) — one category selection per form, resetting whatever vendor
 * was already picked since it may not belong to the newly selected type. */
export function useVendorCategoryFilter(
  allVendors: Vendor[] | undefined,
  onCategoryChange: () => void,
  /** The vendor currently picked on the form — a one-time vendor stays
   * pickable only while it's the selected one (just created, or the bill
   * being edited), and drops out of the list for every other bill. */
  selectedVendorId?: string
) {
  const [category, setCategoryState] = useState<string | null>(null)
  const vendors = allVendors?.filter((v) => !v.is_one_time || v.id === selectedVendorId)
  const categories = categoriesInUse(vendors)
  const filteredVendors = category ? vendors?.filter((v) => hasCategory(v.category, category)) : vendors

  function setCategory(next: string | null) {
    setCategoryState(next)
    onCategoryChange()
  }

  return { categories, category, setCategory, filteredVendors }
}

export function VendorCategoryPills({
  categories,
  category,
  onChange,
}: {
  categories: string[]
  category: string | null
  onChange: (category: string | null) => void
}) {
  if (categories.length === 0) return null
  return (
    <div className="pill-tabs" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
      <button type="button" className={category === null ? 'pill active' : 'pill'} onClick={() => onChange(null)}>
        All
      </button>
      {categories.map((cat) => (
        <button
          key={cat}
          type="button"
          className={category === cat ? 'pill active' : 'pill'}
          onClick={() => onChange(category === cat ? null : cat)}
        >
          {cat}
        </button>
      ))}
    </div>
  )
}
