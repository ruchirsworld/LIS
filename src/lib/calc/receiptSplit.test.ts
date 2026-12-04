import { describe, expect, it } from 'vitest'
import { pickedTotal, splitReceipt, type SplitRow } from './receiptSplit'

const rows: SplitRow[] = [
  { invoiceId: 'a', collectible: 10000, releasable: 0 },
  { invoiceId: 'b', collectible: 20000, releasable: 1000 },
  { invoiceId: 'c', collectible: 5000, releasable: 0 },
]
const show = (parts: ReturnType<typeof splitReceipt>) => parts.map((p) => `${p.invoiceId}:${p.amount}${p.release ? ':release' : ''}${p.extra ? ':extra' : ''}`)

describe('splitReceipt', () => {
  it('goes oldest first when nothing is ticked', () => {
    expect(show(splitReceipt(15000, rows, new Set()))).toEqual(['a:10000', 'b:5000'])
  })

  it('pays only the ticked invoices when the money matches what they owe', () => {
    expect(show(splitReceipt(15000, rows, new Set(['c', 'a'])))).toEqual(['a:10000', 'c:5000'])
    expect(pickedTotal(rows, new Set(['a', 'c']))).toBe(15000)
  })

  it('fills ticked invoices oldest first when the money falls short', () => {
    expect(show(splitReceipt(12000, rows, new Set(['a', 'c'])))).toEqual(['a:10000', 'c:2000'])
  })

  it('takes the ordinary balance, then the retention due for release', () => {
    expect(show(splitReceipt(21000, rows, new Set(['b'])))).toEqual(['b:20000', 'b:1000:release'])
    expect(pickedTotal(rows, new Set(['b']))).toBe(21000)
  })

  it('carries money beyond the ticked invoices to the other open ones', () => {
    expect(show(splitReceipt(17000, rows, new Set(['c'])))).toEqual(['c:5000', 'a:10000', 'b:2000'])
  })

  it('leaves what is over after everything on the last invoice as an extra payment', () => {
    expect(show(splitReceipt(40000, rows, new Set(['a'])))).toEqual(['a:10000', 'b:20000', 'b:1000:release', 'c:5000', 'c:4000:extra'])
  })

  it('keeps paise exact', () => {
    const parts = splitReceipt(100.3, [{ invoiceId: 'x', collectible: 100.1, releasable: 0 }, { invoiceId: 'y', collectible: 50, releasable: 0 }], new Set())
    expect(show(parts)).toEqual(['x:100.1', 'y:0.2'])
  })
})
