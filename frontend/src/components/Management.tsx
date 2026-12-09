import { Archive, ArrowRight, BriefcaseBusiness, CheckCircle2, Cloud, FileUp, KeyRound, Plus, Users } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { api, getSession, message } from '../api'
import { dateKey, dueLabel } from '../dashboard'
import type { Account, Attachment, Client, DriveStatus, Role, Session, Task } from '../types'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { ProjectPersonFilters, type ProjectPersonFilterProps } from './ProjectPersonFilters'
import { Avatar } from './visuals'

export function Clients({ clients, tasks, onEdit, onViewTasks, onOpenTask, filters }: {
  filters: ProjectPersonFilterProps
  clients: Client[]; tasks: Task[]; onEdit: (client: Client) => void
  onViewTasks: (client: Client) => void; onOpenTask: (task: Task) => void
}) {
  const [selectedId, setSelected] = useState<number | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const selected = clients.find(client => client.id === selectedId)
  const [files, setFiles] = useState<(Attachment & { taskId: number })[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!selectedId) return
    let mounted = true
    api<(Attachment & { taskId: number })[]>(`/clients/${selectedId}/attachments`)
      .then(items => { if (mounted) setFiles(items) }).catch(error => { if (mounted) setError(message(error)) })
    return () => { mounted = false }
  }, [selectedId])
  if (selected) {
    const related = tasks.filter(task => task.clientId === selected.id)
    const done = related.filter(task => task.status === 'DONE').length
    const people = [...new Map(related.flatMap(task => task.assignees).map(person => [person.id, person])).values()]
    const today = dateKey(new Date())
    const upcoming = related.filter(task => task.deadline && task.deadline >= today && task.status !== 'DONE')
      .sort((a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? ''))
    return <section className="panel admin-panel">
      <div className="panel-heading"><div><Button variant="ghost" size="sm" onClick={() => { setSelected(null); setFiles(null); setError('') }}>← Clients</Button>
        <h2>{selected.name}</h2><p>{selected.archived ? 'Archived' : [selected.contact, selected.email].filter(Boolean).join(' · ') || 'No contact details'}</p></div>
        <Button variant="outline" onClick={() => onEdit(selected)}>Edit client</Button></div>
      <div className="detail-grid">
        <section><h3>Progress</h3><progress value={done} max={related.length || 1} /><p>{done} of {related.length} tasks completed</p>
          <Button variant="outline" size="sm" onClick={() => onViewTasks(selected)}>View client tasks <ArrowRight size={14} /></Button>
        </section>
        <section><h3>Assigned employees</h3><div className="avatar-stack">{people.map(person => <Avatar key={person.id} person={person} />)}</div>
          {!people.length && <p>No assigned employees</p>}</section>
        <section><h3>Upcoming deadlines</h3>{upcoming.map(task => <button className="detail-line" key={task.id} onClick={() => onOpenTask(task)}>
          {task.title}<small>{dueLabel(task.deadline)}</small></button>)}{!upcoming.length && <p>No upcoming deadlines</p>}</section>
        <section><h3>Associated files</h3>
          {files?.map(file => <a className="detail-line" key={file.id} href={`/api/tasks/${file.taskId}/attachments/${file.id}`}>{file.name}</a>)}
          {files?.length === 0 && <p>No files attached</p>}{files === null && !error && <p>Loading files…</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
        </section>
      </div>
      {selected.notes && <div className="client-notes"><h3>Notes</h3><p>{selected.notes}</p></div>}
    </section>
  }
  const group = clients.filter(client => client.archived === showArchived)
  const matchingTasks = tasks.filter(task => filters.assigneeId === null || task.assignees.some(person => person.id === filters.assigneeId))
  const visible = group.filter(client => (filters.client === null || client.id === filters.client)
    && (filters.assigneeId === null || matchingTasks.some(task => task.clientId === client.id)))
  return <section className="panel admin-panel">
    <div className="panel-heading"><div><h2>Client directory</h2><p>Review client accounts, files, and project progress.</p></div>
      <Button variant="outline" size="sm" onClick={() => { setShowArchived(!showArchived); filters.onClient(null) }}><Archive size={15} /> {showArchived ? 'Active clients' : 'Archived clients'}</Button></div>
    <div className="secondary-filters"><ProjectPersonFilters {...filters} clients={group} />
      {(filters.client !== null || filters.assigneeId !== null) && <Button size="sm" variant="ghost" onClick={() => {
        filters.onClient(null); filters.onPerson(null)
      }}>Clear filters</Button>}
    </div>
    <div className="directory">{visible.map(client => <button className="directory-row" key={client.id} onClick={() => setSelected(client.id)}>
      <span className={`directory-icon tone-${client.color}`}><BriefcaseBusiness size={20} /></span>
      <span><strong>{client.name}</strong><small>{client.contact || client.email || 'No contact added'}</small></span>
      <span className="directory-count">{matchingTasks.filter(task => task.clientId === client.id).length} tasks</span>
      <ArrowRight size={17} />
    </button>)}</div>
    {visible.length === 0 && <div className="empty"><BriefcaseBusiness size={23} /><h3>{group.length ? 'No matching projects' : showArchived ? 'No archived clients' : 'No active clients'}</h3></div>}
  </section>
}

export function ClientEditor({ client, onSaved, onClose, notify }: {
  client: Client | null; onSaved: (client: Client) => void; onClose: () => void; notify: (text: string) => void
}) {
  const [input, setInput] = useState(client ?? { name: '', contact: '', email: '', notes: '', color: 0 })
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  async function submit(event?: FormEvent) {
    event?.preventDefault()
    setBusy(true)
    setError('')
    try {
      const archive = !event && client
      const path = client ? `/clients/${client.id}${archive ? '/archive' : ''}` : '/clients'
      const { name, contact, email, notes, color } = input
      const saved = await api<Client>(path, { method: archive ? 'PATCH' : client ? 'PUT' : 'POST',
        body: JSON.stringify(archive ? { archived: !client.archived } : { name, contact, email, notes, color }) })
      onSaved(saved)
      onClose()
      notify(archive ? saved.archived ? 'Client archived.' : 'Client restored.' : 'Client saved.')
    } catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }
  return <Dialog title={client ? 'Edit client' : 'New client'} description="Keep client contact details and notes together." onClose={busy ? () => {} : onClose}>
    <form className="editor-form" onSubmit={submit}>
      <label>Client name<input required maxLength={120} value={input.name} onChange={e => setInput({ ...input, name: e.target.value })} /></label>
      <div className="form-grid">
        <label>Contact name<input maxLength={120} value={input.contact} onChange={e => setInput({ ...input, contact: e.target.value })} /></label>
        <label>Email<input type="email" maxLength={254} value={input.email} onChange={e => setInput({ ...input, email: e.target.value })} /></label>
      </div>
      <label>Notes<textarea maxLength={4000} rows={3} value={input.notes} onChange={e => setInput({ ...input, notes: e.target.value })} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="editor-actions">
        {client && <Button variant="ghost" onClick={() => setConfirm(true)} disabled={busy}><Archive size={16} /> {client.archived ? 'Restore client' : 'Archive client'}</Button>}
        <span className="grow" /><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button disabled={busy} type="submit">Save client</Button>
      </div>
    </form>
    {confirm && <div className="inline-confirm"><p>{client?.archived ? 'Restore this client?' : 'Archive this client and preserve its task history?'}</p>
      <Button variant="ghost" size="sm" onClick={() => setConfirm(false)}>Cancel</Button><Button size="sm" onClick={() => void submit()} disabled={busy}>Confirm</Button></div>}
  </Dialog>
}

export const roleLabels: Record<Role, string> = { ADMIN: 'Administrator', MANAGER: 'Manager', EMPLOYEE: 'Employee' }

export function Team({ team, tasks, admin, onEdit, onNew, onTasks }: {
  team: Account[]; tasks: Task[]; admin: boolean; onEdit: (member: Account) => void; onNew: () => void; onTasks: (person: Account) => void
}) {
  return <section className="panel admin-panel"><div className="panel-heading"><div><h2>Team directory</h2><p>Account access, assignments, and employee workloads.</p></div>
    {admin && <Button variant="outline" size="sm" onClick={onNew}><Plus size={15} /> Add account</Button>}</div>
    <div className="directory">{team.map(person => {
      const assigned = tasks.filter(task => task.assignees.some(member => member.id === person.id))
      return <div className="directory-row" key={person.id}>
        <Avatar person={person} /><span><strong>{person.name}</strong><small>{roleLabels[person.role]} · {person.active ? person.email : 'Deactivated'}</small></span>
        <Button size="sm" variant="ghost" onClick={() => onTasks(person)}>{assigned.filter(task => task.status !== 'DONE').length} open · {assigned.length} total</Button>
        {admin && <Button size="sm" variant="outline" onClick={() => onEdit(person)}>Edit <span className="sr-only">{person.name}</span></Button>}
      </div>
    })}</div>
    {team.length === 0 && <div className="empty"><Users size={24} /><h3>No team members</h3></div>}
  </section>
}

export function TeamEditor({ person, onSaved, onClose, notify }: {
  person: Account | null; onSaved: (account: Account) => void; onClose: () => void; notify: (text: string) => void
}) {
  const [name, setName] = useState(person?.name ?? '')
  const [email, setEmail] = useState(person?.email ?? '')
  const [role, setRole] = useState<Role>(person?.role ?? 'EMPLOYEE')
  const [active, setActive] = useState(person?.active ?? true)
  const [permissions, setPermissions] = useState({
    editDeadlines: person?.editDeadlines ?? false, editPriorities: person?.editPriorities ?? false, editNotes: person?.editNotes ?? false,
  })
  const [password, setPassword] = useState('')
  const [reset, setReset] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (reset && person) {
        await api(`/employees/${person.id}/reset-password`, { method: 'POST', body: JSON.stringify({ password }) })
        notify('Password reset. Existing sessions have been revoked.')
      } else {
        const value = await api<Account>(person ? `/employees/${person.id}` : '/employees', { method: person ? 'PUT' : 'POST',
          body: JSON.stringify(person ? { name, email, role, active, ...permissions } : { name, email, role, password, ...permissions }) })
        onSaved(value)
        notify('Account saved.')
      }
      onClose()
    } catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }
  return <Dialog title={reset ? 'Reset account password' : person ? 'Edit account' : 'Create account'}
    description={reset ? 'Set a temporary password and share it through your secure internal channel.' : 'Set the user’s profile and workspace role.'} onClose={busy ? () => {} : onClose}>
    <form className="editor-form" onSubmit={save}>
      {!reset && <>
        <label>Name<input required value={name} maxLength={100} onChange={e => setName(e.target.value)} /></label>
        <label>Email<input required type="email" value={email} maxLength={254} onChange={e => setEmail(e.target.value)} /></label>
        <label>Role<select value={role} onChange={e => setRole(e.target.value as Role)}>
          {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {role === 'EMPLOYEE' && <fieldset className="assignee-field"><legend>Permissions on assigned tasks</legend>
          {([['editDeadlines', 'Change deadlines'], ['editPriorities', 'Change priority'], ['editNotes', 'Edit notes']] as const).map(([key, label]) =>
            <label key={key} className="checkbox-field"><input type="checkbox" checked={permissions[key]}
              onChange={e => setPermissions({ ...permissions, [key]: e.target.checked })} />{label}</label>)}
        </fieldset>}
        {person && <label className="checkbox-field"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Account active</label>}
      </>}
      {(!person || reset) && <label>Temporary password<input type="password" autoComplete="new-password" required minLength={12} maxLength={72} value={password} onChange={e => setPassword(e.target.value)} /></label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="editor-actions">{person && !reset && <Button variant="ghost" onClick={() => setReset(true)}><KeyRound size={16} /> Reset password</Button>}
        <span className="grow" /><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={busy}>{reset ? 'Reset password' : 'Save account'}</Button></div>
    </form>
  </Dialog>
}

export function Profile({ user, onChange }: { user: Account; onChange: (session: Session) => void }) {
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function update(event: FormEvent) {
    event.preventDefault()
    if (password !== confirm) { setError('The new passwords must match.'); return }
    setBusy(true)
    setError('')
    try {
      await api('/profile/password', { method: 'POST', body: JSON.stringify({ currentPassword: current, password }) })
      onChange(await getSession())
    } catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }
  return <section className="panel settings-panel">
    <div className="panel-heading"><div className="profile-heading"><Avatar person={user} /><div><h2>{user.name}</h2><p>{user.email} · {roleLabels[user.role]}</p></div></div></div>
    <form className="editor-form settings-form" onSubmit={update}><h3>Change password</h3><p>Updating your password signs you out on all devices.</p>
      <label>Current password<input required type="password" autoComplete="current-password" value={current} maxLength={72} onChange={e => setCurrent(e.target.value)} /></label>
      <label>New password<input required type="password" autoComplete="new-password" value={password} minLength={12} maxLength={72} onChange={e => setPassword(e.target.value)} /></label>
      <label>Confirm password<input required type="password" autoComplete="new-password" value={confirm} minLength={12} maxLength={72} onChange={e => setConfirm(e.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <Button type="submit" disabled={busy}>Change password</Button>
    </form>
  </section>
}

export function DriveSettings() {
  const [status, setStatus] = useState<DriveStatus | null>(null)
  const [error, setError] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [parent, setParent] = useState('')
  const [sharedDrive, setSharedDrive] = useState('')
  useEffect(() => {
    let mounted = true
    api<DriveStatus>('/drive').then(value => { if (mounted) setStatus(value) })
      .catch(error => { if (mounted) setError(message(error)) })
    return () => { mounted = false }
  }, [])
  async function connect(event: FormEvent) {
    event.preventDefault()
    setError('')
    setConnecting(true)
    try {
      const { url } = await api<{ url: string }>('/drive/authorize', { method: 'POST', body: JSON.stringify({ parent, sharedDrive }) })
      window.location.assign(url)
    } catch (error) { setError(message(error)); setConnecting(false) }
  }
  return <section className="panel settings-panel"><div className="panel-heading"><div className="profile-heading"><span className="directory-icon tone-0"><Cloud size={22} /></span>
    <div><h2>Google Drive</h2><p>Manage the workspace’s private attachment storage.</p></div></div></div>
    <form className="editor-form settings-form" onSubmit={connect}>
      {!status && !error && <p>Checking integration…</p>}
      {status?.provider === 'mock' && <p>Development storage is active. Select the Drive storage provider in the server environment to connect Google Drive.</p>}
      {status?.provider === 'drive' && !status.configured && <p>Add the Google OAuth client credentials and encryption key to the server environment.</p>}
      {status?.connected && <p className="connection-status"><CheckCircle2 size={17} /> Google Drive is connected.</p>}
      {status?.provider === 'drive' && status.configured && <>
        {!status.connected && <><label>Parent folder ID (optional)<input maxLength={150} value={parent} onChange={e => setParent(e.target.value)} /></label>
          <label>Shared Drive ID (optional)<input maxLength={150} value={sharedDrive} onChange={e => setSharedDrive(e.target.value)} /></label></>}
        <Button type="submit" disabled={connecting}>{status.connected ? 'Reconnect Google Drive' : 'Connect Google Drive'}</Button>
      </>}
      {new URLSearchParams(window.location.search).has('driveError') && <p className="form-error" role="alert">Google Drive authorization could not be completed. Check the server configuration and try again.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  </section>
}

type ImportRow = { row: number; client: string; title: string; owners: string; deadline: string | null; problem: string | null }
type ImportReport = { rows: ImportRow[]; imported: number }

export function CsvImport({ onClose, onImported, notify }: { onClose: () => void; onImported: () => void; notify: (message: string) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [report, setReport] = useState<ImportReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(commit: boolean) {
    if (!file) return
    setBusy(true)
    setError('')
    const data = new FormData()
    data.append('file', file)
    try {
      const result = await api<ImportReport>(`/tasks/import?commit=${commit}`, { method: 'POST', body: data })
      setReport(result)
      if (commit) {
        onImported()
        notify(`${result.imported} ${result.imported === 1 ? 'task' : 'tasks'} imported.`)
      }
    } catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }
  const valid = report?.rows.some(row => !row.problem)
  const problems = report?.rows.filter(row => row.problem) ?? []
  const download = 'data:text/csv;charset=utf-8,' + encodeURIComponent(
    ['Row,Problem', ...problems.map(row => `${row.row},"${row.problem?.replaceAll('"', '""')}"`)].join('\n'),
  )
  return <Dialog title="Import tasks" description="Preview a CSV exported from Google Sheets. Valid rows can be imported after review." onClose={busy ? () => {} : onClose}>
    <div className="editor-form">
      <label>CSV file<input type="file" accept=".csv,text/csv" disabled={busy} onChange={e => { setFile(e.target.files?.[0] ?? null); setReport(null) }} /></label>
      {report && <div className="import-preview">
        {report.rows.map(row => <div className="import-row" key={row.row}><span>{row.row}</span><div><strong>{row.title || 'Untitled row'}</strong>
          <small>{[row.client, row.owners, row.deadline].filter(Boolean).join(' · ')}</small></div>
          <span className={row.problem ? 'overdue-text' : 'muted'}>{row.problem ?? 'Ready'}</span></div>)}
      </div>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="editor-actions">
        {problems.length > 0 && <Button asChild variant="outline" size="sm"><a href={download} download="partt-import-errors.csv">Download errors</a></Button>}
        <span className="grow" /><Button variant="outline" disabled={!file || busy} onClick={() => submit(false)}><FileUp size={16} /> Preview CSV</Button>
        <Button disabled={!valid || !!report?.imported || busy} onClick={() => submit(true)}>Import valid rows</Button>
      </div>
    </div>
  </Dialog>
}
