import { describe, expect, it } from 'vitest'
import { categoriesInUse, categoriesOf, hasCategory, joinCategories } from './vendorCategories'

describe('vendor categories', () => {
  it('reads one, several or none', () => {
    expect(categoriesOf('Contractor')).toEqual(['Contractor'])
    expect(categoriesOf('Material, Manpower Supplier')).toEqual(['Material', 'Manpower Supplier'])
    expect(categoriesOf(null)).toEqual([])
  })

  it('matches a whole name, not part of one', () => {
    expect(hasCategory('Material, Manpower Supplier', 'Manpower Supplier')).toBe(true)
    expect(hasCategory('Material, Manpower Supplier', 'Manpower')).toBe(false)
  })

  it('saves each kind once', () => {
    expect(joinCategories(['Contractor', ' contractor ', 'Fencing, material'])).toBe('Contractor, Fencing, Material')
    expect(joinCategories(['', '  '])).toBeNull()
  })

  it('lists the kinds in use', () => {
    expect(categoriesInUse([{ category: 'Material, Contractor' }, { category: 'Contractor' }, { category: null }])).toEqual(['Contractor', 'Material'])
  })
})
