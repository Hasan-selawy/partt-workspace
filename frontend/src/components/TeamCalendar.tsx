import { useEffect, useState, type FormEvent } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin, Plus } from 'lucide-react'
import { api, message } from '../api'
import { dateKey, shiftDate } from '../dashboard'
import type { Account, Task } from '../types'
import { TaskDragContext, TaskDragItem, TaskDropZone } from './TaskDrag'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import './calendar.css'

const kinds = { MEETING: 'Meeting', EVENT: 'Event', REMINDER: 'Reminder', OTHER: 'Other' }
type Kind = keyof typeof kinds
type Entry = { id: number; creatorId: number; creatorName: string; version: number; title: string; kind: Kind;
  startsAt: string; endsAt: string; location: string; notes: string }

function dateText(day: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'))
}
function rangeText(entry: Entry) {
  const start = entry.startsAt.slice(0, 10)
  const end = entry.endsAt.slice(0, 10)
  const label = (day: string) => dateText(day, { month: 'short', day: 'numeric' })
  const startTime = entry.startsAt.slice(11, 16), endTime = entry.endsAt.slice(11, 16)
  return start === end ? startTime + ' – ' + endTime : label(start) + ' ' + startTime + ' – ' + label(end) + ' ' + endTime
}

function EventEditor({ day, entry, onClose, onSave, onDelete, onConflict }: {
  day: string; entry: Entry | null; onClose: () => void; onSave: (item: Entry) => void; onDelete: () => void; onConflict: () => void
}) {
  const [title, setTitle] = useState(entry?.title ?? '')
  const [kind, setKind] = useState<Kind>(entry?.kind ?? 'MEETING')
  const [startsAt, setStart] = useState(entry?.startsAt.slice(0, 16) ?? day + 'T09:00')
  const [endsAt, setEnd] = useState(entry?.endsAt.slice(0, 16) ?? day + 'T10:00')
  const [location, setLocation] = useState(entry?.location ?? '')
  const [notes, setNotes] = useState(entry?.notes ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (endsAt <= startsAt) { setError('The event must end after its start time.'); return }
    setBusy(true); setError('')
    try {
      const saved = await api<Entry>(entry ? '/calendar/' + entry.id : '/calendar', {
        method: entry ? 'PUT' : 'POST', body: JSON.stringify({ title, kind, startsAt, endsAt, location, notes, version: entry?.version }),
      })
      onSave(saved)
    } catch (error) { setError(message(error)); onConflict() }
    finally { setBusy(false) }
  }
  async function remove() {
    if (!entry) return
    setBusy(true); setError('')
    try {
      await api('/calendar/' + entry.id + '?version=' + entry.version, { method: 'DELETE' })
      onDelete()
    } catch (error) { setError(message(error)); onConflict() }
    finally { setBusy(false) }
  }
  return <Dialog title={entry ? 'Edit event' : 'New event'} description="Visible to everyone in the workspace. All times are in Amman." onClose={() => { if (!busy) onClose() }}>
    <form className="editor-form" onSubmit={save}>
      <label>Event title<input required maxLength={160} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label>Type<select value={kind} onChange={e => setKind(e.target.value as Kind)}>{Object.entries(kinds).map(([key, text]) =>
        <option key={key} value={key}>{text}</option>)}</select></label>
      <div className="form-grid"><label>Starts<input required type="datetime-local" value={startsAt} onChange={e => setStart(e.target.value)} /></label>
        <label>Ends<input required type="datetime-local" value={endsAt} onChange={e => setEnd(e.target.value)} /></label></div>
      <label>Location<input maxLength={250} value={location} onChange={e => setLocation(e.target.value)} /></label>
      <label>Notes<textarea maxLength={4000} rows={3} value={notes} onChange={e => setNotes(e.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="editor-actions">{entry && <Button variant="ghost" disabled={busy} onClick={() => setConfirm(true)}>Delete event</Button>}
        <span className="grow" /><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={busy}>Save event</Button></div>
      {confirm && <div className="inline-confirm"><p>Delete this event from the team calendar?</p>
        <Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>Keep event</Button>
        <Button variant="danger" disabled={busy} onClick={remove}>Confirm delete</Button></div>}
    </form>
  </Dialog>
}

export function TeamCalendar({ user, tasks, onOpen, onDeadline }: {
  user: Account
  tasks: Task[]
  onOpen: (task: Task) => void
  onDeadline: (task: Task, deadline: string | null) => Promise<void>
}) {
  const maySchedule = user.role !== 'EMPLOYEE' || user.editDeadlines
  const today = dateKey(new Date())
  const [day, setDay] = useState(today)
  const month = day.slice(0, 7) + '-01'
  const [data, setData] = useState<{ month: string; entries: Entry[] } | null>(null)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editor, setEditor] = useState<Entry | null | undefined>()
  const refresh = () => setRevision(n => n + 1)
  useEffect(() => {
    let active = true
    let busy = false
    const load = async () => {
      if (busy) return
      busy = true
      try {
        const entries = await api<Entry[]>('/calendar?month=' + month)
        if (active) { setData({ month, entries }); setError('') }
      } catch (error) { if (active) setError(message(error)) }
      finally { busy = false }
    }
    void load()
    const timer = window.setInterval(load, 60_000)
    window.addEventListener('focus', load)
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', load) }
  }, [month, revision])
  const entries = data?.month === month ? data.entries : []
  const monthDate = new Date(month + 'T12:00:00Z')
  const offset = (monthDate.getUTCDay() + 6) % 7
  function adjacentMonth(delta: number) {
    const date = new Date(monthDate)
    date.setUTCMonth(date.getUTCMonth() + delta)
    return date.toISOString().slice(0, 10)
  }
  const length = Number(shiftDate(adjacentMonth(1), -1).slice(-2))
  function onDay(key: string) {
    const next = shiftDate(key, 1) + 'T00:00:00'
    return entries.filter(entry => entry.startsAt < next && entry.endsAt > key + 'T00:00:00')
  }
  const daily = onDay(day)
  const byDate = new Map<string | null, Task[]>()
  for (const task of tasks) {
    const group = byDate.get(task.deadline) ?? []
    group.push(task)
    byDate.set(task.deadline, group)
  }
  const due = byDate.get(day) ?? []
  const undated = byDate.get(null) ?? []
  function taskChip(task: Task, source: string) {
    return <TaskDragItem key={task.id} task={task} source={source} disabled={!maySchedule} className="cal-task">
      <button className="cal-task-title" title={task.title} onClick={() => onOpen(task)}>{task.title}</button>
    </TaskDragItem>
  }
  return <TaskDragContext onMove={async (task, target) => {
    if (maySchedule) await onDeadline(task, target === 'undated' ? null : target)
  }}>
    <div className="calendar-layout">
      <section className="panel calendar-month"><div className="panel-heading">
        <h2>{dateText(month, { month: 'long', year: 'numeric' })}</h2>
        <div className="flex gap-1"><Button size="icon" variant="ghost" aria-label="Previous month" onClick={() => setDay(adjacentMonth(-1))}><ChevronLeft size={18} /></Button>
          <Button size="sm" variant="outline" onClick={() => setDay(today)}>Today</Button>
          <Button size="icon" variant="ghost" aria-label="Next month" onClick={() => setDay(adjacentMonth(1))}><ChevronRight size={18} /></Button></div>
      </div>
      <div className="calendar-grid">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(text => <span className="weekday" key={text}>{text}</span>)}
        {Array.from({length: Math.ceil((offset + length) / 7) * 7}, (_, i) => {
          const key = shiftDate(month, i - offset)
          const inMonth = key.startsWith(month.slice(0, 7))
          const items = inMonth ? onDay(key) : []
          const deadlines = byDate.get(key) ?? []
          const hidden = Math.max(0, items.length - 2) + Math.max(0, deadlines.length - 2)
          return <TaskDropZone id={key} key={key} className={'cal-day' + (key === day ? ' cal-selected' : '') + (inMonth ? '' : ' cal-outside')}>
            <button className={'date-target' + (key === today ? ' date-today' : '')}
              aria-label={key + ', ' + deadlines.length + ' tasks, ' + items.length + ' events'} aria-pressed={key === day}
              onClick={() => { setDay(key); setNotice('') }}>{Number(key.slice(-2))}</button>
            {items.slice(0, 2).map(entry => <small key={entry.id} className={'cal-tag tag-' + entry.kind}>{entry.title}</small>)}
            {deadlines.slice(0, 2).map(task => taskChip(task, 'grid'))}
            {hidden > 0 && <small>+{hidden} more</small>}
          </TaskDropZone>
        })}
      </div></section>
      <div className="calendar-side"><section className="panel calendar-agenda"><div className="panel-heading"><div>
        <h2>{dateText(day, {weekday: 'short', day: 'numeric', month: 'short'})}</h2><p>Team agenda · Amman time</p>
      </div><Button size="sm" onClick={() => { setNotice(''); setEditor(null) }}><Plus size={15} /> New event</Button></div>
      {error && <div className="form-error" role="alert">{error} <button onClick={refresh}>Retry</button></div>}
      {notice && <p className="cal-notice" role="status">{notice}</p>}
      {data?.month !== month && !error ? <p className="empty">Loading calendar…</p> : daily.map(entry => <article key={entry.id} className="agenda-entry">
        <small className={'cal-tag tag-' + entry.kind}>{kinds[entry.kind]}</small><h3>{entry.title}</h3>
        <p><Clock3 size={14} />{rangeText(entry)}</p>
        {entry.location && <p><MapPin size={14} />{entry.location}</p>}
        {entry.notes && <div className="agenda-notes">{entry.notes}</div>}
        <div className="agenda-meta"><small>Organized by {entry.creatorName}</small>
          {(entry.creatorId === user.id || user.role === 'ADMIN') && <Button variant="outline" size="sm" onClick={() => setEditor(entry)}>Edit event</Button>}</div>
      </article>)}
      {due.length > 0 && <div className="calendar-task-list"><h3>Tasks due</h3>{due.map(task => taskChip(task, 'agenda'))}</div>}
      {!error && due.length === 0 && data?.month === month && !daily.length && <div className="empty"><CalendarDays /><h3>No events scheduled</h3></div>}
      </section>
      <TaskDropZone id="undated" className="panel unscheduled-tasks">
        <div className="panel-heading"><div><h2>No deadline</h2>
          {maySchedule && <p>Drag a task onto a date to schedule it, or drop it here to clear its deadline.</p>}
        </div></div>
        {undated.length ? <div className="calendar-task-list">{undated.map(task => taskChip(task, 'undated'))}</div>
          : <p className="no-undated">All tasks have a deadline.</p>}
      </TaskDropZone></div>
    </div>
    {editor !== undefined && <EventEditor day={day} entry={editor} onClose={() => setEditor(undefined)} onConflict={refresh}
      onSave={saved => { setDay(saved.startsAt.slice(0,10)); setEditor(undefined); setNotice('Event saved.'); refresh() }}
      onDelete={() => { setEditor(undefined); setNotice('Event deleted.'); refresh() }} />}
  </TaskDragContext>
}
