import { useEffect, useState, type FormEvent } from 'react'
import { RecordRow, useOpenRows } from '../../components/RecordRow'
import { Modal } from '../../components/Modal'
import { confirmAction } from '../../lib/feedback'
import { RecordDetails } from '../reports/RecordDetailModal'
import { Button } from '../../components/ui'
import { SortableTh } from '../../components/SortableTh'
import { Pagination } from '../../components/Pagination'
import { TableScroll } from '../../components/TableScroll'
import { useSort } from '../../lib/useSort'
import { usePagination } from '../../lib/usePagination'
import { TableSearch, matchesSearch } from '../../components/TableSearch'
import { ReportExportButtons } from '../reports/ReportExportButtons'
import type { ExportSection } from '../../lib/export/report'
import {
  useProfiles,
  useCreateUser,
  useUpdateProfile,
  useDeleteUser,
  useSupervisorProjects,
  useSetSupervisorProjects,
  type Profile,
} from '../../lib/queries/admin'
import { useProjects } from '../../lib/queries/masters'
import { getErrorMessage } from '../../lib/errors'
import { useAuth } from '../../lib/auth'

const ROLE_LABEL: Record<string, string> = { admin: 'Admin', cxo: 'CXO', supervisor: 'Supervisor' }

// Admin/CXO accounts shown here are locked down to exactly these two named
// people — anything else with an admin/cxo role (e.g. the original seed
// "Admin" test account) stays hidden from this list, though it isn't
// deleted. Supervisors are unaffected — every supervisor account still
// shows and is manageable as usual.
const VISIBLE_ADMIN_CXO_IDS = new Set([
  '38b45524-de46-4773-b642-caf9e6c2bd5b', // Ruchir Jain (Admin)
  '31064f0e-a14d-4c52-b931-c65089bfa76f', // Shashank Pathak (CXO)
])

export function UsersSection() {
  const { profile: myProfile } = useAuth()
  const { data: allProfiles, isLoading } = useProfiles()
  const profiles = allProfiles?.filter((p) => p.role === 'supervisor' || VISIBLE_ADMIN_CXO_IDS.has(p.id))
  const createUser = useCreateUser()
  const updateProfile = useUpdateProfile()
  const deleteUser = useDeleteUser()
  const openRows = useOpenRows()
  const { data: activeProjects } = useProjects()
  const setSupervisorProjects = useSetSupervisorProjects()

  const [search, setSearch] = useState('')
  const searched = search ? profiles?.filter((r) => matchesSearch(search, Object.values(r))) : profiles
  const { sorted: sortedProfiles, sortKey, direction, toggleSort } = useSort(searched, {
    name: (p) => p.name,
    phone: (p) => p.phone,
    role: (p) => p.role,
  })
  const { pageRows, page, setPage, totalPages, totalCount } = usePagination(sortedProfiles, search)

  const exportSections: ExportSection[] = [
    {
      title: 'Users',
      columns: ['Name', 'Phone', 'Role'],
      rows: (sortedProfiles ?? []).map((p) => [p.name, p.phone ?? '', ROLE_LABEL[p.role] ?? p.role]),
    },
  ]

  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [pin, setPin] = useState('')
  const [role, setRole] = useState<'cxo' | 'admin' | 'supervisor'>('cxo')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [assignedProjectIds, setAssignedProjectIds] = useState<string[]>([])

  const { data: currentAssignments } = useSupervisorProjects(editingId)
  useEffect(() => {
    setAssignedProjectIds((currentAssignments ?? []).map((a) => a.project_id))
  }, [currentAssignments])

  const projectOptions = (activeProjects ?? []).filter((p) => p.status === 'active')

  function toggleAssignedProject(projectId: string) {
    setAssignedProjectIds((ids) => (ids.includes(projectId) ? ids.filter((id) => id !== projectId) : [...ids, projectId]))
  }

  function resetForm() {
    setEditingId(null)
    setName('')
    setPhone('')
    setPin('')
    setRole('cxo')
    setAssignedProjectIds([])
  }

  function startEdit(p: Profile) {
    setEditingId(p.id)
    setName(p.name)
    setRole(p.role)
    setFormError(null)
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)

    if (editingId) {
      if (!name.trim()) {
        setFormError('Name is required.')
        return
      }
      setSubmitting(true)
      try {
        await updateProfile.mutateAsync({ id: editingId, name: name.trim(), role })
        await setSupervisorProjects.mutateAsync({
          profileId: editingId,
          projectIds: role === 'supervisor' ? assignedProjectIds : [],
        })
        resetForm()
      } catch (err) {
        setFormError(getErrorMessage(err, 'Could not save user.'))
      } finally {
        setSubmitting(false)
      }
      return
    }

    if (!name.trim() || !phone.trim() || !pin) {
      setFormError('Name, phone, and PIN are required.')
      return
    }
    if (!/^\d{6}$/.test(pin)) {
      setFormError('PIN must be exactly 6 digits.')
      return
    }
    setSubmitting(true)
    try {
      await createUser.mutateAsync({
        name: name.trim(),
        phone: phone.trim(),
        pin,
        role,
      })
      resetForm()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not add user.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRemove(p: Profile) {
    const ok = await confirmAction({
      title: 'Delete user',
      message: `Delete ${p.name}? They will no longer be able to sign in. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (ok) deleteUser.mutate(p.id)
  }

  const formBody = (
    <>
      <form className="form-grid" onSubmit={handleSubmit} style={{ marginTop: 16 }}>
        <div className="field">
          <label>Name</label>
          <input type="text" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {!editingId && (
          <>
            <div className="field">
              <label>Phone no. (used to log in)</label>
              <input
                type="tel"
                required
                placeholder="10-digit mobile number"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <div className="field">
              <label>PIN</label>
              <input
                type="password"
                required
                inputMode="numeric"
                placeholder="6 digits"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            </div>
          </>
        )}
        <div className="field">
          <label>Role</label>
          <select value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
            <option value="cxo">CXO</option>
            <option value="admin">Admin</option>
            <option value="supervisor">Supervisor</option>
          </select>
        </div>

        {editingId && role === 'supervisor' && (
          <div className="field full">
            <label>Assigned projects</label>
            <div
              className="note"
              style={{ margin: '0 0 8px' }}
            >
              Which project(s) this supervisor is responsible for — can be more than one.
            </div>
            {projectOptions.length === 0 && <div className="empty-state">No active projects yet.</div>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {projectOptions.map((p) => (
                <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 400 }}>
                  <input
                    type="checkbox"
                    checked={assignedProjectIds.includes(p.id)}
                    onChange={() => toggleAssignedProject(p.id)}
                  />
                  {p.name}
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="field full" style={{ display: 'flex', gap: 8 }}>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Saving…' : editingId ? 'Save changes' : 'Add user'}
          </Button>
          {editingId && (
            <Button type="button" variant="secondary" onClick={resetForm}>
              Cancel
            </Button>
          )}
        </div>
      </form>

      {formError && (
        <div className="note" style={{ color: 'var(--red)', marginTop: -10 }}>
          {formError}
        </div>
      )}
    </>
  )

  return (
    <details className="toggle-section">
      <summary>Users</summary>

      {!editingId && formBody}
      {editingId && (
        <Modal title="Edit user" onClose={resetForm}>
          {formBody}
        </Modal>
      )}

      <div className="toolbar">
        <div className="toolbar-group toolbar-fill">
          <TableSearch value={search} onChange={setSearch} inline />
        </div>
        <ReportExportButtons title="Users" sections={exportSections} range={null} iconOnly style={{ marginTop: 0 }} />
      </div>
      <TableScroll>
        <table className="data compact-list">
          <thead>
            <tr>
              <th></th>
              <SortableTh label="Name" sortKey="name" activeKey={sortKey} direction={direction} onSort={toggleSort} />
              <SortableTh label="Phone" sortKey="phone" activeKey={sortKey} direction={direction} onSort={toggleSort} />
              <SortableTh label="Role" sortKey="role" activeKey={sortKey} direction={direction} onSort={toggleSort} />
              <th></th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={5} className="empty-row">
                  Loading…
                </td>
              </tr>
            )}
            {!isLoading && (!sortedProfiles || sortedProfiles.length === 0) && (
              <tr>
                <td colSpan={4} className="empty-row">
                  No users yet
                </td>
              </tr>
            )}
            {pageRows?.map((p) => (
              <RecordRow
                key={p.id}
                expanded={openRows.isOpen(p.id)}
                onToggle={() => openRows.toggle(p.id)}
                colSpan={5}
                details={<RecordDetails sourceTable="profiles" sourceId={p.id} />}
                onEdit={() => startEdit(p)}
                onDelete={p.id !== myProfile?.id ? () => void handleRemove(p) : undefined}
              >
                <td>{p.name}</td>
                <td>{p.phone ?? '—'}</td>
                <td>{ROLE_LABEL[p.role] ?? p.role}</td>
              </RecordRow>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <Pagination page={page} totalPages={totalPages} totalCount={totalCount} onChange={setPage} />
    </details>
  )
}
