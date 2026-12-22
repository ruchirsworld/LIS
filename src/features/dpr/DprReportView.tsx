import { useState } from 'react'
import { Button, StatusTag } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { confirmAction, toast } from '../../lib/feedback'
import { getErrorMessage } from '../../lib/errors'
import { compressImage } from '../../lib/compressImage'
import { copyText } from '../../lib/copyText'
import { exportReportPdf, type ExportPhoto } from '../../lib/export/report'
import { downloadDprPhoto, useDeleteDprReport, useDprPhotoUrls, useDprReportForDate } from '../../lib/queries/dpr'
import { canEditDate, indiaToday } from '../../lib/calc/dpr'
import { fmtDate } from '../../lib/calc/format'
import { qtyText, reportSections, summariseReport, whatsappText } from '../../lib/calc/dprReport'
import { draftKey, removeDraft } from '../../lib/dprDraft'
import { writePhotos } from '../../lib/dprPhotoDraft'
import { PhotoGrid } from './DprPhotos'
import type { DprReportFull } from '../../types/dpr'
import type { DprData, DprProject } from './useDprData'

/** A saved photo, scaled down for the PDF. */
async function photoForPdf(path: string): Promise<ExportPhoto> {
  const small = await compressImage(await downloadDprPhoto(path), 1000, 0.7, true)
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(small)
  })
  const image = new Image()
  image.src = dataUrl
  await image.decode()
  return { dataUrl, width: image.width, height: image.height }
}

export function DprReportView({ project, data, date, onEdit, onDeleted }: { project: DprProject; data: DprData; date: string; onEdit: () => void; onDeleted: () => void }) {
  const report = useDprReportForDate(project.id, date)
  if (report.data === undefined) return <div className="empty-state">{report.error ? getErrorMessage(report.error, 'Could not open this report.') : 'Loading…'}</div>
  if (report.data === null) return <div className="empty-state">There is no report for {fmtDate(date)}.</div>
  return <Report project={project} data={data} report={report.data} onEdit={onEdit} onDeleted={onDeleted} />
}

function Report({ project, data, report, onEdit, onDeleted }: { project: DprProject; data: DprData; report: DprReportFull; onEdit: () => void; onDeleted: () => void }) {
  const { profile, isAdmin } = useAuth()
  const remove = useDeleteDprReport()
  const [preparing, setPreparing] = useState(false)
  const reports = data.reports.filter((r) => r.project_id === project.id)
  const ids = new Set(reports.map((r) => r.id))
  const s = summariseReport(
    report,
    data.items.filter((i) => i.project_id === project.id),
    reports,
    data.entries.filter((e) => ids.has(e.report_id)),
    data.manpower.filter((m) => ids.has(m.report_id))
  )
  const photos = [...report.dpr_photos].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const urls = useDprPhotoUrls(photos.map((p) => p.path))

  async function copy() {
    if (await copyText(whatsappText(project.name, report, s, photos.length))) toast('success', 'Copied. Paste it into WhatsApp.')
    else toast('error', 'Could not copy on this device.')
  }

  async function pdf() {
    setPreparing(true)
    try {
      const images: ExportPhoto[] = []
      for (const p of photos) images.push(await photoForPdf(p.path))
      await exportReportPdf(
        `Daily Progress Report: ${project.name}`,
        reportSections(report, s),
        `Report of ${fmtDate(report.report_date)}`,
        undefined,
        `DPR_${project.name}_${report.report_date}`,
        images
      )
    } catch (err) {
      toast('error', getErrorMessage(err, 'Could not make the PDF.'))
    } finally {
      setPreparing(false)
    }
  }

  async function del() {
    const ok = await confirmAction({
      title: 'Delete report',
      message: `Delete the report of ${fmtDate(report.report_date)} for ${project.name}, with its ${photos.length} photo${photos.length === 1 ? '' : 's'}? This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    try {
      await remove.mutateAsync({ id: report.id, paths: photos.map((p) => p.path) })
      const key = draftKey(profile?.id ?? '', project.id, report.report_date)
      removeDraft(key)
      void writePhotos(key, [])
      toast('success', 'Report deleted')
      onDeleted()
    } catch (err) {
      toast('error', getErrorMessage(err, 'Could not delete the report.'))
    }
  }

  const notes: [string, string | null][] = [
    ['Other work', report.other_work],
    ['Hindrances', report.hindrances],
    ['Toolbox talk', report.toolbox_talk ? 'Done' : 'Not done'],
    ['Incident', report.incident ? report.incident_note : null],
    ['Plan for tomorrow', report.plan_tomorrow],
    ['Remarks / client instructions', report.remarks],
  ]

  return (
    <div className="dpr dpr-form">
      <section className="hub-card dpr-stack">
        <div className="dpr-card-head">
          <h3 className="hub-h3">{fmtDate(report.report_date)}</h3>
          {report.incident && <StatusTag kind="error">Incident</StatusTag>}
        </div>
        <div className="note">
          By {report.prepared_by}
          {report.weather ? ` · ${report.weather}` : ''}
          {report.start_time || report.end_time ? ` · ${report.start_time?.slice(0, 5) ?? '?'} to ${report.end_time?.slice(0, 5) ?? '?'}` : ''}
        </div>
        <div className="note">
          Up to this date: {s.overall !== null ? `${Math.round(s.overall)}% overall, ` : ''}
          {qtyText(s.manDays)} man-days
        </div>
        <div className="dpr-actions dpr-wrap">
          {canEditDate(profile?.role, report.report_date, indiaToday()) && (
            <Button type="button" onClick={onEdit}>
              Edit
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={() => void copy()}>
            Copy for WhatsApp
          </Button>
          <Button type="button" variant="secondary" onClick={() => void pdf()} disabled={preparing}>
            {preparing ? 'Preparing…' : 'PDF'}
          </Button>
          {isAdmin && (
            <Button type="button" variant="danger" onClick={() => void del()} disabled={remove.isPending}>
              Delete
            </Button>
          )}
        </div>
      </section>

      <section className="hub-card dpr-stack">
        <h3 className="hub-h3">Manpower: {s.total}</h3>
        {s.trades.length === 0 ? (
          <div className="note">None recorded.</div>
        ) : (
          <table className="dpr-table">
            <thead>
              <tr>
                <th scope="col">Trade</th>
                <th scope="col">Own</th>
                <th scope="col">Agency</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              {s.trades.map((t) => (
                <tr key={t.trade}>
                  <th scope="row">{t.trade}</th>
                  <td>{t.own}</td>
                  <td>{t.agency}</td>
                  <td>{t.total}</td>
                </tr>
              ))}
              <tr className="dpr-total">
                <th scope="row">Total</th>
                <td>{s.own}</td>
                <td>{s.agency}</td>
                <td>{s.total}</td>
              </tr>
            </tbody>
          </table>
        )}
      </section>

      <section className="hub-card">
        <h3 className="hub-h3">Work done</h3>
        {s.work.length === 0 && <div className="note">No measured work recorded.</div>}
        <ul className="dpr-list">
          {s.work.map((w) => (
            <li key={w.id} className="dpr-progress-row">
              <div className="dpr-progress-head">
                <strong>{w.name}</strong>
                <span>
                  {w.today > 0 ? `${qtyText(w.today)} ${w.unit} today` : 'None today'}
                </span>
              </div>
              <div className="note" style={{ margin: 0 }}>
                {qtyText(w.toDate)} {w.unit} to date
                {w.scope !== null ? ` of ${qtyText(w.scope)} (${Math.round(w.pct as number)}%) · ${w.over ? `${qtyText(-(w.balance as number))} over` : `${qtyText(w.balance as number)} to go`}` : ''}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {(s.materials.length > 0 || s.machinery.length > 0) && (
        <section className="hub-card dpr-stack">
          {s.materials.length > 0 && (
            <div>
              <h3 className="hub-h3">Materials</h3>
              {s.materials.map((m) => (
                <div key={m.id}>
                  {m.name}: {qtyText(Number(m.quantity))} {m.unit}
                </div>
              ))}
            </div>
          )}
          {s.machinery.length > 0 && (
            <div>
              <h3 className="hub-h3">Machinery</h3>
              {s.machinery.map((m) => (
                <div key={m.id}>
                  {m.name}: {m.units}
                  {Number(m.hours) ? `, ${qtyText(Number(m.hours))} hours` : ''}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="hub-card">
        <h3 className="hub-h3">Site notes</h3>
        <dl className="dpr-notes">
          {notes
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
      </section>

      {photos.length > 0 && (
        <section className="hub-card">
          <h3 className="hub-h3">Photos ({photos.length})</h3>
          <PhotoGrid photos={photos.map((p, i) => ({ id: p.id, url: urls.data?.get(p.path), label: `photo ${i + 1}` }))} />
        </section>
      )}
    </div>
  )
}
