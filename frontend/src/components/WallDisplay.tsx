import { ArrowLeft, CalendarDays, CheckCheck, ChevronLeft, ChevronRight, CircleAlert, Clock3, Flag, Maximize, Minimize, Moon, RefreshCw, Sun } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api, ApiError, message } from '../api'
import { dueLabel, matchesMetric, metricLabels, priorityLabels, shiftDate, statusLabels } from '../dashboard'
import type { Dashboard, Task } from '../types'
import { Brand } from './visuals'
import './wall.css'

const metrics = [
  { key: 'open', icon: CheckCheck }, { key: 'urgent', icon: Flag },
  { key: 'overdue', icon: CircleAlert }, { key: 'upcoming', icon: CalendarDays },
] as const
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Amman' })
const date = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Amman' })
type Snapshot = { tasks: Task[]; dashboard: Dashboard; updated: Date }

export function WallDisplay({ employee, dark, onTheme, onExit }: {
  employee: boolean; dark: boolean; onTheme: () => void; onExit: () => void
}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement)
  const [screenError, setScreenError] = useState('')
  const [filter, setFilter] = useState<typeof metrics[number]['key']>('open')
  const [page, setPage] = useState(0)

  useEffect(() => {
    let active = true
    let busy = false
    async function load() {
      if (busy) return
      busy = true
      try {
        const [tasks, dashboard] = await Promise.all([api<Task[]>('/tasks'), api<Dashboard>('/dashboard')])
        if (active) { setSnapshot({ tasks, dashboard, updated: new Date() }); setError('') }
      } catch (problem) {
        if (active) {
          if (problem instanceof ApiError && [401, 403].includes(problem.status)) setSnapshot(null)
          setError(message(problem))
        }
      } finally { busy = false }
    }
    void load()
    const refresh = window.setInterval(load, 60_000)
    const clock = window.setInterval(() => setNow(new Date()), 10_000)
    const onVisibility = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      active = false
      window.clearInterval(refresh); window.clearInterval(clock)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [attempt])

  useEffect(() => {
    const change = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      setScreenError('')
    } catch { setScreenError('Use the browser’s fullscreen control on this display.') }
  }

  const today = snapshot?.dashboard.businessDate ?? ''
  const queue = useMemo(() => {
    if (!snapshot) return []
    const tomorrow = shiftDate(today, 1)
    const through = shiftDate(today, 7)
    return snapshot.tasks.filter(task => matchesMetric(task, filter, today, tomorrow, through))
      .sort((a, b) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999')
        || Number(b.priority === 'URGENT') - Number(a.priority === 'URGENT') || a.id - b.id)
  }, [snapshot, today, filter])
  const last = Math.max(0, Math.ceil(queue.length / 4) - 1)
  const current = Math.min(page, last)
  const clients = snapshot?.dashboard.clients.filter(client => client.total > 0)
    .sort((a, b) => (b.total - b.completed) - (a.total - a.completed) || a.name.localeCompare(b.name)).slice(0, 4) ?? []
  const counts = snapshot?.dashboard.counts
  const completed = counts?.completed ?? 0
  const total = counts?.total ?? 0
  const percent = total ? Math.round(100 * completed / total) : 0

  return <main className="wall">
    <header className="wall-head"><Brand /><div className="wall-tools">
      <span className="wall-clock"><Clock3 aria-hidden="true" /> Amman <strong>{time.format(now)}</strong></span>
      <button aria-label={dark ? 'Use light mode' : 'Use dark mode'} onClick={onTheme}>{dark ? <Sun /> : <Moon />}</button>
      {document.fullscreenEnabled && <button aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} onClick={toggleFullscreen}>{fullscreen ? <Minimize /> : <Maximize />}</button>}
      <button onClick={async () => {
        if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
        onExit()
      }}><ArrowLeft /> Workspace</button>
    </div></header>
    <div className="wall-body">
      <div className="wall-title"><h1>{employee ? 'My task overview' : 'Team overview'}</h1><span>{date.format(now)}</span></div>
      {screenError && <p role="status">{screenError}</p>}
      {error && <div className="wall-warning" role="alert"><span>{snapshot ? 'Refresh delayed. Showing the last update.' : error}</span>
        <button onClick={() => setAttempt(value => value + 1)}>Retry</button></div>}
      {!snapshot && !error && <p role="status">Loading workspace…</p>}
      {snapshot && <>
        <div className="wall-metrics">{metrics.map(({ key, icon: Icon }) => <button key={key} aria-pressed={filter === key}
          className={'wall-metric wm-' + key} onClick={() => { setFilter(key); setPage(0) }}>
          <div><Icon /><span>{metricLabels[key]}</span></div><strong>{snapshot.dashboard.counts[key]}</strong>
        </button>)}</div>
        <div className="wall-columns"><section className="wall-panel wall-queue">
          <div className="wall-section-title"><h2>{filter === 'open' ? 'Deadline queue' : metricLabels[filter] + ' tasks'}</h2>
            {last > 0 && <div className="wall-pager"><button aria-label="Previous tasks" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft /></button>
              <span>{current + 1} / {last + 1}</span><button aria-label="Next tasks" disabled={current === last} onClick={() => setPage(current + 1)}><ChevronRight /></button></div>}
          </div>
          {queue.slice(current * 4, current * 4 + 4).map(task => <article className="wall-task" key={task.id}>
            <div className="wall-task-main"><h3 title={task.title}>{task.title}</h3>
              <p title={task.assignees.map(person => person.name).join(', ')}>{task.clientName ?? 'No client'} · {task.assignees.map(person => person.name).join(', ') || 'Unassigned'}</p>
              <span className={task.priority === 'URGENT' ? 'urgent-text' : ''}>{priorityLabels[task.priority]} priority</span><span className="wall-status">{statusLabels[task.status]}</span>
            </div><div className={'wall-due ' + (task.deadline && task.deadline < today ? 'late' : '')}>
              <strong>{task.deadline === today ? 'Today' : dueLabel(task.deadline)}</strong>
              <small>{!task.deadline ? 'No deadline' : task.deadline < today ? 'Overdue' : 'Due date'}</small></div>
          </article>)}
          {!queue.length && <p className="wall-empty">No tasks in this view.</p>}
        </section>
        <section className="wall-panel wall-progress"><h2>{employee ? 'My progress' : 'Workspace progress'}</h2>
          <div className="wall-percent">{percent}<small>%</small></div>
          <p>{completed} of {total} tasks complete</p><progress max={100} value={percent} aria-label="Overall completion" />
          {!!clients.length && <div className="wall-clients"><h3>Client progress</h3>{clients.map(client => <div key={client.id}>
            <span>{client.name}</span><strong>{client.completed} / {client.total}</strong><progress max={client.total} value={client.completed} aria-label={client.name + ' completion'} />
          </div>)}</div>}
        </section></div>
        <footer><RefreshCw /> Updated {time.format(snapshot.updated)} · Refreshes every minute</footer>
      </>}
    </div>
  </main>
}
