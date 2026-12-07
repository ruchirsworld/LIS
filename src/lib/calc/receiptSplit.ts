// How one client receipt is split across invoices. Each open invoice offers up to two things that can be ticked: its balance due (and any
// retention whose release date has arrived) and, for a client that holds GST back until proof of deposit, the GST it is still holding. The ticked
// things are paid first, invoice by invoice oldest first (the balance before the GST); money left over goes to the balance due on the client's other
// open invoices, oldest first, never to held GST that was not ticked. Money left after that stays on the last invoice as an extra payment.

export interface SplitRow {
  invoiceId: string
  /** Ordinary balance that can be collected now. */
  collectible: number
  /** Retention that is due for release. */
  releasable: number
  /** GST the client is still holding back on this invoice. */
  gstHeld?: number
}

export interface SplitPart {
  invoiceId: string
  amount: number
  /** A recorded release of retention. */
  release: boolean
  /** A release of held GST: recorded with the whole amount as "of which GST released". */
  gst: boolean
  /** Money beyond everything the invoice owes. */
  extra: boolean
}

/** The key of a tickable thing: the invoice id for its balance due, the id with ":gst" for its held GST. */
export const dueKey = (invoiceId: string) => invoiceId
export const gstKey = (invoiceId: string) => `${invoiceId}:gst`

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** `rows` are the client's open invoices, oldest first. `picked` holds the ticked keys (empty: the balance due, oldest first). */
export function splitReceipt(amount: number, rows: SplitRow[], picked: ReadonlySet<string>): SplitPart[] {
  const parts: SplitPart[] = []
  let remaining = round2(amount)
  let last: string | null = null

  function payDue(row: SplitRow) {
    const ordinary = round2(Math.min(remaining, row.collectible))
    if (ordinary > 0.005) {
      parts.push({ invoiceId: row.invoiceId, amount: ordinary, release: false, gst: false, extra: false })
      remaining = round2(remaining - ordinary)
    }
    const release = round2(Math.min(remaining, row.releasable))
    if (release > 0.005) {
      parts.push({ invoiceId: row.invoiceId, amount: release, release: true, gst: false, extra: false })
      remaining = round2(remaining - release)
    }
    last = row.invoiceId
  }
  function payGst(row: SplitRow) {
    const share = round2(Math.min(remaining, row.gstHeld ?? 0))
    if (share > 0.005) {
      parts.push({ invoiceId: row.invoiceId, amount: share, release: false, gst: true, extra: false })
      remaining = round2(remaining - share)
    }
    last = row.invoiceId
  }

  // The ticked things first.
  for (const row of rows) {
    if (remaining <= 0.005) break
    if (picked.has(dueKey(row.invoiceId))) payDue(row)
    if (remaining > 0.005 && picked.has(gstKey(row.invoiceId))) payGst(row)
  }
  // Then the balance due on the invoices whose balance was not ticked.
  for (const row of rows) {
    if (remaining <= 0.005) break
    if (!picked.has(dueKey(row.invoiceId)) && row.collectible + row.releasable > 0.005) payDue(row)
  }
  if (remaining > 0.005) {
    const target = last ?? rows[rows.length - 1]?.invoiceId
    if (target) parts.push({ invoiceId: target, amount: remaining, release: false, gst: false, extra: true })
  }
  return parts
}

/** What the ticked things come to. */
export function pickedTotal(rows: SplitRow[], picked: ReadonlySet<string>): number {
  let total = 0
  for (const r of rows) {
    if (picked.has(dueKey(r.invoiceId))) total += r.collectible + r.releasable
    if (picked.has(gstKey(r.invoiceId))) total += r.gstHeld ?? 0
  }
  return round2(total)
}
