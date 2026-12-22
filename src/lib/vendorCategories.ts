/** The kinds of vendor offered when adding one; others can be typed. */
export const VENDOR_CATEGORIES = ['Plant Nursery', 'Material', 'Contractor', 'Manpower Supplier', 'Equipment Rental']

/** A vendor can be of several kinds. They are kept in its one category field, separated by commas. */
export function categoriesOf(category: string | null | undefined): string[] {
  return (category ?? '').split(',').map((c) => c.trim()).filter(Boolean)
}

export function hasCategory(category: string | null | undefined, name: string): boolean {
  return categoriesOf(category).includes(name)
}

/** The value to save: each kind once, spelled as offered where it is one of the standard ones. */
export function joinCategories(picked: string[]): string | null {
  const kept: string[] = []
  for (const name of picked.flatMap(categoriesOf)) {
    const spelled = VENDOR_CATEGORIES.find((c) => c.toLowerCase() === name.toLowerCase()) ?? name
    if (!kept.some((k) => k.toLowerCase() === spelled.toLowerCase())) kept.push(spelled)
  }
  return kept.length ? kept.join(', ') : null
}

/** Every kind in use among these vendors, for the filter buttons. */
export function categoriesInUse(vendors: { category: string | null }[] | undefined): string[] {
  return Array.from(new Set((vendors ?? []).flatMap((v) => categoriesOf(v.category)))).sort()
}
