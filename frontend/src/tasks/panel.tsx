import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, ApiError, message } from '../api'
import { FileList, Uploader } from '../files'
import { inputOf, useWS, type FormCtx } from '../state'
import { cx, late, open_, pName, PRI, remain, sName, sOf, STATUS } from '../lib/model'
import { fmtDay, fmtStamp, pl } from '../lib/time'
import type { Activity, Status, Task, TaskInput } from '../types'
import { addUploads } from '../uploads'
import { I } from '../ui/icons'
import { Layer, useUI } from '../ui/layers'
import { Av, Avs, Btn, Field, IBtn, PI, Pri, SI } from '../ui/parts'
import { clientName, Due, usePick, weekendNote } from './bits'

/** Keeps a text field local and saves on blur or Enter. */
function Inline({ id, value, onSave, area, label, ro, ph, cls }: { id: string; value: string; onSave: (v: string) => void; area?: boolean; label: string; ro?: boolean; ph?: string; cls: string }) {
  const [v, setV] = useState(value), ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => setV(value), [value])
  useLayoutEffect(() => { if (ref.current) { ref.current.style.height = 'auto'; ref.current.style.height = ref.current.scrollHeight + 'px' } }, [v])
  if (ro) return <div className={cx('inl ro', cls)} dir="auto">{value || <span className="mut">{ph}</span>}</div>
  const save = () => { const x = v.trim(); if (!area && !x) { setV(value); return } if (x !== value) onSave(x) }
  return <textarea ref={ref} id={id} rows={1} dir="auto" aria-label={label} className={cx('inl', cls)} placeholder={ph} value={v}
    onChange={e => setV(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter' && !area) { e.preventDefault(); e.currentTarget.blur() } }} />
}

const Prop = ({ n, children, run, dis }: { n: string; children: React.ReactNode; run?: (e: React.MouseEvent) => void; dis?: boolean }) =>
  <div className="prop"><span>{n}</span>{run && !dis ? <button type="button" aria-haspopup="menu" aria-label={'Change ' + n.toLowerCase()} onClick={run}>{children}<I n="chevron-down" s={14} /></button>
    : <div>{children}</div>}</div>

function describe(a: Activity) {
  switch (a.event) {
    case 'CREATED': return 'created this task'
    case 'UPDATED': return 'updated the task'
    case 'REASSIGNED': return a.detail ? 'assigned ' + a.detail : 'removed everyone from this task'
    case 'DEADLINE_CHANGED': { const to = a.detail.split('→').pop()!.trim(); return to === 'null' || !to ? 'removed the deadline' : 'moved the deadline to ' + fmtDay(to) }
    case 'STATUS_CHANGED': return a.detail === 'DONE' ? 'completed this task' : 'changed status to ' + (STATUS.some(s => s.id === a.detail) ? sName(a.detail as Status) : a.detail)
    case 'PRIORITY_CHANGED': return 'set priority to ' + (PRI.some(p => p.id === a.detail) ? pName(a.detail as never) : a.detail)
    case 'NOTES_CHANGED': return 'updated the notes'
    case 'ATTACHMENT_ADDED': return 'uploaded ' + a.detail
    case 'ATTACHMENT_DELETED': return 'deleted ' + a.detail
    default: return a.event.toLowerCase().replaceAll('_', ' ')
  }
}

export function useTaskActions() {
  const ws = useWS(), ui = useUI()
  const askDelete = (ids: number[]) => ui.confirm({
    title: ids.length === 1 ? 'Delete this task?' : `Delete ${ids.length} tasks?`,
    text: 'The task, its activity and its attached files are removed for everyone. This can’t be undone.', label: 'Delete', run: () => ws.removeTasks(ids),
  })
  const duplicate = async (t: Task) => {
    try {
      const keep = t.assignees.filter(p => ws.assignable.some(a => a.id === p.id)).map(p => p.id)
      const copy = await api<Task>('/tasks', { method: 'POST', body: JSON.stringify({ ...inputOf(t), title: (t.title + ' (copy)').slice(0, 160), status: 'TODO', assigneeIds: keep }) })
      ws.upsert(copy); ws.openTask(copy.id); ui.toast('Task duplicated')
    } catch (error) { ui.toast(message(error), { bad: true }) }
  }
  return { askDelete, duplicate }
}

export function TaskPanel({ id }: { id: number }) {
  const ws = useWS(), ui = useUI(), pick = usePick(), acts = useTaskActions()
  const t = ws.tasks.find(x => x.id === id)
  const [log, setLog] = useState<Activity[] | null>(null)
  const [full, setFull] = useState(false)
  const files = ws.filesOf(id)
  const close = () => ws.openTask(null)
  useEffect(() => {
    let live = true
    if (!ws.manager) void ws.refreshUser()
    api<Task>('/tasks/' + id).then(x => { if (live) ws.upsert(x) }).catch(error => {
      if (!live) return
      if (error instanceof ApiError && error.status === 404) { ui.toast('This task is no longer available to you', { bad: true }); close(); void ws.reload(true) }
    })
    return () => { live = false }
  }, [id])
  useEffect(() => {
    let live = true
    api<Activity[]>(`/tasks/${id}/activity`).then(x => { if (live) setLog(x) }).catch(() => { if (live) setLog([]) })
    return () => { live = false }
  }, [id, t?.updatedAt, t?.status, files.length])
  if (!t) return null
  const ed = ws.canEdit(t), save = (changes: Partial<TaskInput>, msg?: string) => void ws.update(t, changes, { msg })
  const list = full ? log ?? [] : (log ?? []).slice(0, 5)
  return <Layer kind="drawer" title={t.title} onClose={close} head={<>
    <span className="crumb">{ws.manager && t.clientId ? <a href={'#client-' + t.clientId}>{clientName(t)}</a> : clientName(t)}</span><span className="sp" />
    {open_(t) && ws.canStatus(t) && <Btn sm k="pri" icon="check" onClick={() => void ws.setStatus(t, 'DONE')}>Mark as done</Btn>}
    {ed && <IBtn icon="ellipsis" label="More actions" onClick={e => pick.menu(e, [{ icon: 'pencil', name: 'Edit task', run: () => ws.editTask(t) },
      { icon: 'copy', name: 'Duplicate', run: () => void acts.duplicate(t) }, '-', { icon: 'trash-2', name: 'Delete', danger: true, run: () => acts.askDelete([t.id]) }])} />}</>}>
    <Inline key={t.id + 't' + t.title} id="p-title" cls="ptitle" label="Task title" value={t.title} ro={!ed} onSave={v => save({ title: v }, 'Task renamed')} />
    {late(t, ws.today) && <p className="note late"><I n="circle-alert" s={17} />This task is {remain(t, ws.today)}. {ws.canDeadline(t) ? 'Move the deadline or mark it as done.' : `Ask ${t.creatorName} if the deadline needs to move.`}</p>}
    <div className="props">
      <Prop n="Status" dis={!ws.canStatus(t)} run={e => pick.status(e, t.status, v => void ws.setStatus(t, v))}><span className={'ic s-' + sOf(t.status).cls}><SI id={t.status} />{sName(t.status)}</span></Prop>
      <Prop n="Assigned to" dis={!ed} run={e => pick.people(e, t.assignees.map(p => p.id), t.assignees, v => save({ assigneeIds: v }, 'Assignment updated'))}><Avs people={t.assignees} s={26} max={5} name team={ws.assignable.length} /></Prop>
      <Prop n="Deadline" dis={!ws.canDeadline(t)} run={e => pick.date(e, t.deadline, v => void ws.update(t, { deadline: v }, { msg: v ? `Deadline moved to ${fmtDay(v)}` : 'Deadline removed', undo: true }))}><Due t={t} both /></Prop>
      <Prop n="Priority" dis={!ws.canPriority(t)} run={e => pick.pri(e, t.priority, v => save({ priority: v }, 'Priority set to ' + pName(v)))}><Pri id={t.priority} /></Prop>
      <Prop n="Client" dis={!ed} run={e => pick.client(e, t.clientId, v => save({ clientId: v }, 'Client changed'))}>{clientName(t)}</Prop></div>
    {t.assignees.length > 1 && <p className="hint shared"><I n="users" s={15} />Shared by {t.assignees.length} people. Everyone sees the same status.</p>}
    <h4>Description</h4><Inline key={t.id + 'd' + t.description} id="p-desc" area cls="pdesc" label="Description" value={t.description} ro={!ed} ph={ed ? 'Add a description' : 'No description.'} onSave={v => save({ description: v }, 'Description saved')} />
    <h4>Notes</h4><Inline key={t.id + 'n' + t.notes} id="p-notes" area cls="pdesc" label="Notes" value={t.notes} ro={!ws.canNotes(t)} ph={ws.canNotes(t) ? 'Add notes for the team' : 'No notes.'} onSave={v => save({ notes: v }, 'Notes saved')} />
    <h4>Attachments{files.length > 0 && <> <span className="mut">{files.length}</span></>}</h4><FileList files={files} /><Uploader taskId={t.id} />
    <h4>Activity</h4>{log === null ? <p className="hint">Loading activity…</p> : <ol className="act">{list.map(a => <li key={a.id}><Av p={ws.person(a.actor)} s={24} />
      <p><b>{a.actor}</b> {describe(a)}<small>{fmtStamp(a.occurredAt)}</small></p></li>)}</ol>}
    {(log?.length ?? 0) > 5 && !full && <Btn sm onClick={() => setFull(true)}>Show all {log!.length}</Btn>}
    <p className="meta">Created {fmtStamp(t.createdAt)} by {t.creatorName}. Last updated {fmtStamp(t.updatedAt)}.</p>
  </Layer>
}

export function TaskForm({ task, ctx }: { task?: Task; ctx?: FormCtx }) {
  const ws = useWS(), ui = useUI(), pick = usePick(), acts = useTaskActions()
  const [f, setF] = useState<TaskInput>(() => task ? inputOf(task) : {
    title: '', description: '', notes: '', clientId: ctx?.clientId ?? null, deadline: ctx?.deadline ?? null,
    priority: 'NORMAL', status: ctx?.status ?? 'TODO', assigneeIds: ctx?.assigneeIds ?? [],
  })
  const [err, setErr] = useState('')
  const [queued, setQueued] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const s = <K extends keyof TaskInput>(k: K, v: TaskInput[K]) => { setF(x => ({ ...x, [k]: v })); if (k === 'title') setErr('') }
  const people = [...ws.assignable, ...(task?.assignees ?? [])].filter((p, i, all) => all.findIndex(x => x.id === p.id) === i)
  const chosen = f.assigneeIds.map(id => people.find(p => p.id === id)!).filter(Boolean)
  const client = ws.clients.find(c => c.id === f.clientId)
  const close = () => { if (!busy) ws.closeForm() }
  const submit = async () => {
    if (!f.title.trim()) { setErr('Give the task a title'); document.getElementById('f-title')?.focus(); return }
    setBusy(true)
    try {
      const saved = await api<Task>(task ? '/tasks/' + task.id : '/tasks', { method: task ? 'PUT' : 'POST', body: JSON.stringify({ ...f, title: f.title.trim() }) })
      ws.upsert(saved)
      if (queued.length) addUploads(queued, saved.id)
      ws.closeForm()
      ui.toast(task ? 'Task saved' : chosen.length ? `Task created for ${chosen.length === 1 ? chosen[0].name : pl(chosen.length, 'person', 'people')}` : 'Task created')
    } catch (error) { ui.toast(message(error), { bad: true }) }
    finally { setBusy(false) }
  }
  return <Layer title={task ? 'Edit task' : 'New task'} wide onClose={close} foot={<>
    {task && <Btn k="dtext" icon="trash-2" disabled={busy} onClick={() => acts.askDelete([task.id])}>Delete</Btn>}<span className="sp" />
    <Btn onClick={close} disabled={busy}>Cancel</Btn><Btn k="pri" id="f-save" disabled={busy} onClick={() => void submit()}>{busy ? 'Saving…' : task ? 'Save changes' : 'Create task'}</Btn></>}>
    <form className="tform" onSubmit={e => { e.preventDefault(); void submit() }}>
      <Field label="Title" id="f-title" err={err}><input id="f-title" data-af="" dir="auto" autoComplete="off" maxLength={160} placeholder="What needs to be done?" aria-invalid={!!err} value={f.title} onChange={e => s('title', e.target.value)} /></Field>
      <div className="f2"><Field label="Client" id="f-client" opt><button type="button" id="f-client" className="sel" aria-haspopup="menu" onClick={e => pick.client(e, f.clientId, v => s('clientId', v))}>
        {client ? client.name : <span className="mut">No client</span>}<I n="chevron-down" s={16} /></button></Field>
        <Field label="Assigned to" id="f-who" opt><button type="button" id="f-who" className="sel" aria-haspopup="dialog" onClick={e => pick.people(e, f.assigneeIds, task?.assignees ?? [], v => s('assigneeIds', v))}>
          {chosen.length ? <Avs people={chosen} s={24} max={4} name team={ws.assignable.length} /> : <span className="mut">Choose people</span>}<I n="chevron-down" s={16} /></button></Field></div>
      <div className="f2"><Field label="Deadline" id="f-due" opt><button type="button" id="f-due" className="sel" aria-haspopup="dialog" onClick={e => pick.date(e, f.deadline, v => s('deadline', v))}>
        <span className="ic"><I n="calendar" s={16} />{f.deadline == null ? <span className="mut">No deadline</span> : fmtDay(f.deadline) + weekendNote(f.deadline)}</span><I n="chevron-down" s={16} /></button></Field>
        <Field label="Status" id="f-status"><button type="button" id="f-status" className="sel" aria-haspopup="menu" onClick={e => pick.status(e, f.status, v => s('status', v))}>
          <span className="ic"><SI id={f.status} />{sName(f.status)}</span><I n="chevron-down" s={16} /></button></Field></div>
      <div className="field"><span className="lab" id="lp">Priority</span><div className="pris" role="radiogroup" aria-labelledby="lp">{PRI.map(p =>
        <button type="button" key={p.id} role="radio" aria-checked={f.priority === p.id} className={cx(f.priority === p.id && 'on')} onClick={() => s('priority', p.id)}><PI id={p.id} />{p.name}</button>)}</div></div>
      <Field label="Description" id="f-desc" opt><textarea id="f-desc" rows={3} dir="auto" maxLength={8000} value={f.description} onChange={e => s('description', e.target.value)} /></Field>
      <Field label="Notes" id="f-notes" opt hint="Notes employees can update if you allow it in their account."><textarea id="f-notes" rows={2} dir="auto" maxLength={4000} value={f.notes} onChange={e => s('notes', e.target.value)} /></Field>
      <div className="field"><span className="lab">Attachments</span>
        {task ? <><Uploader taskId={task.id} /><FileList files={ws.filesOf(task.id)} /></> : <>
          <Uploader onFiles={fs => setQueued(q => [...q, ...fs])} />
          {queued.length > 0 && <ul className="fl">{queued.map((q, i) => <li key={i}><span className="fi"><b>{q.name}</b><small>Uploads when you create the task</small></span>
            <IBtn icon="x" label={'Remove ' + q.name} onClick={() => setQueued(all => all.filter(x => x !== q))} /></li>)}</ul>}</>}</div>
      <button type="submit" className="sr" tabIndex={-1} aria-hidden="true">Save</button></form>
  </Layer>
}
