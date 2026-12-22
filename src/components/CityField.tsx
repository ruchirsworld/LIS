import { useProjects } from '../lib/queries/masters'

/** A vendor's city. The project cities are suggested, so both are spelled the same and match. */
export function CityField({ id, value, onChange }: { id: string; value: string; onChange: (city: string) => void }) {
  const { data: projects } = useProjects()
  const cities = [...new Set((projects ?? []).map((p) => p.project_location?.trim()).filter(Boolean))].sort()
  return (
    <div className="field">
      <label htmlFor={id}>City</label>
      <input id={id} type="text" required list={`${id}-list`} value={value} onChange={(e) => onChange(e.target.value)} />
      <datalist id={`${id}-list`}>
        {cities.map((c) => (
          <option key={c} value={c as string} />
        ))}
      </datalist>
    </div>
  )
}
