import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { Button, KpiCard, ModuleHeader, StatusTag } from '../../components/ui'
import { getErrorMessage } from '../../lib/errors'
import { fmtDate } from '../../lib/calc/format'
import { cumulativeByItem, groupByStatus, indiaToday, manpowerByReport, overallPct } from '../../lib/calc/dpr'
import { DprProjectView } from './DprProjectView'
import { DprReportForm } from './DprReportForm'
import { DprReportView } from './DprReportView'
import { useDprData, type DprProject } from './useDprData'
import './dpr.css'

/** Daily progress reports: what was filed today, and each project's progress. */
export function DprPage() {
  const data = useDprData()
  const [selectedId, setSelectedId] = useState('')
  // One day's report, being read or filled in; null while looking at the project.
  const [open, setOpen] = useState<{ date: string; mode: 'view' | 'fill' } | null>(null)
  const today = indiaToday()

  if (data.notSetUp) return <div className="empty-state">Daily reports are not set up in the database yet.</div>
  if (data.error) return <div className="empty-state">{getErrorMessage(data.error, 'Could not load the daily reports.')}</div>
  if (data.loading) return <div className="empty-state">Loading…</div>

  const selected = data.projects.find((p) => p.id === selectedId)
  if (selected) {
    return (
      <div>
        <ModuleHeader>Daily reports</ModuleHeader>
        <div className="dpr-title">
          <Button type="button" variant="link" onClick={() => (open?.mode === 'view' ? setOpen(null) : setSelectedId(''))}>
            {open?.mode === 'view' ? '← Back to the project' : '← All projects'}
          </Button>
          <h2>{selected.name}</h2>
        </div>
        {open?.mode === 'view' ? (
          <DprReportView project={selected} data={data} date={open.date} onEdit={() => setOpen({ date: open.date, mode: 'fill' })} onDeleted={() => setOpen(null)} />
        ) : (
          <DprProjectView
            key={selected.id}
            project={selected}
            data={data}
            onFill={(date) => setOpen({ date, mode: 'fill' })}
            onOpen={(date) => setOpen({ date, mode: 'view' })}
          />
        )}
        {open?.mode === 'fill' && (
          <Modal title={`Daily report: ${selected.name}`} onClose={() => setOpen(null)} wide>
            <DprReportForm
              project={selected}
              data={data}
              date={open.date}
              onDate={(date) => setOpen({ date, mode: 'fill' })}
              onClose={(saved) => setOpen(saved ? { date: open.date, mode: 'view' } : null)}
            />
          </Modal>
        )}
      </div>
    )
  }

  const heads = manpowerByReport(data.manpower)
  const todays = new Map(data.reports.filter((r) => r.report_date === today).map((r) => [r.project_id, r]))
  const groups = groupByStatus(data.projects)
  // Only Active projects are expected to file a report.
  const active = groups.find((g) => g.status === 'active')?.projects ?? []
  const filed = active.filter((p) => todays.has(p.id)).length
  const headsToday = active.reduce((s, p) => s + (heads.get(todays.get(p.id)?.id ?? '') ?? 0), 0)

  const card = (p: DprProject, statusLabel: string) => {
    const reports = data.reports.filter((r) => r.project_id === p.id)
    const ids = new Set(reports.map((r) => r.id))
    const overall = overallPct(
      data.items.filter((i) => i.project_id === p.id),
      cumulativeByItem(reports, data.entries.filter((e) => ids.has(e.report_id)))
    )
    const report = todays.get(p.id)
    return (
      <li key={p.id}>
        <button type="button" className="dpr-project" onClick={() => setSelectedId(p.id)}>
          <span className="dpr-progress-head">
            <strong>{p.name}</strong>
            {p.status !== 'active' ? (
              <StatusTag kind="info">{statusLabel}</StatusTag>
            ) : report ? (
              <StatusTag kind="success">Filed · {heads.get(report.id) ?? 0} people</StatusTag>
            ) : (
              <StatusTag kind="pending">Pending</StatusTag>
            )}
          </span>
          {/* Progress shows only where there are totals to measure against. */}
          {overall !== null && (
            <span className="hub-bar" role="img" aria-label={`${Math.round(overall)}% done`}>
              <span className="hub-bar-fill" style={{ width: `${overall}%`, display: 'block' }} />
            </span>
          )}
          <span className="note">
            {overall !== null ? `${Math.round(overall)}% done · ` : ''}
            {reports.length > 0 ? `Last ${fmtDate(reports[0].report_date)}` : 'No reports yet'}
          </span>
        </button>
      </li>
    )
  }

  return (
    <div>
      <ModuleHeader>Daily reports</ModuleHeader>
      {data.projects.length === 0 ? (
        <div className="empty-state">{data.canManage ? 'No projects yet. Add one under Settings → Projects.' : 'No project is linked to you yet. Ask the office to link your site.'}</div>
      ) : (
        <div className="dpr">
          <div className="dpr-kpis">
            <KpiCard label="Filed today" value={`${filed} of ${active.length}`} tone={filed < active.length ? 'warn' : 'good'} sub={fmtDate(today)} />
            <KpiCard label="Manpower today" value={String(headsToday)} />
          </div>
          {groups.map((g) => (
            <section key={g.status}>
              <h3 className="hub-h3">
                {g.label} projects ({g.projects.length})
              </h3>
              <ul className="dpr-projects">{g.projects.map((p) => card(p, g.label))}</ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
