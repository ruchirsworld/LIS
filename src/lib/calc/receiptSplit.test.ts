import { describe, expect, it } from 'vitest'
import { gstKey, pickedTotal, splitReceipt, type SplitRow } from './receiptSplit'

const rows: SplitRow[] = [
  { invoiceId: 'a', collectible: 10000, releasable: 0 },
  { invoiceId: 'b', collectible: 20000, releasable: 1000 },
  { invoiceId: 'c', collectible: 5000, releasable: 0 },
]
const show = (parts: ReturnType<typeof splitReceipt>) =>
  parts.map((p) => `${p.invoiceId}:${p.amount}${p.release ? ':release' : ''}${p.gst ? ':gst' : ''}${p.extra ? ':extra' : ''}`)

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

describe('splitReceipt with held GST', () => {
  // RA01 and RA02 are paid apart from their GST; RA06 still has its balance and its GST.
  const held: SplitRow[] = [
    { invoiceId: 'ra01', collectible: 0, releasable: 0, gstHeld: 111765.06 },
    { invoiceId: 'ra02', collectible: 0, releasable: 0, gstHeld: 47899.26 },
    { invoiceId: 'ra06', collectible: 37743.02, releasable: 0, gstHeld: 6943.5 },
  ]

  it('records ticked GST as GST released', () => {
    const picked = new Set([gstKey('ra01'), gstKey('ra02')])
    expect(pickedTotal(held, picked)).toBe(159664.32)
    expect(show(splitReceipt(159664.32, held, picked))).toEqual(['ra01:111765.06:gst', 'ra02:47899.26:gst'])
  })

  it('pays a ticked balance and ticked GST on the same invoice, the balance first', () => {
    const picked = new Set(['ra06', gstKey('ra06')])
    expect(pickedTotal(held, picked)).toBe(44686.52)
    expect(show(splitReceipt(40000, held, picked))).toEqual(['ra06:37743.02', 'ra06:2256.98:gst'])
  })

  it('sends money beyond the ticked GST to balances due, never to GST that was not ticked', () => {
    const picked = new Set([gstKey('ra01'), gstKey('ra02')])
    expect(show(splitReceipt(159675, held, picked))).toEqual(['ra01:111765.06:gst', 'ra02:47899.26:gst', 'ra06:10.68'])
  })

  it('with nothing ticked, pays balances due only', () => {
    expect(show(splitReceipt(50000, held, new Set()))).toEqual(['ra06:37743.02', 'ra06:12256.98:extra'])
  })
})
