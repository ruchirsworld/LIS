import { useState, type ReactNode } from 'react'
import { Button, KpiCard, StatusTag } from '../../components/ui'
import { fmtDate } from '../../lib/calc/format'
import { addDays, cumulativeByItem, indiaToday, itemProgress, manDays, manpowerByReport, manpowerTrend, overallPct } from '../../lib/calc/dpr'
import { projectSections } from '../../lib/calc/dprReport'
import { useMediaQuery } from '../../lib/useMediaQuery'
import { ReportExportButtons } from '../reports/ReportExportButtons'
import { WorkItemsModal } from './WorkItemsModal'
import type { DprData, DprProject } from './useDprData'

const qty = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 })

// How many reports a phone lists before "Show all", so the page stays short as they pile up.
const SHORT_LIST = 5

/** A card that folds: shut to begin with on a phone, open on a wider screen. */
function Fold({ title, shut, children }: { title: string; shut: boolean; children: ReactNode }) {
  return (
    <details className="hub-card dpr-fold" open={!shut}>
      <summary>{title}</summary>
      {children}
    </details>
  )
}

/** One project's progress: overall, item by item, manpower over the last reports, and the reports themselves. No money is shown. */
export function DprProjectView({ project, data, onFill, onOpen }: { project: DprProject; data: DprData; onFill: (date: string) => void; onOpen: (date: string) => void }) {
  const today = indiaToday()
  const [managing, setManaging] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const phone = useMediaQuery('(max-width: 640px)')
  const items = data.items.filter((i) => i.project_id === project.id)
  const reports = data.reports.filter((r) => r.project_id === project.id)
  const reportIds = new Set(reports.map((r) => r.id))
  const manpower = data.manpower.filter((m) => reportIds.has(m.report_id))
  const entries = data.entries.filter((e) => reportIds.has(e.report_id))

  const done = cumulativeByItem(reports, entries)
  const overall = overallPct(items, done)
  const heads = manpowerByReport(manpower)
  const trend = manpowerTrend(reports, manpower, 14)
  const most = Math.max(1, ...trend.map((t) => t.total))
  const active = items.filter((i) => !i.archived_at)
  const archived = items.filter((i) => i.archived_at)
  const usedIds = new Set(data.entries.map((e) => e.work_item_id))

  const row = (item: (typeof items)[number]) => {
    const p = itemProgress(item.total_scope, done.get(item.id) ?? 0)
    return (
      <li key={item.id} className="dpr-progress-row">
        <div className="dpr-progress-head">
          <strong>{item.name}</strong>
          <span>{p.pct !== null ? `${Math.round(p.pct)}%` : 'No total set'}</span>
        </div>
        <div className="hub-bar" role="img" aria-label={p.pct !== null ? `${Math.round(p.pct)}% done` : 'No total set'}>
          <div className={p.over ? 'hub-bar-fill warn' : 'hub-bar-fill'} style={{ width: `${Math.min(100, p.pct ?? 0)}%` }} />
        </div>
        <div className="note" style={{ marginTop: 4 }}>
          {qty(p.done)} {item.unit} done
          {p.scope !== null ? ` of ${qty(p.scope)} · ${p.over ? `${qty(-(p.balance as number))} over` : `${qty(p.balance as number)} to go`}` : ''}
        </div>
      </li>
    )
  }

  return (
    <div className="dpr">
      <div className="dpr-card-head">
        <div className="dpr-item-actions dpr-wrap">
          <Button type="button" onClick={() => onFill(today)}>
            {reports.some((r) => r.report_date === today) ? "Edit today's report" : "Fill today's report"}
          </Button>
          {/* Opens on yesterday; the date at the top of the form picks any other day, and loads its report if there is one. */}
          <Button type="button" variant="secondary" onClick={() => onFill(addDays(today, -1))}>
            Earlier day
          </Button>
        </div>
        {reports.length > 0 && <ReportExportButtons title={`Daily reports: ${project.name}`} sections={projectSections(items, reports, entries, manpower)} range={null} iconOnly />}
      </div>

      <div className="dpr-kpis dpr-kpis-three">
        <KpiCard label="Overall progress" value={overall !== null ? `${Math.round(overall)}%` : '—'} hint="Simple average of the items that have a total, each counted up to 100%" />
        <KpiCard label="Man-days" value={qty(manDays(reports, manpower))} />
        <KpiCard label="Reports" value={String(reports.length)} />
      </div>

      <Fold title={`Work items (${active.length})`} shut={phone}>
        {data.canManage && (
          <div className="dpr-fold-action">
            <Button type="button" variant="secondary" onClick={() => setManaging(true)}>
              Manage items
            </Button>
          </div>
        )}
        {active.length === 0 ? (
          <div className="note">{data.canManage ? 'Add the items from the BOQ to track progress.' : 'No work items have been added for this project yet.'}</div>
        ) : (
          <ul className="dpr-list">{active.map(row)}</ul>
        )}
        {archived.length > 0 && (
          <details className="dpr-archived">
            <summary>Archived items ({archived.length})</summary>
            <ul className="dpr-list">{archived.map(row)}</ul>
          </details>
        )}
      </Fold>

      <Fold title="Manpower, last 14 reports" shut={phone}>
        {trend.length === 0 ? (
          <div className="note">No reports yet.</div>
        ) : (
          <ol className="dpr-trend">
            {trend.map((t) => (
              <li key={t.date} title={`${fmtDate(t.date)}: ${t.total}`}>
                <span className="dpr-trend-value">{t.total}</span>
                <span className="dpr-trend-bar" style={{ height: `${(t.total / most) * 72}px` }} />
                <span className="dpr-trend-day">{Number(t.date.slice(8, 10))}</span>
              </li>
            ))}
          </ol>
        )}
      </Fold>

      <section className="hub-card">
        <h3 className="hub-h3">Reports</h3>
        {reports.length === 0 ? (
          <div className="note">No reports have been filed for this project.</div>
        ) : (
          <ul className="dpr-list">
            {(phone && !showAll ? reports.slice(0, SHORT_LIST) : reports).map((r) => (
              <li key={r.id}>
                <button type="button" className="dpr-item-row dpr-open" onClick={() => onOpen(r.report_date)}>
                  <span className="dpr-item-main">
                    <strong>{fmtDate(r.report_date)}</strong>
                    <span className="note">By {r.prepared_by}</span>
                  </span>
                  <span className="dpr-item-actions">
                    {r.incident && <StatusTag kind="error">Incident</StatusTag>}
                    <span>{heads.get(r.id) ?? 0} people</span>
                    <span aria-hidden="true">›</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {phone && !showAll && reports.length > SHORT_LIST && (
          <Button type="button" variant="link" onClick={() => setShowAll(true)}>
            Show all {reports.length} reports
          </Button>
        )}
      </section>

      {managing && <WorkItemsModal projectId={project.id} projectName={project.name} items={items} usedIds={usedIds} onClose={() => setManaging(false)} />}
    </div>
  )
}
