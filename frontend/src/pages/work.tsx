import { useState } from 'react'
import { useWS, type FormCtx } from '../state'
import { applyF, byUrg, count, cx, left, loadWord, nF, open_, pN, remain, STATUS, tone, cleared, type TF } from '../lib/model'
import { dn, fmtDay, fmtLong, greet, key, MO, pl, WD, wd, weekend } from '../lib/time'
import type { Status, Task } from '../types'
import { I, type IconName } from '../ui/icons'
import { phone, useUI, useWidth } from '../ui/layers'
import { Av, Avs, Bar, Btn, Clip, Empty, IBtn, PI, Pri, Search, Seg, SI } from '../ui/parts'
import { Card, clientName, CreateBtn, Due, Filters, Group, Row, StatusBtn, usePick, type FilterKey } from '../tasks/bits'
import { Drag, DragArea, Drop } from '../tasks/drag'
import { useTaskActions } from '../tasks/panel'

const first = (name: string) => name.split(' ')[0]
const short = (t: Task) => t.clientName ?? 'No client'

function Strip({ sel, onSel }: { sel: string | null; onSel: (v: string | null) => void }) {
  const ws = useWS(), ts = ws.tasks.filter(open_), t = dn(ws.today)
  const cols: [string, string, string, (x: Task) => boolean, boolean?][] = [['late', 'Overdue', '', x => left(x, ws.today)! < 0],
    ...Array.from({ length: 8 }, (_, i) => ['d' + i, i === 0 ? 'Today' : WD[wd(t + i)], `${new Date((t + i) * 864e5).getUTCDate()} ${MO[new Date((t + i) * 864e5).getUTCMonth()]}`,
      (x: Task) => left(x, ws.today) === i, weekend(t + i)] as [string, string, string, (x: Task) => boolean, boolean])]
  const max = Math.max(3, ...cols.map(c => ts.filter(x => x.deadline != null && c[3](x)).length))
  return <section className="strip" aria-label="Deadlines, overdue through the next seven days"><div className="sth"><h2>Deadlines</h2>
    <p className="lgd"><span><i className="u late" />Overdue</span><span><i className="u today" />Due today</span><span><i className="u" />Coming up</span><span><PI id="URGENT" s={14} />Urgent</span></p></div>
    <div className="cols" style={{ '--max': max } as React.CSSProperties}>{cols.map(([id, n, d, fn, we]) => {
      const l = ts.filter(x => x.deadline != null && fn(x)).sort(byUrg)
      return <div key={id} className={cx('col', id, we && 'we', sel === id && 'on')}>
        <div className="stack">{l.map(x => <button type="button" key={x.id} className={cx('unit', id === 'late' ? 'late' : id === 'd0' ? 'today' : '')}
          title={`${x.title}, ${short(x)}, ${x.assignees.map(p => p.name).join(', ') || 'Unassigned'}`} aria-label={`${x.title}, ${remain(x, ws.today)}`} onClick={() => ws.openTask(x.id)}>
          {x.priority === 'URGENT' && <PI id="URGENT" s={14} />}<span>{short(x)}</span></button>)}</div>
        <button type="button" className="cl" disabled={!l.length} aria-pressed={sel === id} aria-label={`Show ${n} ${d}, ${pl(l.length, 'task')}`} onClick={() => onSel(sel === id ? null : id)}>
          <strong>{l.length}</strong><span>{n}</span><small>{d || 'tasks'}</small></button></div>
    })}</div></section>
}

function Attention({ sel, onSel }: { sel: string | null; onSel: (v: string | null) => void }) {
  const ws = useWS(), ts = ws.tasks.filter(open_).sort(byUrg), l = (t: Task) => left(t, ws.today)
  const used = new Set<number>(), take = (fn: (t: Task) => boolean) => ts.filter(t => !used.has(t.id) && fn(t)).map(t => (used.add(t.id), t))
  const groups: [string, Task[], string][] = sel ? [[sel === 'late' ? 'Overdue' : sel === 'd0' ? 'Due today' : 'Due ' + fmtLong(key(dn(ws.today) + Number(sel.slice(1)))),
    ts.filter(t => t.deadline != null && (sel === 'late' ? l(t)! < 0 : l(t) === Number(sel.slice(1)))), sel === 'late' ? 'late' : sel === 'd0' ? 'today' : '']]
    : [['Overdue', take(t => t.deadline != null && l(t)! < 0), 'late'], ['Due today', take(t => l(t) === 0), 'today'], ['Urgent', take(t => t.priority === 'URGENT'), 'late'],
      ['Due tomorrow', take(t => l(t) === 1), ''], ['Within 7 days', take(t => t.deadline != null && l(t)! > 1 && l(t)! <= 7), '']]
  const any = groups.some(g => g[1].length)
  return <section className="sec att"><div className="sech"><h2>Needs attention</h2>{sel && <Btn sm icon="x" onClick={() => onSel(null)}>Show all</Btn>}</div>
    {any ? groups.filter(g => g[1].length).map(([n, list, tn]) => <Group key={n} name={n} n={list.length} tone={tn}><div className="rows">{list.map(t => <Row key={t.id} t={t} />)}</div></Group>)
      : <Empty sm title="Nothing needs attention" text="No overdue, urgent or upcoming deadlines in the next seven days." />}</section>
}

export const Units = ({ ts }: { ts: Task[] }) => {
  const { today } = useWS(), o = ts.filter(open_).sort(byUrg)
  return <span className="units" aria-label={pl(o.length, 'active task')}>{o.map(t => <i key={t.id} className={'u ' + (tone(t, today) === 'late' ? 'late' : tone(t, today) === 'today' ? 'today' : '')} />)}</span>
}

function TeamLoad() {
  const ws = useWS()
  // Employees who see every task have no team list, so take the people from the tasks themselves.
  const people = ws.manager ? ws.assignable : [...new Map(ws.tasks.flatMap(t => t.assignees).map(p => [p.id, p])).values()]
  const l = people.map(p => { const ts = ws.tasks.filter(t => t.assignees.some(a => a.id === p.id)); return { p, ts, k: count(ts, ws.today) } })
    .sort((a, b) => b.k.open - a.k.open)
  return <section className="sec"><div className="sech"><h2>Team workload</h2><p className="hint">One block is one active task</p></div>
    {l.length ? <div className="tl">{l.map(({ p, ts, k }) => <a key={p.id} className="tlr" href={ws.manager ? '#person-' + p.id : undefined}><Av p={p} s={32} />
      <div className="tln"><b>{p.name}</b><small>{k.next ? 'Next: ' + (left(k.next, ws.today) === 0 ? 'today' : fmtDay(k.next.deadline!)) : 'No upcoming deadline'}</small></div>
      <div className="tlb"><Units ts={ts} /><small>{loadWord(k.open)}</small></div>
      <dl><div><dt>Active</dt><dd>{k.open}</dd></div><div><dt>Done</dt><dd>{k.done}</dd></div><div className={k.late ? 'bad' : undefined}><dt>Overdue</dt><dd>{k.late}</dd></div></dl></a>)}</div>
      : <Empty sm title="No employees yet" text="Add employees in Team to start assigning work." />}</section>
}

function ClientProg() {
  const ws = useWS(), l = ws.clients.filter(c => !c.archived).map(c => ({ c, k: count(ws.tasks.filter(t => t.clientId === c.id), ws.today) }))
  return <section className="sec"><div className="sech"><h2>Client progress</h2>{ws.seeAll && <a className="more" href="#clients">All clients</a>}</div>
    <div className="cpl">{l.map(({ c, k }) => <a key={c.id} className="cpr" href={ws.seeAll ? '#client-' + c.id : undefined}><b>{c.name}</b><span className="cpn">{k.done} of {k.all} done, {k.open} left</span>
      <Bar v={k.all ? k.done / k.all * 100 : 0} label={c.name + ' progress'} />
      <span className={cx('cpd', k.late && 'bad')}>{k.late ? pl(k.late, 'overdue', 'overdue') : k.next ? (left(k.next, ws.today) === 0 ? 'Due today' : 'Next ' + fmtDay(k.next.deadline!)) : 'No deadline'}</span></a>)}</div></section>
}

export function Dashboard() {
  const ws = useWS(), k = count(ws.tasks, ws.today), cl = new Set(ws.tasks.filter(open_).map(t => t.clientId ?? 0)).size, [sel, setSel] = useState<string | null>(null)
  const st: [string, number, Partial<TF>, IconName, string][] = [['Open', k.open, {}, 'list-checks', 'first'], ['In progress', k.prog, { status: ['IN_PROGRESS'] }, 'circle-dot-dashed', ''],
    ['Overdue', k.late, { due: 'late' }, 'clock', k.late ? 'warn' : ''], ['Due today', k.today, { due: 'today' }, 'calendar', k.today ? 'soon' : ''],
    ['Urgent', k.urgent, { pri: ['URGENT'] }, 'circle-alert', k.urgent ? 'warn' : ''], ['Completed', k.done, { scope: 'done', dir: -1 }, 'circle-check', ''], ['Total', k.all, { scope: 'all' }, 'list', '']]
  return <div className="page dash"><div className="hero"><div><h1>{greet()}, {first(ws.user.name)}</h1><p>{fmtLong(ws.today)}. {k.open ? <>{pl(k.open, 'open task')} across {pl(cl, 'client')}
    {k.late || k.today ? <>: <b>{k.late} overdue</b> and <b>{k.today} due today</b></> : ', nothing overdue'}.</> : 'No open tasks yet.'}</p></div>
    <div className="brow"><Btn icon="monitor" onClick={() => ws.go('wall')}>Wall display</Btn><CreateBtn /></div></div>
    {k.all === 0 ? (ws.manager ? <Empty title="No tasks yet" text="Create the first task, or bring in the team’s spreadsheet. Deadlines and workload appear here as soon as there is something to track.">
      <div className="brow"><CreateBtn /><Btn icon="import" onClick={() => ws.go('setup-import')}>Import from Google Sheets</Btn></div></Empty>
      : <Empty title="No tasks yet" text="Your deadlines and progress appear here as soon as someone assigns you a task." />) : <>
      <nav className="stats" aria-label="Overview">{st.map(([n, v, f, ic, c]) => <button type="button" key={n} className={c} onClick={() => ws.openTasks(f)}><span><I n={ic} s={17} />{n}</span><strong>{v}</strong></button>)}</nav>
      <Strip sel={sel} onSel={setSel} /><div className="duo"><Attention sel={sel} onSel={setSel} /><div className="side">{ws.seeAll && <TeamLoad />}<ClientProg /></div></div></>}</div>
}

export function MyTasks() {
  const ws = useWS(), all = ws.tasks.filter(t => t.assignees.some(p => p.id === ws.user.id)), f = ws.filter('mine'), l = applyF(all, f, ws.today), o = l.filter(open_).sort(byUrg), k = count(all, ws.today)
  const lf = (t: Task) => left(t, ws.today)
  const score = (t: Task) => (t.deadline == null ? 40 : lf(t)! * 3) - pN(t.priority) * 4 + (t.status === 'WAITING' ? 100 : t.status === 'TO_DISCUSS' ? 6 : 0)
  const next = [...all.filter(open_)].sort((a, b) => score(a) - score(b))[0]
  const groups: [string, Task[], string?][] = [['Overdue', o.filter(t => lf(t) != null && lf(t)! < 0), 'late'], ['Due today', o.filter(t => lf(t) === 0), 'today'],
    ['Due tomorrow', o.filter(t => lf(t) === 1)], ['Upcoming', o.filter(t => lf(t) != null && lf(t)! > 1)], ['No deadline', o.filter(t => t.deadline == null)]]
  const done = l.filter(t => !open_(t)).sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
  return <div className="page mine"><div className="hero"><div><h1>{greet()}, {first(ws.user.name)}</h1><p>{fmtLong(ws.today)}. {k.open ? <>You have {pl(k.open, 'open task')}
    {k.late ? <>, <b>{k.late} overdue</b></> : ''}{k.today ? <>, <b>{k.today} due today</b></> : ''}.</> : 'You have no open tasks.'}</p></div></div>
    {!all.length ? <Empty title="You’re all clear" text="Tasks appear here as soon as someone assigns one to you." /> : <>
      {next && !nF(f) && <section className={cx('next', 'nx-' + tone(next, ws.today))}><div className="nxm"><h2>Start with this</h2>
        <button type="button" className="nxt" dir="auto" onClick={() => ws.openTask(next.id)}>{next.title}</button>
        <p><span>{clientName(next)}</span><Pri id={next.priority} /><Due t={next} both /><Clip n={ws.filesOf(next.id).length} /></p></div>
        <div className="nxa">{next.status === 'TODO' ? <Btn k="inv" onClick={() => void ws.setStatus(next, 'IN_PROGRESS')}>Start task</Btn>
          : <Btn k="inv" icon="check" onClick={() => void ws.setStatus(next, 'DONE')}>Mark as done</Btn>}<Btn k="ghosti" onClick={() => ws.openTask(next.id)}>Open</Btn></div></section>}
      <div className="tools"><Filters fkey="mine" keys={['client', 'status', 'pri', 'due']} /></div>
      {groups.filter(g => g[1].length).map(([n, ts, tn]) => <Group key={n} name={n} n={ts.length} tone={tn}><div className="rows">{ts.map(t => <Row key={t.id} t={t} mine />)}</div></Group>)}
      {done.length > 0 && <Group key={'done' + f.status.includes('DONE')} name="Completed" n={done.length} open={f.status.includes('DONE')}><div className="rows">{done.map(t => <Row key={t.id} t={t} mine />)}</div></Group>}
      {!l.length && <Empty sm title="No tasks match these filters"><Btn onClick={() => ws.setFilter('mine', cleared)}>Clear filters</Btn></Empty>}</>}</div>
}

const COLS: [string, string][] = [['title', 'Task'], ['client', 'Client'], ['who', 'Assigned to'], ['status', 'Status'], ['pri', 'Priority'], ['due', 'Deadline'], ['left', 'Remaining']]
const sorter: Record<string, (a: Task, b: Task) => number> = {
  title: (a, b) => a.title.localeCompare(b.title), client: (a, b) => short(a).localeCompare(short(b)),
  who: (a, b) => (a.assignees[0]?.name ?? '~').localeCompare(b.assignees[0]?.name ?? '~'),
  status: (a, b) => STATUS.findIndex(s => s.id === a.status) - STATUS.findIndex(s => s.id === b.status), pri: (a, b) => pN(b.priority) - pN(a.priority) || byUrg(a, b),
  due: byUrg, left: byUrg,
}

function TaskTable({ ts, fkey, hideClient }: { ts: Task[]; fkey: string; hideClient?: boolean }) {
  const ws = useWS(), pick = usePick(), acts = useTaskActions(), width = useWidth(), f = ws.filter(fkey)
  const on = (id: number) => f.sel.includes(id), can = ws.manager, mid = width < 1180
  const tog = (ids: number[]) => ws.setFilter(fkey, x => { const a = ids.every(id => x.sel.includes(id)); return { ...x, sel: a ? x.sel.filter(id => !ids.includes(id)) : [...new Set([...x.sel, ...ids])] } })
  const cols = COLS.filter(c => !(hideClient && c[0] === 'client') && !(mid && c[0] === 'due')).map(c => mid && c[0] === 'left' ? ['due', 'Deadline'] : c)
  if (width < 900) return <div className="rows">{ts.map(t => <Row key={t.id} t={t} noClient={hideClient} />)}</div>
  const ids = ts.map(t => t.id), all = ids.length > 0 && ids.every(on)
  const sortBy = (k: string) => ws.setFilter(fkey, x => x.sort === k ? { ...x, dir: (x.dir * -1) as 1 | -1 } : { ...x, sort: k, dir: 1 })
  const menu = (e: React.MouseEvent, t: Task) => pick.menu(e, [{ icon: 'panel-left', name: 'Open', run: () => ws.openTask(t.id) },
    ws.manager && { icon: 'pencil', name: 'Edit task', run: () => ws.editTask(t) }, ws.manager && { icon: 'copy', name: 'Duplicate', run: () => void acts.duplicate(t) },
    ws.canStatus(t) && open_(t) && { icon: 'circle-check', name: 'Mark as done', run: () => void ws.setStatus(t, 'DONE') },
    ws.manager && '-', ws.manager && { icon: 'trash-2', name: 'Delete', danger: true, run: () => acts.askDelete([t.id]) }])
  return <div className="tw"><table className={cx('tt fix', hideClient && 'nc', mid && 'mid')}><thead><tr>
    {can && <th className="ck"><button type="button" role="checkbox" aria-checked={all} aria-label="Select all" className={cx('cb', all && 'on')} onClick={() => tog(ids)}>{all && <I n="check" s={13} />}</button></th>}
    {cols.map(([k, n]) => <th key={k} className={'k-' + k} aria-sort={f.sort === k ? (f.dir > 0 ? 'ascending' : 'descending') : undefined}>
      <button type="button" onClick={() => sortBy(k)}>{n}{f.sort === k && <I n={f.dir > 0 ? 'arrow-up' : 'arrow-down'} s={13} />}</button></th>)}
    <th className="k-clip"><span className="sr">Attachments</span><I n="paperclip" s={14} /></th><th className="k-act"><span className="sr">Actions</span></th></tr></thead>
    <tbody>{ts.map(t => <tr key={t.id} className={cx('tn-' + tone(t, ws.today), on(t.id) && 'picked')} onClick={() => ws.openTask(t.id)}>
      {can && <td className="ck" onClick={e => e.stopPropagation()}><button type="button" role="checkbox" aria-checked={on(t.id)} aria-label={'Select ' + t.title} className={cx('cb', on(t.id) && 'on')} onClick={() => tog([t.id])}>{on(t.id) && <I n="check" s={13} />}</button></td>}
      <td className="k-title"><button type="button" className="tname" dir="auto" onClick={e => { e.stopPropagation(); ws.openTask(t.id) }}>{t.title}</button></td>
      {!hideClient && <td className="k-client">{t.clientName ?? <span className="mut">No client</span>}</td>}
      <td><Avs people={t.assignees} s={26} /></td><td><StatusBtn t={t} /></td><td><Pri id={t.priority} /></td>
      {!mid && <td className="nw">{t.deadline == null ? <span className="mut">None</span> : fmtDay(t.deadline)}</td>}
      <td className={cx('nw', mid && 'dstk')}><Due t={t} both={mid} /></td><td className="num k-clip">{ws.filesOf(t.id).length || ''}</td>
      <td className="k-act" onClick={e => e.stopPropagation()}><IBtn icon="ellipsis" label="Task actions" onClick={e => menu(e, t)} /></td></tr>)}</tbody></table></div>
}

function groupT(ts: Task[], g: TF['group'], ws: ReturnType<typeof useWS>): [string, string, Task[], string?][] {
  const by = (keys: (string | number)[], name: (k: string | number) => string, fn: (t: Task, k: string | number) => boolean) =>
    keys.map(k => [String(k), name(k), ts.filter(t => fn(t, k))] as [string, string, Task[]]).filter(x => x[2].length)
  if (g === 'who') {
    const people = [...new Map(ts.flatMap(t => t.assignees).map(p => [p.id, p])).values()].sort((a, b) => a.name.localeCompare(b.name))
    return [...by(people.map(p => p.id), k => people.find(p => p.id === k)!.name, (t, k) => t.assignees.some(p => p.id === k)), ...by(['none'], () => 'Unassigned', t => !t.assignees.length)]
  }
  if (g === 'client') return by([...ws.clients.map(c => c.id), 0], k => k === 0 ? 'No client' : ws.clients.find(c => c.id === k)!.name, (t, k) => (t.clientId ?? 0) === k)
  if (g === 'status') return by(STATUS.map(s => s.id), k => STATUS.find(s => s.id === k)!.name, (t, k) => t.status === k)
  const l = (t: Task) => left(t, ws.today)!
  const B: [string, string, number, number][] = [['late', 'Overdue', -1e9, -1], ['today', 'Due today', 0, 0], ['tm', 'Due tomorrow', 1, 1], ['wk', 'Within 7 days', 2, 7], ['lt', 'Later', 8, 1e9]]
  return [...B.map(([k, n, a, b]) => [k, n, ts.filter(t => open_(t) && t.deadline != null && l(t) >= a && l(t) <= b), k === 'late' || k === 'today' ? k : ''] as [string, string, Task[], string]),
    ['no', 'No deadline', ts.filter(t => open_(t) && t.deadline == null)] as [string, string, Task[]], ['dn', 'Completed', ts.filter(t => !open_(t))] as [string, string, Task[]]].filter(x => x[2].length)
}
const GR: [TF['group'], string][] = [['none', 'No grouping'], ['who', 'Employee'], ['client', 'Client'], ['status', 'Status'], ['due', 'Deadline']]
const PER = 12

export function TaskList({ base, fkey, hideClient }: { base: Task[]; fkey: string; hideClient?: boolean }) {
  const ws = useWS(), ui = useUI(), pick = usePick(), acts = useTaskActions(), width = useWidth(), f = ws.filter(fkey)
  const set = (patch: Partial<TF>) => ws.setFilter(fkey, x => ({ ...x, ...patch }))
  const sc = base.filter(t => f.scope === 'all' || (f.scope === 'done') === !open_(t))
  const l = applyF(sc, f, ws.today).sort((a, b) => (sorter[f.sort] ?? byUrg)(a, b) * f.dir), pages = Math.max(1, Math.ceil(l.length / PER)), pg = Math.min(f.page, pages - 1)
  const sel = f.sel.filter(id => ws.tasks.some(t => t.id === id))
  const each = async (fn: (t: Task) => Promise<unknown>) => {
    for (const id of sel) { const t = ws.tasks.find(x => x.id === id); if (t) await fn(t) }
    set({ sel: [] })
    ui.toast(`${pl(sel.length, 'task')} updated`)
  }
  const people = ws.assignable
  return <><div className="tools"><Search id="tq" value={f.q} onInput={v => set({ q: v, page: 0 })} ph="Search tasks" />
    <Filters fkey={fkey} base={base} keys={(hideClient ? ['who', 'status', 'pri', 'due'] : ['client', 'who', 'status', 'pri', 'due']) as FilterKey[]} /><span className="sp" />
    <button type="button" className={cx('fbtn', f.group !== 'none' && 'on')} onClick={e => pick.one(e, 'Group by', GR.filter(g => !(hideClient && g[0] === 'client')), f.group, v => set({ group: v }))}>
      <I n="layout-grid" s={15} />{f.group === 'none' ? 'Group' : 'By ' + GR.find(g => g[0] === f.group)![1].toLowerCase()}<I n="chevron-down" s={14} /></button>
    {width < 900 && <button type="button" className="fbtn" onClick={e => pick.one(e, 'Sort by', COLS.filter(c => c[0] !== 'left'), f.sort, v => set({ sort: v, dir: 1 }))}><I n="arrow-up-down" s={15} />Sort</button>}
    <Seg label="Show" value={f.scope} onChange={v => set({ scope: v, page: 0, sel: [], sort: 'due', dir: v === 'done' ? -1 : 1 })} opts={[['open', 'Active'], ['done', 'Completed'], ['all', 'All']]} /></div>
    {!l.length ? (base.length && (nF(f) || (sc.length === 0 && f.scope !== 'open'))
      ? <Empty title={nF(f) ? 'No tasks match' : 'Nothing completed yet'} text={nF(f) ? 'Try a different word or remove a filter.' : 'Finished tasks are kept here.'}>{nF(f) > 0 && <Btn onClick={() => ws.setFilter(fkey, cleared)}>Clear filters</Btn>}</Empty>
      : <Empty title={base.length ? 'Everything here is done' : 'No tasks yet'} text={base.length ? 'Switch to Completed or All to see finished work.' : 'Create the first one, it takes a title, a client and a person.'}><CreateBtn /></Empty>)
      : f.group === 'none' ? <><TaskTable ts={l.slice(pg * PER, pg * PER + PER)} fkey={fkey} hideClient={hideClient} />
        <div className="pager"><span>{pg * PER + 1} to {Math.min(l.length, pg * PER + PER)} of {l.length}</span><span className="sp" />
          <IBtn icon="chevron-left" label="Previous page" disabled={pg === 0} onClick={() => set({ page: pg - 1 })} /><span className="nw">Page {pg + 1} of {pages}</span>
          <IBtn icon="chevron-right" label="Next page" disabled={pg >= pages - 1} onClick={() => set({ page: pg + 1 })} /></div></>
        : groupT(l, f.group, ws).map(([k, n, ts, tn]) => <Group key={f.group + k} name={n} n={ts.length} tone={tn}><TaskTable ts={ts} fkey={fkey} hideClient={hideClient} /></Group>)}
    {sel.length > 0 && <div className="bulk" role="toolbar" aria-label="Bulk actions"><b>{sel.length} selected</b>
      <Btn sm k="ghosti" onClick={e => pick.status(e, null, v => void each(t => ws.setStatus(t, v, { quiet: true })))}>Status</Btn>
      <Btn sm k="ghosti" onClick={e => pick.pri(e, null, v => void each(t => ws.update(t, { priority: v }, { quiet: true })))}>Priority</Btn>
      <Btn sm k="ghosti" onClick={e => pick.date(e, null, v => void each(t => ws.update(t, { deadline: v }, { quiet: true })))}>Deadline</Btn>
      <Btn sm k="ghosti" onClick={e => pick.one(e, 'Add a person', people.map(p => [p.id, p.name, <Av p={p} s={22} />]), null,
        v => void each(t => ws.update(t, { assigneeIds: [...new Set([...t.assignees.map(p => p.id), v])] }, { quiet: true })))}>Assign</Btn>
      <Btn sm k="ghosti" icon="trash-2" onClick={() => acts.askDelete(sel)}>Delete</Btn>
      <IBtn icon="x" label="Clear selection" onClick={() => set({ sel: [] })} /></div>}</>
}

export const AllTasks = () => { const ws = useWS(); return <div className="page"><TaskList base={ws.tasks} fkey="tasks" /></div> }

export function Board({ base, fkey, keys, ctx }: { base: Task[]; fkey: string; keys: FilterKey[]; ctx?: FormCtx }) {
  const ws = useWS(), f = ws.filter(fkey), l = applyF(base, f, ws.today)
  const [col, setCol] = useState<Status>('TODO'), [allDone, setAllDone] = useState(false)
  return <DragArea onDrop={(p, target) => p.kind === 'task' && ws.canStatus(p.task) ? ws.setStatus(p.task, target as Status) : undefined}>
    <div className="tools"><Filters fkey={fkey} base={base} keys={keys} /></div>
    <div className="btabs" role="tablist">{STATUS.map(s => <button type="button" key={s.id} role="tab" aria-selected={col === s.id}
      onClick={() => { setCol(s.id); document.getElementById('bc-' + s.id)?.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'smooth' }) }}>
      <SI id={s.id} />{s.name}<b>{l.filter(t => t.status === s.id).length}</b></button>)}</div>
    <div className="board" onScroll={e => { const b = e.currentTarget, i = Math.round(b.scrollLeft / (b.scrollWidth / 5)); if (phone() && STATUS[i] && STATUS[i].id !== col) setCol(STATUS[i].id) }}>
      {STATUS.map(s => {
        let ts = l.filter(t => t.status === s.id).sort(s.id === 'DONE' ? (a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '') : byUrg)
        const n = ts.length, cut = s.id === 'DONE' && !allDone && n > 5
        if (cut) ts = ts.slice(0, 5)
        return <Drop as="section" id={s.id} key={s.id} className="bcol" aria-label={s.name}><div id={'bc-' + s.id} />
          <h3><SI id={s.id} />{s.name}<b>{n}</b>{ws.manager && s.id !== 'DONE' && <IBtn icon="plus" s={16} label={'New task in ' + s.name} onClick={() => ws.newTask({ ...ctx, status: s.id })} />}</h3>
          <div className="bl">{ts.map(t => <Drag as="article" key={t.id} id={'b' + t.id} payload={{ kind: 'task', task: t }} label={t.title} disabled={!ws.canStatus(t)}
            className={cx('card', 'tn-' + tone(t, ws.today))} onClick={() => ws.openTask(t.id)}><Card t={t} /></Drag>)}
            {!n && <p className="bempty">{ws.manager || base.length ? 'Drop a task here' : 'No tasks'}</p>}
            {cut && <Btn sm onClick={() => setAllDone(true)}>Show all {n}</Btn>}</div></Drop>
      })}</div></DragArea>
}

export const BoardPage = () => { const ws = useWS(); return <div className="page wide"><Board base={ws.tasks} fkey="board" keys={ws.manager ? ['client', 'who', 'pri'] : ['client', 'pri']} /></div> }
