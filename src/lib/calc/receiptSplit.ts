// How one client receipt is split across invoices: the ticked invoices first (oldest first), then, if money is left, the client's other open invoices
// (oldest first). Each invoice takes its ordinary balance, then any retention whose release date has arrived. Money left after every open invoice is
// settled stays on the last invoice in the line as an extra payment, to adjust against a future one.

export interface SplitRow {
  invoiceId: string
  /** Ordinary balance that can be collected now. */
  collectible: number
  /** Retention that is due for release. */
  releasable: number
}

export interface SplitPart {
  invoiceId: string
  amount: number
  /** A recorded release of retention. */
  release: boolean
  /** Money beyond everything the invoice owes. */
  extra: boolean
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** `rows` are the client's open invoices, oldest first. `picked` holds the ticked invoice ids (empty: simply oldest first). */
export function splitReceipt(amount: number, rows: SplitRow[], picked: ReadonlySet<string>): SplitPart[] {
  const order = [...rows.filter((r) => picked.has(r.invoiceId)), ...rows.filter((r) => !picked.has(r.invoiceId))]
  const parts: SplitPart[] = []
  let remaining = round2(amount)
  for (const row of order) {
    if (remaining <= 0.005) break
    const ordinary = round2(Math.min(remaining, row.collectible))
    if (ordinary > 0.005) {
      parts.push({ invoiceId: row.invoiceId, amount: ordinary, release: false, extra: false })
      remaining = round2(remaining - ordinary)
    }
    const release = round2(Math.min(remaining, row.releasable))
    if (release > 0.005) {
      parts.push({ invoiceId: row.invoiceId, amount: release, release: true, extra: false })
      remaining = round2(remaining - release)
    }
  }
  if (remaining > 0.005 && order.length) {
    // With ticked invoices only, the extra stays on the last ticked one when nothing else is open.
    parts.push({ invoiceId: order[order.length - 1].invoiceId, amount: remaining, release: false, extra: true })
  }
  return parts
}

/** What the ticked invoices owe between them. */
export function pickedTotal(rows: SplitRow[], picked: ReadonlySet<string>): number {
  return round2(rows.filter((r) => picked.has(r.invoiceId)).reduce((s, r) => s + r.collectible + r.releasable, 0))
}
