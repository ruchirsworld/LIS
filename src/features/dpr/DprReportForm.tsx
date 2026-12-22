import { useState, type FormEvent } from 'react'
import { Button, StatusTag } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { confirmAction, toast } from '../../lib/feedback'
import { getErrorMessage } from '../../lib/errors'
import { useStaff } from '../../lib/queries/masters'
import { useHolidays } from '../../lib/queries/hr'
import { useStaffAttendanceForDate, useStaffProjectAssignmentsForDate } from '../../lib/queries/teamTracking'
import { deleteDprPhoto, uploadDprPhoto, useDprContractors, useDprReportForDate, useSaveDpr } from '../../lib/queries/dpr'
import { PhotoPicker } from './DprPhotos'
import { WeatherButton } from './WeatherButton'
import { usePendingPhotos } from './usePendingPhotos'
import { fmtDate } from '../../lib/calc/format'
import { DPR_TRADES, DPR_UNITS, TRADE_LABEL, addDays, canEditDate, cumulativeByItem, indiaToday, itemProgress, SUPERVISOR_BACKDATE_DAYS } from '../../lib/calc/dpr'
import {
  buildDprPayload,
  crewOnSite,
  emptyDprForm,
  formFromReport,
  lastManpower,
  manpowerGrid,
  manpowerTotals,
  typedNumber,
  type DprForm,
  type ManpowerSource,
} from '../../lib/calc/dprForm'
import { draftKey, readDraft, removeDraft, writeDraft, type DprDraft } from '../../lib/dprDraft'
import type { DprPhoto, DprReportFull } from '../../types/dpr'
import type { DprData, DprProject } from './useDprData'

const qty = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 })

/** One project's report for one day. Picking a date that already has a report opens it for changes. */
export function DprReportForm({ project, data, date, onDate, onClose }: { project: DprProject; data: DprData; date: string; onDate: (date: string) => void; onClose: (saved?: boolean) => void }) {
  const { profile } = useAuth()
  const today = indiaToday()
  const allowed = canEditDate(profile?.role, date, today)
  const report = useDprReportForDate(project.id, date)

  return (
    <div className="dpr dpr-form">
      <section className="hub-card">
        <div className="field">
          <label htmlFor="dpr-date">Date</label>
          <input
            id="dpr-date"
            type="date"
            value={date}
            max={today}
            min={profile?.role === 'supervisor' ? addDays(today, -SUPERVISOR_BACKDATE_DAYS) : undefined}
            onChange={(e) => e.target.value && onDate(e.target.value)}
          />
        </div>
      </section>

      {!allowed ? (
        <div className="empty-state">{date > today ? 'A report cannot be dated in the future.' : 'You can add or change reports only for today and the two days before.'}</div>
      ) : report.data !== undefined ? (
        <Fields key={`${project.id}|${date}`} project={project} data={data} date={date} report={report.data} refetch={report.refetch} onClose={onClose} />
      ) : (
        <div className="empty-state">{report.error ? `${getErrorMessage(report.error, 'Could not open this date.')} Anything you had typed is kept on this device.` : 'Loading…'}</div>
      )}
    </div>
  )
}

function Fields({
  project,
  data,
  date,
  report,
  refetch,
  onClose,
}: {
  project: DprProject
  data: DprData
  date: string
  report: DprReportFull | null
  refetch: () => Promise<unknown>
  onClose: (saved?: boolean) => void
}) {
  const { profile } = useAuth()
  const key = draftKey(profile?.id ?? '', project.id, date)
  const [draft, setDraft] = useState<DprDraft | null>(() => readDraft(key))
  const [restored] = useState(() => draft !== null)
  const [error, setError] = useState<string | null>(null)
  const save = useSaveDpr()
  const [pending, setPending] = usePendingPhotos(key)
  // What the Save button says while it works, or empty when idle.
  const [busy, setBusy] = useState('')
  const savedPhotos = [...(report?.dpr_photos ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at))

  // Until something is typed the form shows what is saved; after that it shows the draft.
  const version = report?.updated_at ?? null
  const form: DprForm = draft?.form ?? (report ? formFromReport(report) : emptyDprForm(profile?.name ?? ''))
  const changedElsewhere = draft !== null && draft.base !== version

  function change(next: Partial<DprForm>) {
    const updated = { base: draft ? draft.base : version, form: { ...form, ...next } }
    setDraft(updated)
    writeDraft(key, updated)
    setError(null)
  }
  function discard() {
    removeDraft(key)
    setDraft(null)
    setError(null)
  }
  function keepMine() {
    const updated = { base: version, form }
    setDraft(updated)
    writeDraft(key, updated)
    setError(null)
  }

  const reports = data.reports.filter((r) => r.project_id === project.id)
  const reportIds = new Set(reports.map((r) => r.id))
  const before = cumulativeByItem(reports, data.entries.filter((e) => reportIds.has(e.report_id)), { upTo: date, excludeReportId: report?.id })
  const savedItems = new Set(report?.dpr_work_entries.map((e) => e.work_item_id))
  // An archived item stays on a report that already recorded it, so saving again does not drop that quantity.
  const items = data.items.filter((i) => i.project_id === project.id && (!i.archived_at || savedItems.has(i.id)))
  const totals = manpowerTotals(form.manpower)
  const previous = lastManpower(reports, data.manpower, date)

  const contractors = useDprContractors(project.id)
  const city = project.project_location?.trim()
  // The saved contractor stays selectable even if it has since left the list.
  const keptContractor = form.contractor_name && !contractors.data?.some((c) => c.id === form.contractor_vendor_id)
  const pickContractor = (id: string) => {
    if (id === 'kept') return
    change({ contractor_vendor_id: id, contractor_name: contractors.data?.find((c) => c.id === id)?.name ?? '' })
  }

  const staff = useStaff()
  const attendance = useStaffAttendanceForDate(date)
  const assignments = useStaffProjectAssignmentsForDate(date)
  const holidays = useHolidays()
  const crew =
    staff.data && attendance.data && assignments.data && holidays.data
      ? crewOnSite(staff.data, project.id, date, indiaToday(), attendance.data, assignments.data, new Set(holidays.data.map((h) => h.date)))
      : null

  const setCount = (trade: string, source: ManpowerSource, value: string) =>
    change({ manpower: { ...form.manpower, [trade]: { ...(form.manpower[trade] ?? { own: '', agency: '' }), [source]: value } } })
  const setMaterial = (i: number, next: Partial<DprForm['materials'][number]>) => change({ materials: form.materials.map((m, n) => (n === i ? { ...m, ...next } : m)) })
  const setMachine = (i: number, next: Partial<DprForm['machinery'][number]>) => change({ machinery: form.machinery.map((m, n) => (n === i ? { ...m, ...next } : m)) })

  async function copyLast() {
    if (!previous) return
    if (totals.total > 0) {
      const ok = await confirmAction({ title: 'Replace manpower', message: `Replace the counts entered here with those of ${fmtDate(previous.date)}?`, confirmLabel: 'Replace' })
      if (!ok) return
    }
    change({ manpower: manpowerGrid(previous.rows) })
  }

  async function removePhoto(photo: DprPhoto) {
    const ok = await confirmAction({ title: 'Remove photo', message: 'Remove this photo from the report? It is deleted straight away.', confirmLabel: 'Remove', danger: true })
    if (!ok) return
    try {
      await deleteDprPhoto(photo)
      await refetch()
    } catch (err) {
      toast('error', getErrorMessage(err, 'Could not remove the photo.'))
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const built = buildDprPayload(
      form,
      { id: report?.id, updated_at: draft ? draft.base : version, project_id: project.id, report_date: date },
      new Map(items.map((i) => [i.id, i.name]))
    )
    if (!built.payload) return setError(built.error)
    setError(null)
    setBusy('Saving…')
    let reportId: string
    try {
      reportId = await save.mutateAsync(built.payload)
    } catch (err) {
      setBusy('')
      setError(`${getErrorMessage(err, 'Could not save the report.')} What you typed is kept on this device.`)
      return
    }

    // Photos go up one at a time, so a weak signal loses only what has not gone yet.
    let done = 0
    for (const photo of pending) {
      setBusy(`Uploading photo ${done + 1} of ${pending.length}…`)
      try {
        await uploadDprPhoto(project.id, reportId, photo.blob)
      } catch (err) {
        await refetch()
        removeDraft(key)
        setDraft(null)
        setBusy('')
        const left = pending.length - done
        setError(`The report is saved, but ${left} photo${left === 1 ? '' : 's'} did not upload (${getErrorMessage(err, 'no connection')}). Kept on this device: save again to retry.`)
        return
      }
      setPending((now) => now.filter((n) => n.id !== photo.id))
      done += 1
    }
    removeDraft(key)
    toast('success', 'Report saved')
    onClose(true)
  }

  const text = (id: keyof DprForm & ('other_work' | 'hindrances' | 'plan_tomorrow' | 'remarks'), label: string) => (
    <div className="field">
      <label htmlFor={`dpr-${id}`}>{label}</label>
      <textarea id={`dpr-${id}`} rows={3} value={form[id]} onChange={(e) => change({ [id]: e.target.value })} />
    </div>
  )

  return (
    <form className="dpr" onSubmit={submit} noValidate>
      {changedElsewhere ? (
        <div className="dpr-notice" role="alert">
          <span>The saved report for this date changed after you started typing.</span>
          <div className="dpr-item-actions">
            <Button type="button" variant="secondary" onClick={discard}>
              Show the saved report
            </Button>
            <Button type="button" variant="secondary" onClick={keepMine}>
              Keep what I typed
            </Button>
          </div>
        </div>
      ) : draft ? (
        <div className="dpr-notice">
          <span>{restored ? 'Your unsaved entries were restored.' : 'Not saved yet. Kept on this device until you save.'}</span>
          <Button type="button" variant="link" onClick={discard}>
            Discard them
          </Button>
        </div>
      ) : (
        report && <div className="dpr-notice">A report is already filed for this date. Change it and save.</div>
      )}

      <section className="hub-card dpr-stack">
        <div className="dpr-by-row">
          <div className="field">
            <label htmlFor="dpr-by">Prepared by</label>
            {/* The name is shown, not typed. It can be typed only if the account has no name, as a report needs one. */}
            {(report?.prepared_by ?? profile?.name ?? '').trim() ? (
              <output id="dpr-by">
                <strong>{form.prepared_by}</strong>
              </output>
            ) : (
              <input id="dpr-by" type="text" value={form.prepared_by} onChange={(e) => change({ prepared_by: e.target.value })} />
            )}
          </div>
          <WeatherButton city={city ?? ''} value={form.weather} isToday={date === indiaToday()} onFound={(weather) => change({ weather })} />
        </div>
        {form.weather && <div className="note dpr-credit">Weather: MET Norway · Map: © OpenStreetMap</div>}
      </section>

      <section className="hub-card dpr-stack">
        <div className="dpr-card-head">
          <h3 className="hub-h3">Manpower</h3>
          <strong aria-live="polite">
            Total {totals.total} <span className="note">(own {totals.own}, agency {totals.agency})</span>
          </strong>
        </div>
        {crew !== null && (
          <div className="note">
            LIS shows {crew} {profile?.role === 'supervisor' ? 'of your staff' : 'staff'} on this site on {fmtDate(date)}.
          </div>
        )}
        {contractors.data && (
          <div className="field">
            <label htmlFor="dpr-contractor">Contractor{city ? ` (manpower suppliers in ${city})` : ''}</label>
            <select
              id="dpr-contractor"
              value={keptContractor ? form.contractor_vendor_id || 'kept' : form.contractor_vendor_id}
              onChange={(e) => pickContractor(e.target.value)}
            >
              <option value="">None</option>
              {keptContractor && <option value={form.contractor_vendor_id || 'kept'}>{form.contractor_name}</option>}
              {contractors.data.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {contractors.data.length === 0 && (
              <div className="note">
                {city
                  ? `No manpower supplier in ${city} yet. Under Vendors, set the category to Manpower Supplier and the city to ${city}.`
                  : 'This project has no city, so no supplier can be matched.'}
              </div>
            )}
          </div>
        )}
        <div>
          <Button type="button" variant="secondary" onClick={() => void copyLast()} disabled={!previous}>
            Copy last report's manpower
          </Button>
          {previous && <div className="note">Last: {fmtDate(previous.date)}</div>}
        </div>
        <div className="dpr-crew">
          <span />
          <span className="note">Own</span>
          <span className="note">Agency</span>
          {DPR_TRADES.map((trade) => (
            <div key={trade} className="dpr-crew-row">
              <span>{TRADE_LABEL[trade]}</span>
              {(['own', 'agency'] as const).map((source) => (
                <div key={source} className="field">
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    aria-label={`${TRADE_LABEL[trade]}, ${source}`}
                    value={form.manpower[trade]?.[source] ?? ''}
                    onChange={(e) => setCount(trade, source, e.target.value)}
                  />
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className="hub-card dpr-stack">
        <h3 className="hub-h3">Work done today</h3>
        {items.length === 0 && <div className="note">No work items are set up for this project. Describe the work under Other work.</div>}
        {items.map((item) => {
          const done = before.get(item.id) ?? 0
          const todayQty = typedNumber(form.work[item.id] ?? '')
          const p = itemProgress(item.total_scope, done + todayQty)
          return (
            <div key={item.id} className="dpr-work">
              <div className="field">
                <label htmlFor={`dpr-w-${item.id}`}>
                  {item.name} ({item.unit})
                </label>
                <input
                  id={`dpr-w-${item.id}`}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder="Done today"
                  value={form.work[item.id] ?? ''}
                  onChange={(e) => change({ work: { ...form.work, [item.id]: e.target.value } })}
                />
              </div>
              <dl className="dpr-figures">
                <div>
                  <dt>Done before</dt>
                  <dd>{qty(done)}</dd>
                </div>
                <div>
                  <dt>After today</dt>
                  <dd>{qty(Math.round((done + todayQty) * 1000) / 1000)}</dd>
                </div>
                <div>
                  <dt>Total</dt>
                  <dd>{p.scope !== null ? qty(p.scope) : '—'}</dd>
                </div>
                <div>
                  <dt>%</dt>
                  <dd>{p.pct !== null ? `${Math.round(p.pct)}%` : '—'}</dd>
                </div>
                <div>
                  <dt>Balance</dt>
                  <dd>{p.balance !== null ? qty(p.balance) : '—'}</dd>
                </div>
              </dl>
              {p.over && (
                <StatusTag kind="pending">
                  {qty(Math.round(-(p.balance as number) * 1000) / 1000)} {item.unit} over the total. You can still save.
                </StatusTag>
              )}
            </div>
          )
        })}
        {text('other_work', 'Other work')}
      </section>

      <section className="hub-card dpr-stack">
        <h3 className="hub-h3">Materials</h3>
        {form.materials.map((m, i) => (
          <div key={i} className="dpr-line">
            <div className="field dpr-line-name">
              <input type="text" aria-label={`Material ${i + 1} name`} placeholder="Material" value={m.name} onChange={(e) => setMaterial(i, { name: e.target.value })} />
            </div>
            <div className="field">
              <input type="number" inputMode="decimal" min="0" step="any" aria-label={`Material ${i + 1} quantity`} placeholder="Quantity" value={m.quantity} onChange={(e) => setMaterial(i, { quantity: e.target.value })} />
            </div>
            <div className="field">
              <select aria-label={`Material ${i + 1} unit`} value={m.unit} onChange={(e) => setMaterial(i, { unit: e.target.value })}>
                {DPR_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="btn link dpr-delete" onClick={() => change({ materials: form.materials.filter((_, n) => n !== i) })}>
              Remove
            </button>
          </div>
        ))}
        <div>
          <Button type="button" variant="secondary" onClick={() => change({ materials: [...form.materials, { name: '', quantity: '', unit: 'nos' }] })}>
            Add material
          </Button>
        </div>
      </section>

      <section className="hub-card dpr-stack">
        <h3 className="hub-h3">Machinery</h3>
        {form.machinery.map((m, i) => (
          <div key={i} className="dpr-line">
            <div className="field dpr-line-name">
              <input type="text" aria-label={`Machine ${i + 1} name`} placeholder="Machine" value={m.name} onChange={(e) => setMachine(i, { name: e.target.value })} />
            </div>
            <div className="field">
              <input type="number" inputMode="numeric" min="1" step="1" aria-label={`Machine ${i + 1} number`} placeholder="Number" value={m.units} onChange={(e) => setMachine(i, { units: e.target.value })} />
            </div>
            <div className="field">
              <input type="number" inputMode="decimal" min="0" step="any" aria-label={`Machine ${i + 1} hours`} placeholder="Hours" value={m.hours} onChange={(e) => setMachine(i, { hours: e.target.value })} />
            </div>
            <button type="button" className="btn link dpr-delete" onClick={() => change({ machinery: form.machinery.filter((_, n) => n !== i) })}>
              Remove
            </button>
          </div>
        ))}
        <div>
          <Button type="button" variant="secondary" onClick={() => change({ machinery: [...form.machinery, { name: '', units: '1', hours: '' }] })}>
            Add machine
          </Button>
        </div>
      </section>

      <section className="hub-card dpr-stack">
        <h3 className="hub-h3">Site notes</h3>
        {text('hindrances', 'Hindrances')}
        <label className="dpr-check">
          <input type="checkbox" checked={form.toolbox_talk} onChange={(e) => change({ toolbox_talk: e.target.checked })} />
          Toolbox talk done
        </label>
        <label className="dpr-check">
          <input type="checkbox" checked={form.incident} onChange={(e) => change({ incident: e.target.checked })} />
          There was an incident
        </label>
        {form.incident && (
          <div className="field">
            <label htmlFor="dpr-incident">What happened</label>
            <textarea id="dpr-incident" rows={3} value={form.incident_note} onChange={(e) => change({ incident_note: e.target.value })} />
          </div>
        )}
        {text('plan_tomorrow', 'Plan for tomorrow')}
        {text('remarks', 'Remarks / client instructions')}
      </section>

      <PhotoPicker
        saved={savedPhotos}
        canRemove={(photo) => data.canManage || photo.created_by === profile?.id}
        onRemoveSaved={(photo) => void removePhoto(photo)}
        pending={pending}
        onPending={setPending}
      />

      {error && (
        <div className="dpr-notice dpr-error" role="alert">
          {error}
        </div>
      )}
      <div className="dpr-actions">
        <Button type="submit" disabled={busy !== '' || changedElsewhere}>
          {busy || (report ? 'Save changes' : 'Save report')}
        </Button>
        <Button type="button" variant="secondary" onClick={() => onClose()}>
          Close
        </Button>
      </div>
    </form>
  )
}
