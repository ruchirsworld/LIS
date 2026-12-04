// A record list on a phone is a short two-line card: who or what, the amount, the date and a short detail. Everything else is read after pressing the
// card's arrow. These lists say which column heading fills each place, in order of preference.

export type CardSlot = 'title' | 'amount' | 'date' | 'detail'

const PREFERENCE: Record<CardSlot, string[]> = {
  title: ['vendor', 'project', 'client', 'lender', 'partner', 'worker', 'staff', 'name', 'trip', 'user', 'supervisor', 'what', 'from', 'description', 'invoice', 'type', 'id'],
  amount: ['total', 'net payable', 'net (ex gst)', 'amount', 'principal', 'spent', 'paid', 'opening balance', 'daily rate', 'total value', 'budget', 'wages', 'outstanding'],
  date: ['date', 'invoice date', 'date taken', 'dates', 'period', 'start date', 'start', 'entered on'],
  detail: [
    'description',
    'details',
    'against bill',
    'against invoice',
    'against expense',
    'sub-head',
    'cost center',
    'invoice no.',
    'type',
    'to',
    'from',
    'traveler',
    'category',
    'role',
    'notes',
    'supervisor',
    'account number',
    'account',
    'city',
    'client',
    'phone',
    'reference',
    'status',
    'code',
    'id',
  ],
}

/** Which column (by position) goes in each place of the card. A column fills one place only. */
export function pickSlots(headings: string[]): Partial<Record<CardSlot, number>> {
  const names = headings.map((h) => h.trim().toLowerCase())
  const used = new Set<number>()
  const out: Partial<Record<CardSlot, number>> = {}
  // The amount and the date are settled first, so a title or detail never takes them.
  for (const slot of ['amount', 'date', 'title', 'detail'] as const) {
    for (const wanted of PREFERENCE[slot]) {
      const i = names.findIndex((n, idx) => n === wanted && !used.has(idx))
      if (i >= 0) {
        out[slot] = i
        used.add(i)
        break
      }
    }
  }
  return out
}
