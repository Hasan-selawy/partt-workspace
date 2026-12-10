import { useCallback, useEffect, useState } from 'react'
import { api, ApiError, message } from '../api'
import { useWS } from '../state'
import { applyF, blankT, byUrg, cx, open_, sName, tone } from '../lib/model'
import { dn, firstOfMonth, fmtDay, fmtLong, key, monthOf, MOL, pl, shift, TZ, WD, wd, weekend } from '../lib/time'
import type { CalendarEvent, EventKind, Task } from '../types'
import { I } from '../ui/icons'
import { Layer, phone, usePickers, useUI } from '../ui/layers'
import { Avs, Btn, Field, IBtn, PI, SI } from '../ui/parts'
import { CalendarPick, clientName, Filters, weekendNote } from '../tasks/bits'
import { Drag, DragArea, Drop, type Payload } from '../tasks/drag'

const KINDS: [EventKind, string][] = [['MEETING', 'Meeting'], ['EVENT', 'Event'], ['REMINDER', 'Reminder'], ['OTHER', 'Other']]
const kindName = (k: EventKind) => KINDS.find(x => x[0] === k)![1]
const dayOf = (stamp: string) => stamp.slice(0, 10)
const timeOf = (stamp: string) => stamp.slice(11, 16)
const onDay = (e: CalendarEvent, k: string) => e.startsAt < shift(k, 1) + 'T00:00' && e.endsAt > k + 'T00:00'
export function evTime(e: CalendarEvent) {
  const a = dayOf(e.startsAt), b = dayOf(e.endsAt)
  return a === b ? `${timeOf(e.startsAt)} to ${timeOf(e.endsAt)}` : `${fmtDay(a)} ${timeOf(e.startsAt)} to ${fmtDay(b)} ${timeOf(e.endsAt)}`
}
const canEv = (e: CalendarEvent, ws: ReturnType<typeof useWS>) => e.creatorId === ws.user.id || ws.admin

function EventForm({ ev, day, onSaved }: { ev?: CalendarEvent; day: string; onSaved: (e: CalendarEvent | null, msg: string) => void }) {
  const ui = useUI(), pk = usePickers()
  const [d, setD] = useState({ title: ev?.title ?? '', kind: ev?.kind ?? 'MEETING' as EventKind, startDay: ev ? dayOf(ev.startsAt) : day, start: ev ? timeOf(ev.startsAt) : '09:00',
    endDay: ev ? dayOf(ev.endsAt) : day, end: ev ? timeOf(ev.endsAt) : '10:00', location: ev?.location ?? '', notes: ev?.notes ?? '' })
  const [err, setErr] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false)
  const s = (patch: Partial<typeof d>) => { setD(x => ({ ...x, ...patch })); setErr({}) }
  const pickDay = (e: React.MouseEvent, k: 'startDay' | 'endDay') => pk.pop(e, () => <CalendarPick need value={d[k]} onPick={v => {
    pk.closePop(); if (!v) return
    if (k === 'startDay') s({ startDay: v, endDay: d.endDay < v || d.endDay === d.startDay ? v : d.endDay }); else s({ endDay: v })
  }} />, { title: 'Date', w: 296, grid: true, multi: true, role: 'dialog' })
  const save = async () => {
    const x: Record<string, string> = {}, startsAt = `${d.startDay}T${d.start || '00:00'}`, endsAt = `${d.endDay}T${d.end || '00:00'}`
    if (!d.title.trim()) x.title = 'Give the event a title'
    if (endsAt <= startsAt) x.end = 'Must be after the start'
    setErr(x)
    if (Object.keys(x).length) return
    setBusy(true)
    try {
      const saved = await api<CalendarEvent>(ev ? '/calendar/' + ev.id : '/calendar', { method: ev ? 'PUT' : 'POST',
        body: JSON.stringify({ title: d.title.trim(), kind: d.kind, startsAt, endsAt, location: d.location, notes: d.notes, version: ev?.version }) })
      ui.closeModal(); onSaved(saved, ev ? 'Event saved' : `Event added on ${fmtDay(d.startDay)}`)
    } catch (error) { ui.toast(message(error), { bad: true }); if (error instanceof ApiError && error.status === 409) { ui.closeModal(); onSaved(null, '') } }
    finally { setBusy(false) }
  }
  const remove = () => ui.confirm({ title: 'Delete this event?', text: 'It is removed from the team calendar for everyone.', label: 'Delete event', run: async () => {
    try { await api(`/calendar/${ev!.id}?version=${ev!.version}`, { method: 'DELETE' }); ui.closeModal(); onSaved(null, 'Event deleted') }
    catch (error) { ui.toast(message(error), { bad: true }); onSaved(null, '') }
  } })
  const dateBtn = (k: 'startDay' | 'endDay', id: string) => <button type="button" id={id} className="sel" aria-haspopup="dialog" onClick={e => pickDay(e, k)}>
    <span className="ic"><I n="calendar" s={16} />{fmtDay(d[k])}{weekendNote(d[k])}</span><I n="chevron-down" s={16} /></button>
  return <Layer title={ev ? 'Edit event' : 'New event'} wide onClose={ui.closeModal} foot={<>{ev && <Btn k="dtext" icon="trash-2" onClick={remove}>Delete</Btn>}<span className="sp" />
    <Btn onClick={ui.closeModal}>Cancel</Btn><Btn k="pri" id="v-save" disabled={busy} onClick={() => void save()}>{ev ? 'Save changes' : 'Add event'}</Btn></>}>
    <form onSubmit={e => { e.preventDefault(); void save() }}>
      <Field label="Title" id="v-title" err={err.title}><input id="v-title" data-af="" dir="auto" autoComplete="off" maxLength={160} placeholder="Client meeting, shoot, review" value={d.title} onChange={e => s({ title: e.target.value })} /></Field>
      <div className="field"><span className="lab" id="v-kind">Type</span><div className="pris" role="radiogroup" aria-labelledby="v-kind">{KINDS.map(([k, n]) =>
        <button type="button" key={k} role="radio" aria-checked={d.kind === k} className={cx(d.kind === k && 'on')} onClick={() => s({ kind: k })}>{n}</button>)}</div></div>
      <div className="f2 keep"><Field label="Starts" id="v-sday">{dateBtn('startDay', 'v-sday')}</Field><Field label="Start time" id="v-start"><input id="v-start" type="time" step={900} value={d.start} onChange={e => s({ start: e.target.value })} /></Field></div>
      <div className="f2 keep"><Field label="Ends" id="v-eday">{dateBtn('endDay', 'v-eday')}</Field><Field label="End time" id="v-end" err={err.end}><input id="v-end" type="time" step={900} value={d.end} onChange={e => s({ end: e.target.value })} /></Field></div>
      <Field label="Location" id="v-loc" opt><input id="v-loc" maxLength={250} value={d.location} onChange={e => s({ location: e.target.value })} /></Field>
      <Field label="Notes" id="v-note" opt><textarea id="v-note" rows={3} dir="auto" maxLength={4000} value={d.notes} onChange={e => s({ notes: e.target.value })} /></Field>
      <button type="submit" className="sr" tabIndex={-1} aria-hidden="true">Save</button></form></Layer>
}

function EventView({ e }: { e: CalendarEvent }) {
  const ui = useUI()
  return <Layer title={e.title} head={<h2 className="plainh">{e.title}</h2>} onClose={ui.closeModal} foot={<Btn k="pri" onClick={ui.closeModal}>Close</Btn>}>
    <dl className="info"><div><dt>When</dt><dd>{fmtDay(dayOf(e.startsAt))}, {evTime(e)}</dd></div><div><dt>Type</dt><dd>{kindName(e.kind)}</dd></div>
      {e.location && <div><dt>Location</dt><dd>{e.location}</dd></div>}<div><dt>Organizer</dt><dd>{e.creatorName}</dd></div></dl>
    {e.notes && <p className="cnote" style={{ marginTop: 14 }} dir="auto">{e.notes}</p>}
    <p className="hint" style={{ marginTop: 14 }}>Only {e.creatorName} or an administrator can change this event.</p></Layer>
}

export function CalendarPage() {
  const ws = useWS(), ui = useUI(), T = dn(ws.today)
  const [m, setM] = useState(() => monthOf(T)), [day, setDay] = useState(T), [showDone, setShowDone] = useState(false)
  const [events, setEvents] = useState<CalendarEvent[]>([]), [error, setError] = useState(''), [rev, setRev] = useState(0)
  const f = ws.filter('cal'), first = firstOfMonth(m), len = firstOfMonth(m + 1) - first, a = first - wd(first), weeks = Math.ceil((first + len - a) / 7)
  const load = useCallback(async () => {
    try {
      const months = [m - 1, m, m + 1].map(x => key(firstOfMonth(x)))
      const lists = await Promise.all(months.map(x => api<CalendarEvent[]>('/calendar?month=' + x)))
      setEvents([...new Map(lists.flat().map(e => [e.id, e])).values()]); setError('')
    } catch (problem) { setError(message(problem)) }
  }, [m])
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 60_000)
    window.addEventListener('focus', load)
    return () => { clearInterval(timer); window.removeEventListener('focus', load) }
  }, [load, rev])
  const saved = (e: CalendarEvent | null, msg: string) => { if (e) { setDay(dn(dayOf(e.startsAt))); setM(monthOf(dn(dayOf(e.startsAt)))) } if (msg) ui.toast(msg); setRev(r => r + 1) }
  const newEvent = (d: number) => ui.modal(<EventForm day={key(d)} onSaved={saved} />)
  const viewEvent = (e: CalendarEvent) => ui.modal(canEv(e, ws) ? <EventForm ev={e} day={dayOf(e.startsAt)} onSaved={saved} /> : <EventView e={e} />)
  const ts = applyF(ws.tasks, { ...blankT(), ...f, scope: 'all' }, ws.today).filter(t => showDone || open_(t))
  const tOn = (n: number) => ts.filter(t => t.deadline === key(n)).sort(byUrg)
  const eOn = (n: number) => events.filter(e => onDay(e, key(n))).sort((x, y) => x.startsAt.localeCompare(y.startsAt))
  const none = ts.filter(t => t.deadline == null && open_(t)).sort(byUrg)
  const pick = (n: number) => { setDay(n); setM(monthOf(n)) }
  const mv = (k: number) => { const next = m + k; setM(next); setDay(monthOf(T) === next ? T : firstOfMonth(next)) }
  const keyNav = (e: React.KeyboardEvent) => {
    const k = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[e.key]
    if (!k || !(e.target as HTMLElement).classList.contains('cdn')) return
    e.preventDefault(); const n = day + k; pick(n)
    setTimeout(() => document.getElementById('cd-' + n)?.focus(), 20)
  }
  const drop = async (p: Payload, target: string) => {
    const to = target === 'none' ? null : target
    if (p.kind === 'event') {
      const e = p.event
      if (!to) { ui.toast('An event needs a date', { bad: true }); return }
      const delta = dn(to) - dn(dayOf(e.startsAt))
      if (!delta || !canEv(e, ws)) return
      const moved = (stamp: string) => shift(dayOf(stamp), delta) + stamp.slice(10, 16)
      try {
        await api('/calendar/' + e.id, { method: 'PUT', body: JSON.stringify({ title: e.title, kind: e.kind, startsAt: moved(e.startsAt), endsAt: moved(e.endsAt), location: e.location, notes: e.notes, version: e.version }) })
        setDay(dn(to)); ui.toast(`Event moved to ${fmtDay(to)}`)
      } catch (problem) { ui.toast(message(problem), { bad: true }) }
      setRev(r => r + 1)
      return
    }
    const t = p.task
    if (t.deadline === to) return
    if (!ws.canDeadline(t)) { ui.toast('Only a manager can move this deadline', { bad: true }); return }
    const done = await ws.update(t, { deadline: to }, { msg: to ? `Deadline moved to ${fmtDay(to)}` : 'Deadline removed', undo: true })
    if (done && to) setDay(dn(to))
  }
  const dt = tOn(day), de = eOn(day), tz = TZ.split('/').pop()
  const taskChip = (t: Task, cls: string, child: React.ReactNode, where: string) => <Drag key={t.id} id={where + t.id} payload={{ kind: 'task', task: t }} label={t.title}
    disabled={!ws.canDeadline(t)} className="dragw"><button type="button" className={cls} title={`${t.title}, ${clientName(t)}`} onClick={e => { e.stopPropagation(); ws.openTask(t.id) }}>{child}</button></Drag>
  return <DragArea onDrop={drop}><div className="page wide calpg">
    <div className="tools"><Filters fkey="cal" keys={ws.manager ? ['client', 'who'] : ['client']} />
      <button type="button" className={cx('fbtn', showDone && 'on')} aria-pressed={showDone} onClick={() => setShowDone(!showDone)}><I n="circle-check" s={15} />{showDone ? 'Completed shown' : 'Show completed'}</button></div>
    {error && <p className="note late" role="alert"><I n="triangle-alert" s={17} />Events didn’t load: {error} <button type="button" className="lnk" onClick={() => void load()}>Try again</button></p>}
    <div className="calg"><section className="calm" aria-label="Month"><header><h2 aria-live="polite">{MOL[m % 12]} {Math.floor(m / 12)}</h2>
      <IBtn icon="chevron-left" label="Previous month" onClick={() => mv(-1)} /><Btn onClick={() => pick(T)}>Today</Btn><IBtn icon="chevron-right" label="Next month" onClick={() => mv(1)} /></header>
      <div className="cwd" aria-hidden="true">{WD.map((w, i) => <span key={w} className={i > 4 ? 'we' : undefined}>{w}</span>)}</div>
      <div className="cgrid" style={{ '--w': weeks } as React.CSSProperties} onKeyDown={keyNav}>{Array.from({ length: weeks * 7 }, (_, i) => {
        const n = a + i, E = eOn(n), L = tOn(n), total = E.length + L.length, cut = total > 3 ? 2 : 3
        const items: React.ReactNode[] = [...E.map(e => <Drag key={'e' + e.id} id={`e${e.id}-${n}`} payload={{ kind: 'event', event: e }} label={e.title} disabled={!canEv(e, ws)} className="dragw">
          <button type="button" className="cev" title={`${evTime(e)}, ${e.title}`} onClick={x => { x.stopPropagation(); viewEvent(e) }}>{dayOf(e.startsAt) === key(n) && <b>{timeOf(e.startsAt)}</b>}<span>{e.title}</span></button></Drag>),
          ...L.map(t => taskChip(t, 'ctk k-' + tone(t, ws.today), <>{t.priority === 'URGENT' && open_(t) && <PI id="URGENT" s={13} />}{!open_(t) && <I n="check" s={13} />}<span>{t.title}</span></>, 'g'))]
        return <Drop key={n} id={key(n)} className={cx('cc1', monthOf(n) !== m && 'out', weekend(n) && 'we', n === T && 'now', n === day && 'on')} onClick={() => pick(n)}>
          <button type="button" id={'cd-' + n} className="cdn" tabIndex={n === day ? 0 : -1} aria-pressed={n === day} aria-label={`${fmtLong(key(n))}, ${pl(L.length, 'task')}, ${pl(E.length, 'event')}`}>{new Date(n * 864e5).getUTCDate()}</button>
          <div className="cch">{items.slice(0, cut)}{total > cut && <button type="button" className="cmo" onClick={x => { x.stopPropagation(); pick(n) }}>{total - cut} more</button>}</div>
          <span className="cdots" aria-hidden="true">{[...E.map(() => 'e'), ...L.map(t => tone(t, ws.today))].slice(0, 4).map((c, j) => <i key={j} className={c} />)}</span></Drop>
      })}</div></section>
      <aside className="cals"><section><header><div><h2>{day === T ? 'Today, ' : ''}{fmtDay(key(day))}</h2><p className="hint">{weekend(day) ? 'Weekend. ' : ''}{tz} time</p></div>
        <Btn k="pri" icon="plus" onClick={() => newEvent(day)}>New event</Btn></header>
        {de.length > 0 && <><h3>Events</h3><ul>{de.map(e => <li key={e.id}><Drag id={'a' + e.id} payload={{ kind: 'event', event: e }} label={e.title} disabled={!canEv(e, ws)} className="dragw">
          <button type="button" className="cag ev" onClick={() => viewEvent(e)}><b dir="auto">{e.title}</b><small className="ic">{kindName(e.kind)}, {evTime(e)}</small>
            {e.location && <small className="ic"><I n="map-pin" s={13} />{e.location}</small>}<small>Organized by {e.creatorName}</small></button></Drag></li>)}</ul></>}
        {dt.length > 0 && <><h3>Tasks due</h3><ul>{dt.map(t => <li key={t.id}>{taskChip(t, 'cag k-' + tone(t, ws.today), <><b dir="auto">{t.title}</b>
          <small className="ic"><SI id={t.status} s={14} />{sName(t.status)}, {clientName(t)}</small><Avs people={t.assignees} s={24} max={5} /></>, 'a')}</li>)}</ul></>}
        {!de.length && !dt.length && <p className="cnone">Nothing on this day.</p>}
        {ws.manager && <Btn sm icon="plus" onClick={() => ws.newTask({ deadline: key(day) })}>Task due this day</Btn>}</section>
        <Drop as="section" id="none" className=""><h2>No deadline</h2><p className="hint">{ws.user.role !== 'EMPLOYEE' || ws.user.editDeadlines ? phone() ? 'Tasks without a date.'
          : 'Drag a task onto a date to schedule it, or drop one here to clear its deadline.' : 'Tasks without a date.'}</p>
          {none.length ? <ul>{none.map(t => <li key={t.id}>{taskChip(t, 'cag', <><b dir="auto">{t.title}</b><small>{clientName(t)}</small></>, 'n')}</li>)}</ul>
            : <p className="cnone">Every task has a deadline.</p>}</Drop></aside></div></div></DragArea>
}
