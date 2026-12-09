import { Download, ExternalLink, FileText, Paperclip, Trash2, UploadCloud } from 'lucide-react'
import { useEffect, useId, useState, type FormEvent } from 'react'
import { api, ApiError, message } from '../api'
import { dateKey, dueLabel, priorityLabels, statusLabels } from '../dashboard'
import type { Account, Activity, Attachment, Client, Status, Task, TaskInput } from '../types'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { Avatar } from './visuals'

type Upload = { id: string; received: number; attachment: Attachment | null }
type UploadProgress = { name: string; received: number; total: number }
const chunkSize = 4 * 1024 * 1024

async function uploadFile(taskId: number, file: File, onProgress: (received: number) => void) {
  const endpoint = `/tasks/${taskId}/uploads`
  const key = `partt-upload:${taskId}:${file.name}:${file.size}:${file.lastModified}`
  let upload: Upload | undefined
  const saved = localStorage.getItem(key)
  if (saved) {
    try {
      upload = await api<Upload>(`${endpoint}/${saved}/resume`, { method: 'POST' })
    } catch (error) {
      if (!(error instanceof ApiError) || ![404, 410].includes(error.status)) throw error
      localStorage.removeItem(key)
    }
  }
  if (!upload) {
    upload = await api<Upload>(endpoint, {
      method: 'POST', body: JSON.stringify({ name: file.name, mimeType: file.type, sizeBytes: file.size }),
    })
    localStorage.setItem(key, upload.id)
  }
  while (!upload.attachment) {
    onProgress(upload.received)
    const end = Math.min(upload.received + chunkSize, file.size)
    const next: Upload = await api<Upload>(`${endpoint}/${upload.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Range': `bytes ${upload.received}-${end - 1}/${file.size}` },
      body: file.slice(upload.received, end),
    })
    if (next.received <= upload.received && !next.attachment) throw new Error('Upload paused. Select the same file to resume.')
    upload = next
  }
  onProgress(file.size)
  localStorage.removeItem(key)
  return upload.attachment
}

function Files({ task, manage, notify, onActivity }: { task: Task; manage: boolean; notify: (text: string) => void; onActivity: () => void }) {
  const id = useId()
  const [files, setFiles] = useState<Attachment[] | null>(null)
  const [progress, setProgress] = useState<UploadProgress | null>(null)
  const [error, setError] = useState('')
  const [remove, setRemove] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const endpoint = `/tasks/${task.id}/attachments`

  useEffect(() => {
    let mounted = true
    api<Attachment[]>(endpoint).then(value => { if (mounted) setFiles(value) })
      .catch(error => { if (mounted) setError(message(error)) })
    return () => { mounted = false }
  }, [endpoint])

  async function add(selected: File[]) {
    if (!selected.length || busy || progress) return
    setBusy(true)
    setError('')
    try {
      for (const file of selected) {
        setProgress({ name: file.name, received: 0, total: file.size })
        const attachment = await uploadFile(task.id, file, received => setProgress({ name: file.name, received, total: file.size }))
        setFiles(previous => [...(previous ?? []).filter(item => item.id !== attachment.id), attachment])
        onActivity()
      }
      notify(selected.length === 1 ? 'Attachment uploaded.' : 'Attachments uploaded.')
    } catch (error) {
      setError(message(error))
    } finally {
      setProgress(null)
      setBusy(false)
    }
  }

  async function deleteFile() {
    if (remove === null) return
    setBusy(true)
    setError('')
    try {
      await api(`${endpoint}/${remove}`, { method: 'DELETE' })
      setFiles(previous => previous?.filter(file => file.id !== remove) ?? [])
      setRemove(null)
      onActivity()
      notify('Attachment deleted.')
    } catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }

  return <section className="editor-section">
    <h3><Paperclip size={17} /> Attachments</h3>
    {files === null && !error && <p>Loading attachments…</p>}
    {files?.map(file => <div className="file-row" key={file.id}>
      <span className="task-icon"><FileText size={16} /></span>
      <div className="file-name"><strong>{file.name}</strong><small>{file.sizeBytes >= 1024 * 1024 ? (file.sizeBytes / (1024 * 1024)).toFixed(1) + ' MB' : Math.ceil(file.sizeBytes / 1024) + ' KB'}</small></div>
      {/^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm)|application\/pdf)$/.test(file.mimeType) &&
        <Button asChild size="icon" variant="ghost"><a href={`/api${endpoint}/${file.id}?preview=true`} target="_blank" rel="noreferrer" aria-label={`Preview ${file.name}`}><ExternalLink size={16} /></a></Button>}
      <Button asChild size="icon" variant="ghost"><a href={`/api${endpoint}/${file.id}`} aria-label={`Download ${file.name}`}><Download size={16} /></a></Button>
      {manage && <Button size="icon" variant="ghost" disabled={busy} aria-label={`Delete ${file.name}`} onClick={() => setRemove(file.id)}><Trash2 size={16} /></Button>}
    </div>)}
    {remove !== null && <div className="inline-confirm"><p>Delete this attachment?</p>
      <Button variant="ghost" size="sm" onClick={() => setRemove(null)} disabled={busy}>Cancel</Button>
      <Button variant="danger" size="sm" onClick={deleteFile} disabled={busy}>Delete attachment</Button>
    </div>}
    <input id={id} type="file" multiple className="sr-only" disabled={busy} onChange={event => {
      void add(Array.from(event.target.files ?? []))
      event.target.value = ''
    }} />
    <div className={`upload-zone ${dragging ? 'dragging' : ''}`} onDragOver={event => { event.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)} onDrop={event => {
        event.preventDefault()
        setDragging(false)
        void add(Array.from(event.dataTransfer.files))
      }}>
      {progress ? <div className="upload-progress">
        <span>{progress.name}</span><progress value={progress.received} max={progress.total || 1} />
        <small>{Math.floor(100 * progress.received / (progress.total || 1))}% uploaded</small>
      </div> : <label htmlFor={id}><UploadCloud size={19} /> <span><strong>Choose files</strong> or drop them here</span></label>}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>
}

export function TaskEditor({ task, actor, clients, employees, manage, onClose, onSaved, onDeleted, notify, initialClient }: {
  task: Task | null; actor: Account; clients: Client[]; employees: Account[]; manage: boolean; onClose: () => void
  onSaved: (task: Task) => void; onDeleted: (id: number) => void; notify: (text: string) => void; initialClient: number | null
}) {
  const [input, setInput] = useState<TaskInput>(task ? {
    title: task.title, description: task.description, notes: task.notes, clientId: task.clientId, deadline: task.deadline,
    priority: task.priority, status: task.status, assigneeIds: task.assignees.map(person => person.id),
  } : { title: '', description: '', notes: '', deadline: null, clientId: initialClient, priority: 'NORMAL', status: 'TODO', assigneeIds: [] })
  const [history, setHistory] = useState<Activity[] | null>(null)
  const [historyError, setHistoryError] = useState('')
  const [historyVersion, setHistoryVersion] = useState(0)
  const [pending, setPending] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const taskId = task?.id
  const activeTeam = employees.filter(person => person.active && person.role === 'EMPLOYEE')
  const visibleAssignees = [...activeTeam, ...(task?.assignees ?? []).filter(person => !activeTeam.some(member => member.id === person.id))]

  useEffect(() => {
    if (!taskId) return
    let mounted = true
    api<Activity[]>(`/tasks/${taskId}/activity`).then(items => {
      if (mounted) { setHistory(items); setHistoryError('') }
    }).catch(error => { if (mounted) setHistoryError(message(error)) })
    return () => { mounted = false }
  }, [taskId, historyVersion])

  function field<K extends keyof TaskInput>(key: K, value: TaskInput[K]) {
    setInput(previous => ({ ...previous, [key]: value }))
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setPending(true)
    setError('')
    try {
      const path = task ? `/tasks/${task.id}${manage ? '' : '/details'}` : '/tasks'
      const saved = await api<Task>(path, { method: manage ? task ? 'PUT' : 'POST' : 'PATCH',
        body: JSON.stringify(manage ? input : {
          status: input.status === task?.status ? undefined : input.status,
          ...(actor.editDeadlines && input.deadline !== task?.deadline ? { changeDeadline: true, deadline: input.deadline } : {}),
          priority: actor.editPriorities && input.priority !== task?.priority ? input.priority : undefined,
          notes: actor.editNotes && input.notes !== task?.notes ? input.notes : undefined,
        }) })
      onSaved(saved)
      onClose()
      notify(task ? 'Task updated.' : 'Task created.')
    } catch (error) { setError(message(error)) }
    finally { setPending(false) }
  }

  async function removeTask() {
    if (!task) return
    setPending(true)
    setError('')
    try {
      await api(`/tasks/${task.id}`, { method: 'DELETE' })
      onDeleted(task.id)
      onClose()
      notify('Task deleted.')
    } catch (error) { setError(message(error)) }
    finally { setPending(false) }
  }

  return <Dialog title={task ? task.title : 'Create task'} description={task ? `Task #${task.id} · ${task.clientName ?? 'No client'}` : 'Add the details and choose who will work on this task.'}
    onClose={pending ? () => {} : onClose}>
    <form className="editor-form" onSubmit={save}>
      {manage ? <>
        <label>Task title<input autoComplete="off" required maxLength={160} value={input.title} onChange={e => field('title', e.target.value)} placeholder="e.g. Review campaign assets" /></label>
        <div className="form-grid">
          <label>Client<select value={input.clientId ?? ''} onChange={e => field('clientId', e.target.value ? Number(e.target.value) : null)}>
            <option value="">No client</option>
            {clients.filter(client => !client.archived || client.id === task?.clientId).map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
          </select></label>
          <label>Deadline<input type="date" value={input.deadline ?? ''} onChange={e => field('deadline', e.target.value || null)} /></label>
        </div>
      </> : <div className="readonly-fields">
        {actor.editDeadlines ? <label>Deadline<input type="date" value={input.deadline ?? ''} onChange={e => field('deadline', e.target.value || null)} /></label>
          : <p><strong>Deadline</strong> {dueLabel(task?.deadline ?? null)}</p>}
        {!actor.editPriorities && <p><strong>Priority</strong> {priorityLabels[input.priority]}</p>}
        {input.description && <p><strong>Description</strong> {input.description}</p>}
        {!actor.editNotes && input.notes && <p><strong>Notes</strong> {input.notes}</p>}
        {task && <div className="avatar-stack">{task.assignees.map(person => <Avatar key={person.id} person={person} />)}</div>}
      </div>}
      <div className="form-grid">
        {(manage || actor.editPriorities) && <label>Priority<select value={input.priority} onChange={e => field('priority', e.target.value as TaskInput['priority'])}>
          {Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
        <label>Status<select value={input.status} onChange={e => field('status', e.target.value as Status)}>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      </div>
      {!manage && actor.editNotes && <label>Notes<textarea value={input.notes} maxLength={4000} onChange={e => field('notes', e.target.value)} rows={2} /></label>}
      {manage && <>
        <label>Description<textarea value={input.description} maxLength={8000} onChange={e => field('description', e.target.value)} rows={2} /></label>
        <label>Notes<textarea value={input.notes} maxLength={4000} onChange={e => field('notes', e.target.value)} rows={2} /></label>
        <fieldset className="assignee-field"><legend>Assignees</legend>
          {activeTeam.length > 0 && <Button size="sm" variant="ghost" onClick={() => field('assigneeIds',
            [...new Set([...input.assigneeIds, ...activeTeam.map(person => person.id)])])}>Assign entire active team</Button>}
          {visibleAssignees.length ? <div className="assignee-options">{visibleAssignees.map(person =>
            <label key={person.id}><input type="checkbox" checked={input.assigneeIds.includes(person.id)} onChange={e => field('assigneeIds',
              e.target.checked ? [...input.assigneeIds, person.id] : input.assigneeIds.filter(id => id !== person.id))} />
            <Avatar person={person} />{person.name}</label>)}</div> : <p>No active employees available.</p>}
        </fieldset>
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="editor-actions">
        {manage && task && <Button variant="ghost" className="delete-link" onClick={() => setConfirm(true)} disabled={pending}><Trash2 size={16} /> Delete task</Button>}
        <span className="grow" />
        <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending ? 'Saving…' : task ? 'Save changes' : 'Create task'}</Button>
      </div>
      {confirm && <div className="inline-confirm"><p>Delete this task and its attachments?</p>
        <Button variant="outline" size="sm" onClick={() => setConfirm(false)} disabled={pending}>Keep task</Button>
        <Button variant="danger" size="sm" onClick={removeTask} disabled={pending}>Confirm delete</Button>
      </div>}
    </form>
    {task && <>
      <Files task={task} manage={manage} notify={notify} onActivity={() => setHistoryVersion(value => value + 1)} />
      <section className="editor-section">
        <h3>Activity</h3>
        <p>Created by {task.creatorName} · {dueLabel(dateKey(new Date(task.createdAt)))} · Updated {dueLabel(dateKey(new Date(task.updatedAt)))}</p>
        {task.completedAt && <p>Completed {dueLabel(dateKey(new Date(task.completedAt)))}</p>}
        {historyError && <p className="form-error" role="alert">{historyError}</p>}
        {!historyError && history === null && <p>Loading activity…</p>}
        {history?.map(item => <div className="activity-row" key={item.id}><strong>{item.actor}</strong>
          <span>{item.event.toLowerCase().replaceAll('_', ' ')}{item.detail && ` · ${item.detail}`}</span>
          <small>{dueLabel(dateKey(new Date(item.occurredAt)))}</small></div>)}
      </section>
    </>}
  </Dialog>
}
