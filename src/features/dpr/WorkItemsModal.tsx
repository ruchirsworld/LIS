import { useState, type FormEvent } from 'react'
import { Button } from '../../components/ui'
import { Modal } from '../../components/Modal'
import { confirmAction } from '../../lib/feedback'
import { getErrorMessage } from '../../lib/errors'
import { useDeleteDprWorkItem, useSaveDprWorkItem } from '../../lib/queries/dpr'
import { DPR_UNITS } from '../../lib/calc/dpr'
import type { DprWorkItem } from '../../types/dpr'

/** The measured items of one project's BOQ: add, change, archive, and delete the ones with no recorded work. */
export function WorkItemsModal({
  projectId,
  projectName,
  items,
  usedIds,
  onClose,
}: {
  projectId: string
  projectName: string
  items: DprWorkItem[]
  /** Items with recorded work: their unit is fixed and they can only be archived. */
  usedIds: ReadonlySet<string>
  onClose: () => void
}) {
  const save = useSaveDprWorkItem()
  const remove = useDeleteDprWorkItem()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [unit, setUnit] = useState<string>('sqm')
  const [scope, setScope] = useState('')
  const [error, setError] = useState<string | null>(null)

  function reset() {
    setEditingId(null)
    setName('')
    setScope('')
    setError(null)
  }

  function edit(item: DprWorkItem) {
    setEditingId(item.id)
    setName(item.name)
    setUnit(item.unit)
    setScope(item.total_scope != null ? String(item.total_scope) : '')
    setError(null)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Enter the name of the item.')
    const total = scope.trim() === '' ? null : Number(scope)
    if (total !== null && !(total >= 0)) return setError('The total quantity must be a number, zero or more.')
    setError(null)
    try {
      await save.mutateAsync({
        id: editingId ?? undefined,
        values: {
          name: name.trim(),
          unit,
          total_scope: total,
          ...(editingId ? {} : { project_id: projectId, sort_order: items.length + 1 }),
        },
      })
      reset()
    } catch (err) {
      setError(getErrorMessage(err, 'Could not save the item.'))
    }
  }

  async function del(item: DprWorkItem) {
    const ok = await confirmAction({
      title: 'Delete work item',
      message: `Delete "${item.name}"? It has no recorded work. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (ok) remove.mutate(item.id)
  }

  return (
    <Modal title={`Work items: ${projectName}`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <div className="field full">
          <label htmlFor="wi-name">Item (as in the BOQ)</label>
          <input id="wi-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="dpr-two full">
          <div className="field">
            <label htmlFor="wi-unit">Unit</label>
            <select id="wi-unit" value={unit} onChange={(e) => setUnit(e.target.value)} disabled={!!editingId && usedIds.has(editingId)}>
              {DPR_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="wi-scope">Total quantity</label>
            <input id="wi-scope" type="number" inputMode="decimal" min="0" step="any" value={scope} onChange={(e) => setScope(e.target.value)} />
          </div>
        </div>
        <div className="field full" style={{ display: 'flex', gap: 8 }}>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : editingId ? 'Save changes' : 'Add item'}
          </Button>
          {editingId && (
            <Button type="button" variant="secondary" onClick={reset}>
              Cancel
            </Button>
          )}
        </div>
      </form>
      {error && (
        <div className="note" style={{ color: 'var(--red)' }}>
          {error}
        </div>
      )}

      <ul className="dpr-list" style={{ marginTop: 16 }}>
        {items.length === 0 && <li className="note">No work items yet.</li>}
        {items.map((item) => (
          <li key={item.id} className="dpr-item-row">
            <div className="dpr-item-main">
              <strong>{item.name}</strong>
              <span className="note">
                {item.total_scope != null ? `${item.total_scope} ${item.unit}` : `${item.unit}, no total`}
                {item.archived_at ? ' · archived' : ''}
              </span>
            </div>
            <div className="dpr-item-actions">
              <button type="button" className="btn link" onClick={() => edit(item)}>
                Edit
              </button>
              <button type="button" className="btn link" onClick={() => save.mutate({ id: item.id, values: { archived_at: item.archived_at ? null : new Date().toISOString() } })}>
                {item.archived_at ? 'Restore' : 'Archive'}
              </button>
              {!usedIds.has(item.id) && (
                <button type="button" className="btn link dpr-delete" onClick={() => void del(item)}>
                  Delete
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
