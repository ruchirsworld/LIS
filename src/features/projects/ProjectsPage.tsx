import { useEffect, useState } from 'react'
import { ModuleHeader } from '../../components/ui'
import { SearchableSelect } from '../../components/SearchableSelect'
import { useProjects, useClients } from '../../lib/queries/masters'
import { useNavFilter } from '../../lib/navContext'
import { clientLabel } from '../../lib/labels'
import { ProjectHub } from './ProjectHub'

/** Pick a project and see everything linked to it in one place: billing, budget, expenses, purchases, invoices and receipts, crew and wages, trips. */
export function ProjectsPage() {
  const { data: projects } = useProjects()
  const { data: clients } = useClients()
  const [clientFilter, setClientFilter] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const selected = projects?.find((p) => p.id === selectedId)
  const visibleProjects = clientFilter ? projects?.filter((p) => p.client_id === clientFilter) : projects

  // Arriving from a project name elsewhere in the app (a drill-through) opens that project.
  const nav = useNavFilter('projects')
  useEffect(() => {
    const pid = nav?.filter.projectId
    const proj = pid ? projects?.find((p) => p.id === pid) : undefined
    if (proj) {
      setSelectedId(proj.id)
      setClientFilter(proj.client_id)
    }
  }, [nav, projects])

  function handleClientChange(id: string) {
    setClientFilter(id)
    const proj = projects?.find((p) => p.id === selectedId)
    if (id && proj?.client_id !== id) setSelectedId('')
  }

  function handleProjectChange(id: string) {
    setSelectedId(id)
    const proj = projects?.find((p) => p.id === id)
    if (proj) setClientFilter(proj.client_id)
  }

  return (
    <div>
      <ModuleHeader>Projects</ModuleHeader>

      {!projects || projects.length === 0 ? (
        <div className="empty-state">No projects yet — add one under Admin → Projects.</div>
      ) : (
        <>
          <div className="form-row">
            <div className="field">
              <label>Client</label>
              <SearchableSelect
                items={clients}
                value={clientFilter}
                onChange={handleClientChange}
                getId={(c) => c.id}
                getLabel={(c) => clientLabel(c)}
                placeholder="— All clients —"
              />
            </div>
            <div className="field">
              <label>Project</label>
              <SearchableSelect
                items={visibleProjects}
                value={selected?.id ?? ''}
                onChange={handleProjectChange}
                getId={(p) => p.id}
                getLabel={(p) => p.name}
                placeholder="— Select project —"
              />
            </div>
          </div>

          {selected ? <ProjectHub key={selected.id} project={selected} /> : <div className="empty-state">Choose a project to see its billing, budget, expenses, purchases, invoices, crew and trips in one place.</div>}
        </>
      )}
    </div>
  )
}
