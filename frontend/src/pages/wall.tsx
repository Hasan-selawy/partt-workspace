import { useEffect, useRef, useState } from 'react'
import { homeRoute, usePrefs, useWS } from '../state'
import { byUrg, count, cx, left, open_, sName, STATUS, tone } from '../lib/model'
import { fmtDay, fmtLong, fmtTime, pl } from '../lib/time'
import type { Person, Task } from '../types'
import { Mark, Word } from '../ui/brand'
import { I } from '../ui/icons'
import { phone, useUI, useWidth } from '../ui/layers'
import { Bar, SI } from '../ui/parts'
import { Units } from './work'

export function Wall() {
  const ws = useWS(), pr = usePrefs(), ui = useUI(), ref = useRef<HTMLDivElement>(null), idleTimer = useRef(0)
  const [tick, setTick] = useState(0), [idle, setIdle] = useState(false), [full, setFull] = useState(!!document.fullscreenElement), [hide, setHide] = useState(false)
  useWidth()
  const wake = () => { setIdle(false); clearTimeout(idleTimer.current); idleTimer.current = window.setTimeout(() => setIdle(true), 3500) }
  useEffect(() => {
    wake()
    const pages = setInterval(() => setTick(x => x + 1), 10_000), fc = () => setFull(!!document.fullscreenElement)
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement) ws.go(homeRoute(ws.manager)) }
    document.addEventListener('fullscreenchange', fc); window.addEventListener('keydown', esc)
    return () => { clearInterval(pages); clearTimeout(idleTimer.current); document.removeEventListener('fullscreenchange', fc); window.removeEventListener('keydown', esc); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) }
  }, [])
  const fs = () => document.fullscreenElement ? void document.exitFullscreen() : ref.current?.requestFullscreen().catch(() => ui.toast('This browser blocked full screen. Press F11 instead.', { bad: true }))
  const u = Math.min(innerWidth / 100, innerHeight / 56.25), per = phone() ? 99 : Math.max(3, Math.min(12, Math.floor((innerHeight - 37.4 * u) / (4.65 * u))))
  const ts = ws.tasks, o = ts.filter(open_).sort(byUrg), q = o.filter(t => t.deadline != null && left(t, ws.today)! <= 7)
  const pages = Math.max(1, Math.ceil(q.length / per)), pg = tick % pages, v = q.slice(pg * per, pg * per + per), k = count(ts, ws.today)
  const people: Person[] = ws.manager ? ws.team.filter(p => p.active && p.role === 'EMPLOYEE')
    : [...new Map(ts.flatMap(t => t.assignees).map(p => [p.id, p])).values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 8)
  const names = (w: Person[]) => w.length && ws.manager && w.length === people.length && w.length > 2 ? 'Entire team' : w.length > 3 ? `${w[0].name} and ${w.length - 1} others` : w.map(p => p.name).join(', ') || 'Unassigned'
  const when = (t: Task) => { const d = left(t, ws.today)!; return d < 0 ? [pl(-d, 'day'), 'Overdue'] : d === 0 ? ['Today', 'Due'] : d === 1 ? ['Tomorrow', fmtDay(t.deadline!)] : [fmtDay(t.deadline!), `${d} days left`] }
  const bars: [string, number, number][] = hide ? STATUS.map(s => [s.name, ts.filter(t => t.status === s.id).length, ts.length])
    : ws.clients.filter(c => !c.archived).map(c => { const x = count(ts.filter(t => t.clientId === c.id), ws.today); return [c.name, x.done, x.all] as [string, number, number] }).filter(b => b[2] > 0).slice(0, 7)
  const I2 = Math.max(17, u * 1.6)
  return <div ref={ref} className={cx('wall', idle && 'idle')} onMouseMove={wake} onTouchStart={wake} onFocus={wake}>
    <header><Word h={Math.max(24, u * 3.5)} /><h1>{ws.manager ? 'Team overview' : 'My overview'}</h1>
      <p role={ws.stale ? 'alert' : undefined}>{ws.stale ? 'Refresh delayed. Showing the last update.' : fmtLong(ws.today)}</p><time>{fmtTime(Date.now())}</time></header>
    <dl className="wst">{([['Open tasks', k.open, 'list-checks', 'open'], ['Urgent', k.urgent, 'circle-alert', k.urgent ? 'warn' : ''], ['Overdue', k.late, 'clock', k.late ? 'warn' : ''], ['Due today', k.today, 'calendar', '']] as const).map(([n, x, ic, c]) =>
      <div key={n} className={c}><dt><I n={ic} s={I2} />{n}</dt><dd>{x}</dd></div>)}</dl>
    <main><section className="wq"><h2>Deadlines{pages > 1 && <small>{pg + 1} of {pages}</small>}</h2>{q.length ? <ul key={pg} style={{ '--per': per } as React.CSSProperties}>{v.map(t => {
      const w = when(t)
      return <li key={t.id} className={'d-' + tone(t, ws.today)}><div><b dir="auto">{t.title}</b><p>{hide ? '' : (t.clientName ?? 'No client') + ', '}{names(t.assignees)}</p></div>
        <span className={'ws s-' + STATUS.find(s => s.id === t.status)!.cls}><SI id={t.status} s={Math.max(13, u * 1.2)} />{sName(t.status)}{t.priority === 'URGENT' && <em>Urgent</em>}</span>
        <div className="wd"><b>{w[0]}</b><p>{w[1]}</p></div></li>
    })}</ul> : <div className="wn"><Mark s={Math.max(48, u * 7)} /><p>No deadlines in the next 7 days</p></div>}</section>
      <section className="wp"><h2>{hide ? 'Work by status' : 'Client progress'}<small>{k.done} of {k.all} tasks done</small></h2><div>{bars.map(([n, x, y]) =>
        <div key={n}><p><span>{n}</span><b>{hide ? x : `${x} / ${y}`}</b></p><Bar v={y ? x / y * 100 : 0} label={n} /></div>)}</div></section></main>
    {people.length > 0 && <footer style={{ '--n': people.length } as React.CSSProperties}>{people.map(p => {
      const mine = o.filter(t => t.assignees.some(a => a.id === p.id)), now = mine.find(t => t.status === 'IN_PROGRESS')
      return <div key={p.id}><h3>{p.name.split(' ')[0]}<b>{mine.length}</b></h3><Units ts={mine} /><p dir="auto">{now ? now.title : mine.length ? 'Nothing in progress' : 'No open tasks'}</p></div>
    })}</footer>}
    <div className="wctl" role="toolbar" aria-label="Wall display controls">
      <button type="button" onClick={fs}><I n="monitor" />{full ? 'Exit full screen' : 'Full screen'}</button>
      <button type="button" role="switch" aria-checked={hide} onClick={() => setHide(!hide)}><I n={hide ? 'eye' : 'eye-off'} />{hide ? 'Show client names' : 'Hide client names'}</button>
      <button type="button" onClick={() => pr.setMode(pr.dark ? 'light' : 'dark')}><I n={pr.dark ? 'sun' : 'moon'} />{pr.dark ? 'Light' : 'Dark'}</button>
      <button type="button" onClick={() => ws.go(homeRoute(ws.manager))}><I n="x" />Close</button></div>
  </div>
}
