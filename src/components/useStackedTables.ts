import { useEffect, type RefObject } from 'react'
import { pickSlots } from '../lib/cardSlots'

/** On a phone every table turns into a stack of cards. The cards need each cell to know its column heading, so this copies the heading
 * text onto the cells (data-label) and marks date and amount cells, which the card puts first. It watches the page, so tables that load
 * later are labelled too. On wider screens it does nothing. */
export function useStackedTables(rootRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const mq = window.matchMedia('(max-width: 900px)')
    let frame = 0

    function label(table: HTMLTableElement) {
      const headRow = table.tHead?.rows[table.tHead.rows.length - 1]
      if (!headRow) return
      const headings: string[] = []
      for (const th of Array.from(headRow.cells)) {
        // A sortable heading carries its sort arrow in the text; the card label is just the name.
        const text = (th.textContent ?? '').replace(/[▲▼⇅]/g, '').trim()
        for (let i = 0; i < th.colSpan; i++) headings.push(text)
      }
      // A record list (compact-list) shows a short card: who, how much, when and a short detail. The arrow opens the rest.
      const compact = table.classList.contains('compact-list')
      const slotAt = new Map(compact ? Object.entries(pickSlots(headings)).map(([slot, i]) => [i, slot]) : [])
      for (const body of Array.from(table.tBodies)) {
        for (const row of Array.from(body.rows)) {
          // Only the record rows themselves: group headings, opened details and forms span columns and stay as they are.
          const isRecord = compact && row.cells.length === headings.length && Array.from(row.cells).every((c) => c.colSpan === 1)
          if (isRecord && !row.dataset.card) row.dataset.card = '1'
          let col = 0
          for (const cell of Array.from(row.cells)) {
            if (cell.colSpan === 1) {
              const heading = headings[col] ?? ''
              if (cell.dataset.label !== heading) cell.dataset.label = heading
              const role = /^date$/i.test(heading) ? 'date' : /^(amount|total)$/i.test(heading) ? 'amount' : ''
              if (role) cell.dataset.role = role
              if (isRecord) {
                const slot = cell.querySelector(':scope > .row-expand-btn')
                  ? 'arrow'
                  : cell.querySelector(':scope > .row-menu')
                    ? 'menu'
                    : cell.querySelector(':scope > input[type="checkbox"]')
                      ? 'lead'
                      : cell.textContent?.trim() === '—'
                        ? ''
                        : (slotAt.get(col) ?? '')
                if (cell.dataset.slot !== slot) cell.dataset.slot = slot
              }
            }
            col += cell.colSpan
          }
        }
      }
    }

    function run() {
      frame = 0
      if (!mq.matches) return
      root!.querySelectorAll<HTMLTableElement>('table.data').forEach(label)
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(run)
    }

    const observer = new MutationObserver(schedule)
    observer.observe(root, { childList: true, subtree: true })
    mq.addEventListener('change', schedule)
    schedule()
    return () => {
      observer.disconnect()
      mq.removeEventListener('change', schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [rootRef])
}
