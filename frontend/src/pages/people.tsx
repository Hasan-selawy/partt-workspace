import { useState } from 'react'
import { api, message } from '../api'
import { ClientFiles } from '../files'
import { useWS } from '../state'
import { byUrg, count, cx, left, loadWord, open_, rName, ROLES } from '../lib/model'
import { fmtDay, pl } from '../lib/time'
import type { Account, Client, Role, Task } from '../types'
import { I } from '../ui/icons'
import { Layer, phone, usePickers, useUI } from '../ui/layers'
import { Av, Avs, Bar, Btn, Empty, Field, IBtn, PwIn, Search, Seg, Sw } from '../ui/parts'
import { CreateBtn, Group, Row } from '../tasks/bits'
import { Board, TaskList, Units } from './work'

const nextTxt = (k: ReturnType<typeof count>, today: string) => k.next ? (left(k.next, today) === 0 ? 'Today' : fmtDay(k.next.deadline!)) : 'None'
function useClientStats() {
  const ws = useWS()
  return (c: { id: number }) => {
    const ts = ws.tasks.filter(t => t.clientId === c.id)
    return { ts, k: count(ts, ws.today), team: [...new Map(ts.filter(open_).flatMap(t => t.assignees).map(p => [p.id, p])).values()] }
  }
}

function ClientForm({ client }: { client?: Client }) {
  const ws = useWS(), ui = useUI()
  const [d, setD] = useState({ name: client?.name ?? '', contact: client?.contact ?? '', email: client?.email ?? '', notes: client?.notes ?? '' })
  const [err, setErr] = useState<{ name?: string; email?: string }>({}), [busy, setBusy] = useState(false)
  const save = async () => {
    const name = d.name.trim(), x: typeof err = {}
    if (!name) x.name = 'Enter the client’s name'
    else if (ws.clientRecords.some(c => c.id !== client?.id && c.name.toLowerCase() === name.toLowerCase())) x.name = 'A client with this name already exists'
    if (d.email.trim() && !/^\S+@\S+\.\S+$/.test(d.email.trim())) x.email = 'Enter a valid email address'
    setErr(x)
    if (Object.keys(x).length) return
    setBusy(true)
    try {
      const saved = await api<Client>(client ? '/clients/' + client.id : '/clients', { method: client ? 'PUT' : 'POST',
        body: JSON.stringify({ name, contact: d.contact.trim(), email: d.email.trim(), notes: d.notes, color: client?.color ?? ws.clientRecords.length % 6 }) })
      ws.setClientRecords(all => client ? all.map(c => c.id === saved.id ? saved : c) : [...all, saved].sort((a, b) => a.name.localeCompare(b.name)))
      if (client) void ws.reload(true)
      ui.closeModal()
      ui.toast(client ? 'Client saved' : `${saved.name} added`)
      if (!client) ws.go('client-' + saved.id)
    } catch (error) { ui.toast(message(error), { bad: true }) } finally { setBusy(false) }
  }
  return <Layer title={client ? 'Edit client' : 'Add client'} onClose={ui.closeModal} foot={<><Btn onClick={ui.closeModal}>Cancel</Btn>
    <Btn k="pri" disabled={busy} onClick={() => void save()}>{client ? 'Save changes' : 'Add client'}</Btn></>}>
    <form onSubmit={e => { e.preventDefault(); void save() }}>
      <Field label="Client name" id="c-name" err={err.name}><input id="c-name" data-af="" dir="auto" autoComplete="off" maxLength={120} value={d.name} onChange={e => setD({ ...d, name: e.target.value })} /></Field>
      <div className="f2"><Field label="Contact person" id="c-contact" opt><input id="c-contact" maxLength={120} value={d.contact} onChange={e => setD({ ...d, contact: e.target.value })} /></Field>
        <Field label="Email" id="c-email" opt err={err.email}><input id="c-email" type="email" maxLength={254} value={d.email} onChange={e => setD({ ...d, email: e.target.value })} /></Field></div>
      <Field label="Notes" id="c-note" opt><textarea id="c-note" rows={3} dir="auto" maxLength={4000} value={d.notes} onChange={e => setD({ ...d, notes: e.target.value })} /></Field>
      <button type="submit" className="sr" tabIndex={-1} aria-hidden="true">Save</button></form></Layer>
}

function useClientActions() {
  const ws = useWS(), ui = useUI(), pk = usePickers(), stats = useClientStats()
  const setArchived = async (c: Client, archived: boolean) => {
    try {
      const saved = await api<Client>(`/clients/${c.id}/archive`, { method: 'PATCH', body: JSON.stringify({ archived }) })
      ws.setClientRecords(all => all.map(x => x.id === saved.id ? saved : x))
      ui.toast(`${c.name} ${archived ? 'archived' : 'restored'}`, archived ? { undo: () => void setArchived(saved, false) } : {})
    } catch (error) { ui.toast(message(error), { bad: true }) }
  }
  const archive = (c: Client) => c.archived ? void setArchived(c, false) : ui.confirm({
    title: `Archive ${c.name}?`, safe: true, label: 'Archive client',
    text: `${stats(c).k.open ? pl(stats(c).k.open, 'open task') + ' will stay in the task list. ' : ''}The client moves to the archive with its tasks and files. You can restore it at any time.`,
    run: () => setArchived(c, true),
  })
  const edit = (c?: Client) => ui.modal(<ClientForm client={c} />)
  const menu = (e: React.MouseEvent, c: Client) => pk.menu(e, [{ icon: 'plus', name: 'New task', disabled: c.archived, run: () => ws.newTask({ clientId: c.id }) },
    { icon: 'pencil', name: 'Edit client', run: () => edit(c) }, '-',
    { icon: c.archived ? 'archive-restore' : 'archive', name: c.archived ? 'Restore client' : 'Archive client', run: () => archive(c) }])
  return { edit, menu }
}

type ClientView = { q: string; view: 'cards' | 'list'; show: 'active' | 'late' | 'arch'; sort: 'due' | 'name' | 'open' }
export function Clients() {
  const ws = useWS(), pk = usePickers(), stats = useClientStats(), acts = useClientActions()
  const [f, setF] = useState<ClientView>({ q: '', view: 'cards', show: 'active', sort: 'due' })
  const SHOW: Record<ClientView['show'], string> = { active: 'Active clients', late: 'With overdue tasks', arch: 'Archived' }
  const SORT: Record<ClientView['sort'], string> = { due: 'Most pressing', name: 'Name', open: 'Most active tasks' }
  const l = ws.clientRecords.filter(c => (f.show === 'arch') === c.archived && c.name.toLowerCase().includes(f.q.toLowerCase())).map(c => ({ c, ...stats(c) }))
    .filter(x => f.show !== 'late' || x.k.late)
  const dueOf = (x: typeof l[number]) => x.k.next?.deadline ?? '9999'
  l.sort(f.sort === 'name' ? (a, b) => a.c.name.localeCompare(b.c.name) : f.sort === 'open' ? (a, b) => b.k.open - a.k.open : (a, b) => b.k.late - a.k.late || dueOf(a).localeCompare(dueOf(b)))
  const pct = (k: ReturnType<typeof count>) => k.all ? k.done / k.all * 100 : 0
  return <div className="page">
    <div className="tools"><Search id="cq" value={f.q} onInput={v => setF({ ...f, q: v })} ph="Search clients" />
      <button type="button" className={cx('fbtn', f.show !== 'active' && 'on')} onClick={e => pk.one(e, 'Show', Object.entries(SHOW) as [ClientView['show'], string][], f.show, v => setF({ ...f, show: v }))}>{SHOW[f.show]}<I n="chevron-down" s={14} /></button>
      <button type="button" className="fbtn" onClick={e => pk.one(e, 'Sort by', Object.entries(SORT) as [ClientView['sort'], string][], f.sort, v => setF({ ...f, sort: v }))}><I n="arrow-up-down" s={15} />{SORT[f.sort]}</button>
      <span className="sp" /><Seg label="View" value={f.view} onChange={v => setF({ ...f, view: v })} opts={[['cards', 'Card view', 'layout-grid'], ['list', 'List view', 'list']]} />
      {ws.manager && <Btn k="pri" icon="plus" onClick={() => acts.edit()}>Add client</Btn>}</div>
    {!l.length ? <Empty title={f.q ? 'No clients match' : f.show === 'arch' ? 'The archive is empty' : f.show === 'late' ? 'No client has overdue tasks' : 'No clients yet'}
      text={f.q ? 'Check the spelling or clear the search.' : f.show === 'arch' ? 'Archived clients are kept here with all their tasks and files.' : f.show === 'late' ? undefined : 'Add a client to start grouping tasks and files.'} />
      : f.view === 'cards' ? <div className="cc">{l.map(({ c, k, team }) => <article key={c.id} onClick={() => ws.go('client-' + c.id)}>
        <header><a href={'#client-' + c.id} onClick={e => e.stopPropagation()}>{c.name}</a>{ws.manager && <IBtn icon="ellipsis" label={'Actions for ' + c.name} onClick={e => acts.menu(e, c)} />}</header>
        <div className="ccp"><Bar v={pct(k)} label="Task progress" /><span>{Math.round(pct(k))}%</span></div>
        <dl><div><dt>Active</dt><dd>{k.open}</dd></div><div><dt>Done</dt><dd>{k.done}</dd></div><div className={k.late ? 'bad' : undefined}><dt>Overdue</dt><dd>{k.late}</dd></div></dl>
        <footer><Avs people={team} max={4} /><span>Next: {nextTxt(k, ws.today)}</span></footer></article>)}</div>
        : <div className="tw"><table className="tt ct2"><thead><tr><th>Client</th><th className="hp">Team</th><th className="num">Active</th><th className="num hp">Done</th><th className="num">Overdue</th>
          <th>Next deadline</th><th className="hp">Progress</th><th className="k-act" /></tr></thead>
          <tbody>{l.map(({ c, k, team }) => <tr key={c.id} onClick={() => ws.go('client-' + c.id)}><td><button type="button" className="tname">{c.name}</button></td>
            <td className="hp"><Avs people={team} max={4} /></td><td className="num">{k.open}</td><td className="num hp">{k.done}</td><td className={cx('num', k.late && 'bad')}>{k.late}</td>
            <td className="nw">{nextTxt(k, ws.today)}</td><td className="hp"><Bar v={pct(k)} /></td>
            <td className="k-act" onClick={e => e.stopPropagation()}>{ws.manager && <IBtn icon="ellipsis" label="Client actions" onClick={e => acts.menu(e, c)} />}</td></tr>)}</tbody></table></div>}
  </div>
}

export function ClientPage({ id }: { id: number }) {
  const ws = useWS(), stats = useClientStats(), acts = useClientActions(), [tab, setTab] = useState('overview')
  const c = ws.clientRecords.find(x => x.id === id)
  if (!c) return <div className="page"><Empty title="Client not found" text="It may have been removed."><Btn onClick={() => ws.go('clients')}>Back to clients</Btn></Empty></div>
  const { ts, k, team } = stats(c), o = ts.filter(open_).sort(byUrg)
  const contact = [c.contact, c.email].filter(Boolean).join(', ')
  const tabs: [string, string, number?][] = [['overview', 'Overview'], ['tasks', 'Tasks', k.open], ['board', 'Board'], ['files', 'Files'], ['team', 'Team']]
  const pct = k.all ? k.done / k.all * 100 : 0
  return <div className={cx('page', tab === 'board' && 'wide')}><div className="hd"><div><h1>{c.name}</h1>
    <p className="hint">{contact ? 'Contact: ' + contact : 'No contact details yet'}{c.archived ? '. This client is archived.' : ''}</p></div>
    <div className="brow">{ws.manager && <Btn icon="ellipsis" aria-label="Client actions" onClick={e => acts.menu(e, c)} />}{!c.archived && <CreateBtn ctx={{ clientId: id }} />}</div></div>
    <div className="tabs" role="tablist">{tabs.map(([v, n, b]) => <button type="button" key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)}>{n}{b != null && <b>{b}</b>}</button>)}</div>
    {tab === 'overview' && <><div className="cov"><div className="covp"><strong>{Math.round(pct)}%</strong><div><Bar v={pct} label="Task progress" /><p>{k.done} of {pl(k.all, 'task')} done</p></div></div>
      <dl className="kv"><div><dt>Active</dt><dd>{k.open}</dd></div><div className={k.late ? 'bad' : undefined}><dt>Overdue</dt><dd>{k.late}</dd></div><div><dt>Due today</dt><dd>{k.today}</dd></div>
        <div><dt>Next deadline</dt><dd className="sm">{nextTxt(k, ws.today)}</dd></div></dl></div>
      {c.notes && <p className="cnote" dir="auto">{c.notes}</p>}
      {!o.length ? <Empty title={k.all ? 'All work is done' : 'No tasks for this client yet'} text={k.all ? 'Completed tasks are in the Tasks tab.' : 'Create the first task to start this workspace.'}>{!c.archived && <CreateBtn ctx={{ clientId: id }} />}</Empty>
        : <><section className="sec"><div className="sech"><h2>Overdue and upcoming</h2></div><div className="rows">{o.filter(t => t.deadline != null).map(t => <Row key={t.id} t={t} noClient />)}</div></section>
          {o.some(t => t.deadline == null) && <section className="sec"><div className="sech"><h2>No deadline</h2></div><div className="rows">{o.filter(t => t.deadline == null).map(t => <Row key={t.id} t={t} noClient />)}</div></section>}</>}</>}
    {tab === 'tasks' && <TaskList base={ts} fkey={`client-${id}-t`} hideClient />}
    {tab === 'board' && <Board base={ts} fkey={`client-${id}-b`} keys={['who', 'pri']} ctx={{ clientId: id }} />}
    {tab === 'files' && <ClientFiles clientId={id} />}
    {tab === 'team' && (team.length ? <div className="tl big">{team.map(p => {
      const w = ts.filter(t => t.assignees.some(a => a.id === p.id)), x = count(w, ws.today)
      return <a className="tlr" key={p.id} href={'#person-' + p.id}><Av p={p} s={36} /><div className="tln"><b>{p.name}</b><small>{pl(x.open, 'active task')}</small></div>
        <div className="tlb"><Units ts={w} /></div><dl><div><dt>Active</dt><dd>{x.open}</dd></div><div><dt>Done</dt><dd>{x.done}</dd></div><div className={x.late ? 'bad' : undefined}><dt>Overdue</dt><dd>{x.late}</dd></div></dl></a>
    })}</div> : <Empty title="Nobody is working on this client" text="People appear here when they are assigned an open task for this client." />)}
  </div>
}

const PERMS: [keyof Pick<Account, 'viewAll' | 'editDeadlines' | 'editPriorities' | 'editNotes'>, string, string][] = [
  ['viewAll', 'Can see all tasks and clients', 'Read-only for tasks that aren’t theirs'],
  ['editDeadlines', 'Can change deadlines', 'On their own tasks, including dragging them on the calendar'],
  ['editPriorities', 'Can change priority', 'On their own tasks'],
  ['editNotes', 'Can edit notes', 'On their own tasks, and on every task they can see when they can see all tasks'],
]
function PersonForm({ person }: { person?: Account }) {
  const ws = useWS(), ui = useUI()
  const [d, setD] = useState({ name: person?.name ?? '', email: person?.email ?? '', role: person?.role ?? 'EMPLOYEE' as Role, password: '',
    editDeadlines: person?.editDeadlines ?? false, editPriorities: person?.editPriorities ?? false, editNotes: person?.editNotes ?? false,
    viewAll: person?.viewAll ?? false })
  const [err, setErr] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false)
  const save = async () => {
    const x: Record<string, string> = {}
    if (!d.name.trim()) x.name = 'Enter a name'
    if (!/^\S+@\S+\.\S+$/.test(d.email.trim())) x.email = 'Enter a valid email address'
    else if (ws.team.some(p => p.id !== person?.id && p.email.toLowerCase() === d.email.trim().toLowerCase())) x.email = 'Another account uses this email'
    if (!person && d.password.length < 12) x.password = 'Use at least 12 characters'
    setErr(x)
    if (Object.keys(x).length) return
    setBusy(true)
    try {
      const perms = { editDeadlines: d.editDeadlines, editPriorities: d.editPriorities, editNotes: d.editNotes, viewAll: d.viewAll }
      const saved = await api<Account>(person ? '/employees/' + person.id : '/employees', { method: person ? 'PUT' : 'POST', body: JSON.stringify(person
        ? { name: d.name.trim(), email: d.email.trim(), role: d.role, active: person.active, ...perms } : { name: d.name.trim(), email: d.email.trim(), role: d.role, password: d.password, ...perms }) })
      ws.setTeam(all => person ? all.map(p => p.id === saved.id ? saved : p) : [...all, saved].sort((a, b) => a.name.localeCompare(b.name)))
      ui.closeModal()
      ui.toast(person ? 'Account saved' : `${saved.name} can now sign in with the temporary password`)
      if (person?.id === ws.user.id) void ws.refreshUser()
    } catch (error) { ui.toast(message(error), { bad: true }) } finally { setBusy(false) }
  }
  return <Layer title={person ? 'Edit employee' : 'Add employee'} onClose={ui.closeModal} foot={<><Btn onClick={ui.closeModal}>Cancel</Btn>
    <Btn k="pri" disabled={busy} onClick={() => void save()}>{person ? 'Save changes' : 'Add employee'}</Btn></>}>
    <form onSubmit={e => { e.preventDefault(); void save() }}>
      <div className="f2"><Field label="Full name" id="e-name" err={err.name}><input id="e-name" data-af="" autoComplete="off" maxLength={100} value={d.name} onChange={e => setD({ ...d, name: e.target.value })} /></Field>
        <Field label="Email address" id="e-email" err={err.email}><input id="e-email" type="email" autoComplete="off" maxLength={254} value={d.email} onChange={e => setD({ ...d, email: e.target.value })} /></Field></div>
      {!person && <Field label="Temporary password" id="e-pw" err={err.password} hint="Share it through your secure internal channel. They can change it in Settings.">
        <PwIn id="e-pw" auto="new-password" v={d.password} on={v => setD({ ...d, password: v })} bad={!!err.password} /></Field>}
      <div className="field"><span className="lab" id="lr">Role</span><div className="roles" role="radiogroup" aria-labelledby="lr">{ROLES.map(r =>
        <button type="button" key={r.id} role="radio" aria-checked={d.role === r.id} className={cx(d.role === r.id && 'on')} onClick={() => setD({ ...d, role: r.id })}><b>{r.name}</b><small>{r.text}</small></button>)}</div></div>
      {d.role === 'EMPLOYEE' && PERMS.map(([k, n, t]) => <div className="swr" key={k}><div><b>{n}</b><small>{t}</small></div><Sw label={n} on={d[k]} onChange={v => setD({ ...d, [k]: v })} /></div>)}
      <button type="submit" className="sr" tabIndex={-1} aria-hidden="true">Save</button></form></Layer>
}

function ResetPassword({ person }: { person: Account }) {
  const ui = useUI(), [pw, setPw] = useState(''), [err, setErr] = useState('')
  const save = async () => {
    if (pw.length < 12) { setErr('Use at least 12 characters'); return }
    try { await api(`/employees/${person.id}/reset-password`, { method: 'POST', body: JSON.stringify({ password: pw }) }); ui.closeModal(); ui.toast(`${person.name}’s password was reset. Their other sessions are signed out.`) }
    catch (error) { setErr(message(error)) }
  }
  return <Layer title={`Reset ${person.name}’s password`} onClose={ui.closeModal} foot={<><Btn onClick={ui.closeModal}>Cancel</Btn><Btn k="pri" onClick={() => void save()}>Reset password</Btn></>}>
    <p className="ctext">Set a temporary password and share it through your secure internal channel. The current password stops working right away.</p>
    <form onSubmit={e => { e.preventDefault(); void save() }}><Field label="Temporary password" id="r-pw" err={err}><PwIn id="r-pw" auto="new-password" v={pw} on={v => { setPw(v); setErr('') }} bad={!!err} /></Field></form></Layer>
}

function usePersonActions() {
  const ws = useWS(), ui = useUI(), pk = usePickers()
  const setActive = async (p: Account, active: boolean) => {
    try {
      const saved = await api<Account>('/employees/' + p.id, { method: 'PUT', body: JSON.stringify({ name: p.name, email: p.email, role: p.role, active,
        editDeadlines: p.editDeadlines, editPriorities: p.editPriorities, editNotes: p.editNotes }) })
      ws.setTeam(all => all.map(x => x.id === saved.id ? saved : x))
      ui.toast(`${p.name}’s account is ${active ? 'active' : 'deactivated'}`, active ? {} : { undo: () => void setActive(saved, true) })
    } catch (error) { ui.toast(message(error), { bad: true }) }
  }
  const toggle = (p: Account) => !p.active ? void setActive(p, true) : p.id === ws.user.id ? ui.toast('You can’t deactivate your own account', { bad: true }) : ui.confirm({
    title: `Deactivate ${p.name}?`, label: 'Deactivate account', run: () => setActive(p, false),
    text: `${p.name} can no longer sign in.${(() => { const n = count(ws.tasks.filter(t => t.assignees.some(a => a.id === p.id)), ws.today).open; return n ? ` Their ${pl(n, 'open task')} stay assigned until you move them.` : '' })()} You can activate the account again at any time.`,
  })
  const menu = (e: React.MouseEvent, p: Account) => pk.menu(e, [{ icon: 'user', name: 'View workload', run: () => ws.go('person-' + p.id) },
    p.active && p.role !== 'ADMIN' && { icon: 'plus', name: 'Assign a task', run: () => ws.newTask({ assigneeIds: [p.id] }) },
    ws.admin && '-', ws.admin && { icon: 'pencil', name: 'Edit and change role', run: () => ui.modal(<PersonForm person={p} />) },
    ws.admin && { icon: 'key-round', name: 'Reset password', run: () => ui.modal(<ResetPassword person={p} />) },
    ws.admin && { icon: 'power', name: p.active ? 'Deactivate' : 'Activate', danger: p.active, run: () => toggle(p) }])
  return { menu, add: () => ui.modal(<PersonForm />) }
}

const Acct = ({ p }: { p: Account }) => <span className={cx('acct', !p.active && 'off')}><I n={p.active ? 'circle-check' : 'minus'} s={15} />{p.active ? 'Active' : 'Deactivated'}</span>

export function Team() {
  const ws = useWS(), pk = usePickers(), acts = usePersonActions(), [q, setQ] = useState(''), [role, setRole] = useState<'all' | Role | 'off'>('all')
  const l = ws.team.filter(p => (role === 'all' || (role === 'off' ? !p.active : p.role === role)) && (p.name + ' ' + p.email).toLowerCase().includes(q.toLowerCase()))
    .map(p => ({ p, k: count(ws.tasks.filter(t => t.assignees.some(a => a.id === p.id)), ws.today) }))
  const label = role === 'all' ? 'Everyone' : role === 'off' ? 'Deactivated' : rName(role) + 's'
  return <div className="page">
    <div className="tools"><Search id="pq" value={q} onInput={setQ} ph="Search team" />
      {ws.admin && <button type="button" className={cx('fbtn', role !== 'all' && 'on')} onClick={e => pk.one<'all' | Role | 'off'>(e, 'Show', [['all', 'Everyone'], ...ROLES.map(r => [r.id, r.name + 's'] as [Role, string]), ['off', 'Deactivated']], role, setRole)}>
        {label}<I n="chevron-down" s={14} /></button>}<span className="sp" />
      {ws.admin && <Btn k="pri" icon="user-plus" onClick={acts.add}>Add employee</Btn>}</div>
    {!l.length ? <Empty title={ws.team.length ? 'No one matches' : 'No employees yet'} text={ws.team.length ? 'Try another name or role.' : 'An administrator can add the first employee.'} />
      : phone() ? <div className="tl big">{l.map(({ p, k }) => <a key={p.id} className="tlr" href={'#person-' + p.id}><Av p={p} s={38} /><div className="tln"><b>{p.name}</b><small>{p.email}</small>
        <small>{rName(p.role)}{p.active ? '' : ', deactivated'}</small></div><dl><div><dt>Active</dt><dd>{k.open}</dd></div><div><dt>Done</dt><dd>{k.done}</dd></div>
          <div className={k.late ? 'bad' : undefined}><dt>Overdue</dt><dd>{k.late}</dd></div></dl></a>)}</div>
        : <div className="tw"><table className="tt"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th className="num">Active</th><th className="num">Done</th><th className="num">Overdue</th><th>Account</th><th className="k-act" /></tr></thead>
          <tbody>{l.map(({ p, k }) => <tr key={p.id} onClick={() => ws.go('person-' + p.id)}><td><span className="fnm"><Av p={p} s={32} /><button type="button" className="tname">{p.name}</button></span></td>
            <td>{p.email}</td><td>{rName(p.role)}</td><td className="num">{k.open}</td><td className="num">{k.done}</td><td className={cx('num', k.late && 'bad')}>{k.late}</td><td><Acct p={p} /></td>
            <td className="k-act" onClick={e => e.stopPropagation()}><IBtn icon="ellipsis" label={'Actions for ' + p.name} onClick={e => acts.menu(e, p)} /></td></tr>)}</tbody></table></div>}
  </div>
}

export function Person({ id }: { id: number }) {
  const ws = useWS(), acts = usePersonActions(), p = ws.team.find(x => x.id === id)
  if (!p) return <div className="page"><Empty title="Person not found" text="They may have been removed or deactivated."><Btn onClick={() => ws.go('team')}>Back to team</Btn></Empty></div>
  const ts = ws.tasks.filter(t => t.assignees.some(a => a.id === id)), k = count(ts, ws.today), o = ts.filter(open_).sort(byUrg)
  const dn = ts.filter(t => !open_(t)).sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
  const cl = [...new Map(o.filter(t => t.clientId).map(t => [t.clientId!, t.clientName!])).entries()]
  const wk = o.filter(t => t.deadline != null && left(t, ws.today)! <= 7), rest = o.filter(t => !wk.includes(t))
  const perms = PERMS.filter(([key]) => p[key]).map(([, n]) => n.replace('Can ', ''))
  return <div className="page"><div className="hd"><div className="phd"><Av p={p} s={56} /><div><h1>{p.name}</h1><p className="hint">{rName(p.role)}</p></div></div>
    <div className="brow"><Btn icon="ellipsis" aria-label="Employee actions" onClick={e => acts.menu(e, p)} />{p.active && p.role === 'EMPLOYEE' && <CreateBtn ctx={{ assigneeIds: [id] }} label="Assign task" />}</div></div>
    <div className="pgrid"><aside className="pinfo"><h2>Details</h2><dl className="info"><div><dt>Email</dt><dd>{p.email}</dd></div><div><dt>Role</dt><dd>{rName(p.role)}</dd></div>
      <div><dt>Account</dt><dd><Acct p={p} /></dd></div>{p.role === 'EMPLOYEE' && <div><dt>Extra rights</dt><dd>{perms.length ? perms.join(', ') : 'None'}</dd></div>}</dl>
      <h2>Workload</h2><div className="wl"><strong>{k.open}</strong><div><b>{loadWord(k.open)}</b><Units ts={ts} /></div></div>
      <dl className="info"><div><dt>In progress</dt><dd>{k.prog}</dd></div><div className={k.late ? 'bad' : undefined}><dt>Overdue</dt><dd>{k.late}</dd></div><div><dt>Completed</dt><dd>{k.done}</dd></div></dl>
      <h2>Clients</h2><div className="cls">{cl.length ? cl.map(([cid, name]) => <a className="chip" key={cid} href={'#client-' + cid}>{name}</a>) : <span className="mut">None right now</span>}</div></aside>
      <div>{!ts.length ? <Empty title="Nothing assigned" text={`${p.name} has no tasks yet.`} /> : <>
        {wk.length > 0 && <Group name="Overdue and next 7 days" n={wk.length}><div className="rows">{wk.map((t: Task) => <Row key={t.id} t={t} />)}</div></Group>}
        {rest.length > 0 && <Group name="Later" n={rest.length}><div className="rows">{rest.map(t => <Row key={t.id} t={t} />)}</div></Group>}
        {dn.length > 0 && <Group name="Completed" n={dn.length} open={false}><div className="rows">{dn.map(t => <Row key={t.id} t={t} />)}</div></Group>}</>}</div></div></div>
}
