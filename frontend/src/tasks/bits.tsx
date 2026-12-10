import { useState, type ReactNode } from 'react'
import { useWS } from '../state'
import { cx, count, DUES, open_, PRI, remain, sName, STATUS, tone, type TF } from '../lib/model'
import { dn, firstOfMonth, fmtDay, fmtLong, key, monthOf, MOL, WD, wd, weekend } from '../lib/time'
import type { Person, Priority, Status, Task } from '../types'
import { I } from '../ui/icons'
import { Many, MI, usePickers } from '../ui/layers'
import { Av, Avs, Btn, Clip, IBtn, PI, Pri, sCls, SI } from '../ui/parts'

/** Week starts on Sunday; Friday and Saturday are the weekend. */
export function CalendarPick({ value, onPick, need }: { value: string | null; onPick: (v: string | null) => void; need?: boolean }) {
  const { today } = useWS()
  const t = dn(today), base = value ? dn(value) : t
  const [m, setM] = useState(() => monthOf(base))
  const first = firstOfMonth(m), len = firstOfMonth(m + 1) - first, pad = wd(first), next = t + 7 - wd(t)
  return <>
    <div className="calq">{([['Today', t], ['Tomorrow', t + 1], ['Next Sunday', next]] as const).map(([n, v]) =>
      <button type="button" key={n} className={cx('chip', value === key(v) && 'on')} onClick={() => onPick(key(v))}>{n}</button>)}</div>
    <div className="calh"><IBtn icon="chevron-left" label="Previous month" onClick={() => setM(m - 1)} /><b aria-live="polite">{MOL[m % 12]} {Math.floor(m / 12)}</b>
      <IBtn icon="chevron-right" label="Next month" onClick={() => setM(m + 1)} /></div>
    <div className="cal">{WD.map((w, i) => <span key={w} className={cx('cw', i > 4 && 'we')}>{w.slice(0, 2)}</span>)}
      {Array.from({ length: pad }, (_, i) => <span key={'p' + i} />)}
      {Array.from({ length: len }, (_, i) => {
        const n = first + i
        return <button type="button" key={n} data-af={n === base ? '' : undefined} className={cx(value === key(n) && 'on', n === t && 'now', weekend(n) && 'we', n < t && 'past')}
          aria-label={fmtLong(key(n))} aria-pressed={value === key(n)} onClick={() => onPick(key(n))}>{i + 1}</button>
      })}</div>
    {value != null && !need && <><hr /><MI icon="calendar-off" onClick={() => onPick(null)}>No deadline</MI></>}
  </>
}

function PeoplePick({ value, extra, onChange, done }: { value: number[]; extra: Person[]; onChange: (v: number[]) => void; done: () => void }) {
  const { assignable, tasks, today } = useWS()
  const [q, setQ] = useState(''), [v, setV] = useState(value)
  const set = (next: number[]) => { setV(next); onChange(next) }
  const people: Person[] = [...assignable, ...extra.filter(p => !assignable.some(a => a.id === p.id))]
  const all = assignable.map(p => p.id), isAll = all.length > 0 && all.every(id => v.includes(id))
  const list = people.filter(p => p.name.toLowerCase().includes(q.toLowerCase()))
  return <>
    <div className="pksearch"><input id="pk-q" data-af="" type="search" placeholder="Find a person" aria-label="Find a person" value={q} onChange={e => setQ(e.target.value)} /></div>
    {!q && all.length > 1 && <><MI multi on={isAll} icon="users" onClick={() => set(isAll ? [] : [...new Set([...v, ...all])])}>Entire team</MI><hr /></>}
    {list.map(p => <MI key={p.id} multi on={v.includes(p.id)} icon={<Av p={p} s={26} />} onClick={() => set(v.includes(p.id) ? v.filter(x => x !== p.id) : [...v, p.id])}>
      <span className="two">{p.name}<small>{count(tasks.filter(t => t.assignees.some(a => a.id === p.id)), today).open} open</small></span></MI>)}
    {!list.length && <p className="popnote">{q ? `No one matches “${q}”.` : 'No active employees yet.'}</p>}
    <div className="popfoot"><Btn k="pri" sm onClick={done}>Done</Btn></div>
  </>
}

export function usePick() {
  const ws = useWS(), pk = usePickers()
  return {
    ...pk,
    status: (e: React.MouseEvent, v: Status | null, cb: (s: Status) => void) =>
      pk.one(e, 'Status', STATUS.map(s => [s.id, s.name, <SI id={s.id} />]), v, cb, { w: 190 }),
    pri: (e: React.MouseEvent, v: Priority | null, cb: (p: Priority) => void) =>
      pk.one(e, 'Priority', [...PRI].reverse().map(p => [p.id, p.name, <PI id={p.id} />]), v, cb, { w: 180 }),
    client: (e: React.MouseEvent, v: number | null, cb: (c: number | null) => void, none = true) =>
      pk.one<number | null>(e, 'Client', [...(none ? [[null, 'No client'] as [null, string]] : []), ...ws.clients.filter(c => !c.archived || c.id === v).map(c => [c.id, c.name] as [number, string])], v, cb, { w: 240 }),
    date: (e: React.MouseEvent, v: string | null, cb: (d: string | null) => void, o: { need?: boolean; title?: string } = {}) =>
      pk.pop(e, () => <CalendarPick value={v} need={o.need} onPick={d => { pk.closePop(); cb(d) }} />, { title: o.title ?? 'Deadline', w: 296, grid: true, multi: true, role: 'dialog' }),
    people: (e: React.MouseEvent, v: number[], extra: Person[], cb: (ids: number[]) => void) =>
      pk.pop(e, () => <PeoplePick value={v} extra={extra} onChange={cb} done={pk.closePop} />, { title: 'Assign to', w: 270, multi: true, role: 'dialog' }),
  }
}

export function StatusBtn({ t, bare }: { t: Task; bare?: boolean }) {
  const ws = useWS(), pick = usePick()
  if (!ws.canStatus(t)) return <span className={cx('st ro', 's-' + sCls(t.status), bare && 'bare')}><SI id={t.status} />{!bare && <span>{sName(t.status)}</span>}</span>
  return <button type="button" className={cx('st', 's-' + sCls(t.status), bare && 'bare')} aria-haspopup="menu" aria-label={`Status: ${sName(t.status)}. Change`}
    onClick={e => { e.stopPropagation(); pick.status(e, t.status, v => void ws.setStatus(t, v)) }}>
    <SI id={t.status} />{!bare && <><span>{sName(t.status)}</span><I n="chevron-down" s={14} /></>}</button>
}

export function Due({ t, both }: { t: Task; both?: boolean }) {
  const { today } = useWS(), tn = tone(t, today)
  return <span className={'due d-' + tn}>{tn === 'late' && <I n="circle-alert" s={15} />}{tn === 'today' && <I n="clock" s={15} />}
    {both && t.deadline != null && open_(t) && <span className="dt">{fmtDay(t.deadline)}</span>}<span className="rm">{remain(t, today)}</span></span>
}

export const clientName = (t: Task) => t.clientName ?? 'No client'

export function Row({ t, noClient, mine }: { t: Task; noClient?: boolean; mine?: boolean }) {
  const ws = useWS()
  return <div className={cx('row', 'tn-' + tone(t, ws.today))} onClick={() => ws.openTask(t.id)}>
    <Pri id={t.priority} bare />
    <div className="rt"><button type="button" className="tname" dir="auto" onClick={e => { e.stopPropagation(); ws.openTask(t.id) }}>{t.title}</button>
      <span className="rsub">{!noClient && <span>{clientName(t)}</span>}
        {(noClient || mine) && t.priority !== 'NORMAL' && <span className={'ptxt p-' + t.priority.toLowerCase()}>{PRI.find(p => p.id === t.priority)!.name}</span>}
        <Clip n={ws.filesOf(t.id).length} /></span></div>
    <div className="ra">{mine && t.assignees.length === 1 ? null : <Avs people={t.assignees} />}</div>
    <div className="rd"><Due t={t} both /></div>
    <div className="rs"><StatusBtn t={t} /></div></div>
}

export function Group({ name, n, tone: tn, children, open = true, id, extra }: { name: string; n: number; tone?: string; children: ReactNode; open?: boolean; id?: string; extra?: ReactNode }) {
  const [o, setO] = useState(open)
  return <section className="grp" id={id}><h3><button type="button" aria-expanded={o} onClick={() => setO(!o)}>
    <I n={o ? 'chevron-down' : 'chevron-right'} s={16} /><span className={tn ? 'g-' + tn : undefined}>{name}</span><b>{n}</b></button>{extra}</h3>{o && children}</section>
}

export function Card({ t }: { t: Task }) {
  const ws = useWS()
  return <>
    <div className="ct"><span>{clientName(t)}</span><StatusBtn t={t} bare /></div>
    <button type="button" className="tname" dir="auto" onClick={e => { e.stopPropagation(); ws.openTask(t.id) }}>{t.title}</button>
    <div className="cm"><Due t={t} />{t.priority !== 'NORMAL' && <Pri id={t.priority} />}</div>
    <div className="cf"><Avs people={t.assignees} s={24} /><Clip n={ws.filesOf(t.id).length} /></div>
  </>
}

export type FilterKey = 'client' | 'who' | 'status' | 'pri' | 'due'
export function Filters({ fkey, keys, base }: { fkey: string; keys: FilterKey[]; base?: Task[] }) {
  const ws = useWS(), pk = usePickers(), f = ws.filter(fkey)
  const set = (patch: Partial<TF>) => ws.setFilter(fkey, x => ({ ...x, ...patch, page: 0, sel: [] }))
  const scope = base ?? ws.tasks
  const people = ws.manager ? ws.team.filter(p => p.role === 'EMPLOYEE')
    : [...new Map(scope.flatMap(t => t.assignees).map(p => [p.id, p])).values()].sort((a, b) => a.name.localeCompare(b.name))
  const clientOpts: [number, string][] = [...ws.clients.filter(c => !c.archived).map(c => [c.id, c.name] as [number, string]),
    ...(scope.some(t => t.clientId == null) ? [[0, 'No client'] as [number, string]] : [])]
  const many = <T,>(k: 'client' | 'who' | 'status' | 'pri', label: string, opts: [T, string, ReactNode?][]) => {
    const v = f[k] as T[], text = v.length === 1 ? opts.find(o => o[0] === v[0])?.[1] ?? label : v.length ? `${label}: ${v.length}` : label
    return <button type="button" key={k} className={cx('fbtn', v.length && 'on')} aria-haspopup="menu"
      onClick={e => pk.pop(e, () => <Many opts={opts} value={v} onChange={next => set({ [k]: next })} />, { title: label, w: 230, multi: true })}>
      {text}<I n="chevron-down" s={14} /></button>
  }
  return <>
    {keys.includes('client') && many('client', 'Client', clientOpts)}
    {keys.includes('who') && many('who', 'Employee', people.map(p => [p.id, p.name, <Av p={p} s={22} />]))}
    {keys.includes('status') && many('status', 'Status', STATUS.map(s => [s.id, s.name, <SI id={s.id} />]))}
    {keys.includes('pri') && many('pri', 'Priority', [...PRI].reverse().map(p => [p.id, p.name, <PI id={p.id} />]))}
    {keys.includes('due') && <button type="button" className={cx('fbtn', f.due !== 'any' && 'on')} aria-haspopup="menu"
      onClick={e => pk.one(e, 'Deadline', DUES, f.due, v => set({ due: v }))}>{f.due === 'any' ? 'Deadline' : DUES.find(d => d[0] === f.due)![1]}<I n="chevron-down" s={14} /></button>}
    {(f.client.length + f.who.length + f.status.length + f.pri.length + (f.due !== 'any' ? 1 : 0) + (f.q ? 1 : 0)) > 0 &&
      <button type="button" className="fclear" onClick={() => set({ q: '', client: [], who: [], status: [], pri: [], due: 'any' })}>Clear filters</button>}
  </>
}

export const CreateBtn = ({ ctx, k = 'pri', label = 'Create task', className }: { ctx?: Parameters<ReturnType<typeof useWS>['newTask']>[0]; k?: string; label?: string; className?: string }) => {
  const ws = useWS()
  return ws.manager ? <Btn k={k} icon="plus" className={className} onClick={() => ws.newTask(ctx)}>{label}</Btn> : null
}

export const weekendNote = (d: string) => weekend(dn(d)) ? ' (weekend)' : ''
