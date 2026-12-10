import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { getSession, login, logout, message } from './api'
import { canPrev, FilesPage, Thumb, Tray, useFileActions } from './files'
import { Snowfall, SnowButton } from './snow'
import { byUrg, count, cx, open_, remain, rName } from './lib/model'
import { fmtSize, pl } from './lib/time'
import { CalendarPage } from './pages/calendar'
import { ClientPage, Clients, Person, Team } from './pages/people'
import { sectName, Settings } from './pages/settings'
import { Wall } from './pages/wall'
import { AllTasks, BoardPage, Dashboard, MyTasks } from './pages/work'
import { homeRoute, PrefsProvider, usePrefs, useWS, WorkspaceProvider } from './state'
import { TaskForm, TaskPanel } from './tasks/panel'
import type { Session } from './types'
import { activeUploads, clearUploads } from './uploads'
import { Mark, Word } from './ui/brand'
import { I, type IconName } from './ui/icons'
import { MI, UIHost, UIProvider, usePickers, useUI, useWidth } from './ui/layers'
import { Av, Btn, Empty, ErrorState, Field, IBtn, PI, PwIn, SI, Skel } from './ui/parts'

const DEMO_PASSWORD = 'partt-demo-workspace'
const DEMO = [['admin@partt.test', 'Alex Morgan', 'Admin', 0], ['manager@partt.test', 'Sam Haddad', 'Manager', 4], ['olivia@partt.test', 'Olivia Chen', 'Employee', 1]] as const

function Login({ demo, notice, onLogin }: { demo: boolean; notice: string; onLogin: (s: Session) => void }) {
  const [d, setD] = useState({ e: '', p: '' }), [x, setX] = useState<{ e?: string; p?: string; top?: string }>({}), [busy, setBusy] = useState(false), [forgot, setForgot] = useState(false)
  useEffect(() => { document.title = 'Sign in to PARTT Workspace' }, [])
  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    const r: typeof x = {}
    if (!d.e.trim()) r.e = 'Enter your email address'
    else if (!/^\S+@\S+\.\S+$/.test(d.e.trim())) r.e = 'That doesn’t look like an email address'
    if (!d.p) r.p = 'Enter your password'
    setX(r)
    if (Object.keys(r).length) { setTimeout(() => document.getElementById(r.e ? 'l-e' : 'l-p')?.focus(), 20); return }
    setBusy(true)
    try { onLogin(await login(d.e.trim(), d.p)) } catch (error) { setX({ top: message(error) }); setBusy(false) }
  }
  return <div className="login"><main><div className="lin"><Word h={46} /><h1>Welcome back</h1><p className="sub">Sign in to see what needs doing today.</p>
    {(x.top || notice) && <p className={cx('note', x.top && 'late')} role={x.top ? 'alert' : 'status'}><I n={x.top ? 'circle-alert' : 'info'} s={18} />{x.top || notice}</p>}
    <form noValidate onSubmit={submit}>
      <Field label="Email address" id="l-e" err={x.e}><input id="l-e" type="email" autoComplete="username" inputMode="email" aria-invalid={!!x.e} value={d.e} onChange={e => setD({ ...d, e: e.target.value })} /></Field>
      <Field label="Password" id="l-p" err={x.p}><PwIn id="l-p" auto="current-password" v={d.p} on={v => setD({ ...d, p: v })} bad={!!x.p} /></Field>
      <div className="lrow"><span /><button type="button" className="lnk" onClick={() => setForgot(!forgot)}>Forgot password?</button></div>
      {forgot && <p className="note"><I n="info" s={18} />Ask an administrator to reset it. They set a temporary password that you can change in Settings.</p>}
      <button type="submit" className="btn pri full" disabled={busy}>{busy ? <><Mark s={20} c="spin mono" /><span>Signing in</span></> : <span>Sign in</span>}</button></form>
    {demo && <div className="dem"><p>Demo accounts. Choose one to fill in the form.</p><div>{DEMO.map(([email, name, role, color]) =>
      <button type="button" key={email} aria-label={role + ' demo'} className={cx(d.e === email && 'on')} onClick={() => { setD({ e: email, p: DEMO_PASSWORD }); setX({}) }}>
        <Av p={{ name, color }} s={28} /><span><b>{name.split(' ')[0]}</b><small>{role}</small></span></button>)}</div></div>}
  </div></main><div className="lart" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <Mark s={220} key={i} />)}</div></div>
}

// m: managers and admins, s: anyone who sees every task, e: anyone who can be assigned tasks, a: everyone.
const NAV: [string, string, IconName, 'm' | 's' | 'e' | 'a'][] = [['dashboard', 'Dashboard', 'layout-dashboard', 'a'], ['my-tasks', 'My tasks', 'circle-check-big', 'e'],
  ['tasks', 'All tasks', 'list-checks', 's'], ['board', 'Board', 'square-kanban', 'a'], ['calendar', 'Calendar', 'calendar', 'a'], ['clients', 'Clients', 'briefcase', 's'],
  ['team', 'Team', 'users', 'm'], ['files', 'Files', 'folder', 'a'], ['app-settings', 'Settings', 'settings', 'a']]

function useShell() {
  const ws = useWS(), ui = useUI(), pr = usePrefs()
  const nav = NAV.filter(n => n[3] === 'a' || (n[3] === 'm' ? ws.manager : n[3] === 's' ? ws.seeAll : !ws.admin))
  const on = (k: string) => ws.route === k || (k === 'clients' && ws.route.startsWith('client-')) || (k === 'team' && ws.route.startsWith('person-')) || (k === 'app-settings' && ws.route.startsWith('setup-'))
  const badge = (k: string) => { if (k !== 'my-tasks') return 0; const c = count(ws.tasks.filter(t => t.assignees.some(p => p.id === ws.user.id)), ws.today); return c.late + c.today }
  const out = async () => { try { clearUploads(); ws.onSession(await logout()); history.replaceState(null, '', '#') } catch (error) { ui.toast(message(error), { bad: true }) } }
  const signOut = () => activeUploads() ? ui.confirm({ title: 'Sign out while files are uploading?', text: `${pl(activeUploads(), 'upload')} will stop. You can resume by choosing the same files again.`, label: 'Sign out', run: out }) : void out()
  const toggleDark = () => pr.setMode(pr.dark ? 'light' : 'dark')
  return { ws, pr, nav, on, badge, signOut, toggleDark }
}

function Sidebar() {
  const { ws, pr, nav, on, badge, signOut, toggleDark } = useShell(), width = useWidth(), tip = (t: string) => pr.collapsed || width < 1100 ? t : undefined
  return <aside className={'side-nav b-' + pr.sidebar}><div className="brand"><a href={'#' + homeRoute(ws.manager)} aria-label="PARTT Workspace home"><span className="full1"><Word h={34} /><b>Workspace</b></span><Mark s={34} c="only" /></a></div>
    <nav aria-label="Main">{nav.map(([k, n, ic]) => <a key={k} href={'#' + k} aria-label={n} aria-current={on(k) ? 'page' : undefined} data-tip={tip(n)}><I n={ic} s={19} /><span>{n}</span>
      {badge(k) > 0 && <b title="Overdue or due today">{badge(k)}</b>}</a>)}</nav>
    <div className="sfoot"><button type="button" onClick={() => pr.setCollapsed(!pr.collapsed)} data-tip={tip('Expand sidebar')} aria-label={pr.collapsed ? 'Expand sidebar' : 'Collapse sidebar'}><I n="panel-left" s={19} /><span>Collapse</span></button>
      <button type="button" role="switch" aria-checked={pr.dark} aria-label="Dark mode" onClick={toggleDark} data-tip={tip('Dark mode')}><I n={pr.dark ? 'moon' : 'sun'} s={19} /><span>Dark mode</span><i className={cx('sw', pr.dark && 'on')}><i /></i></button>
      <a className="usr" href="#setup-account" aria-label={`Your account, ${ws.user.name}`} data-tip={tip(ws.user.name)}><Av p={ws.user} s={30} /><span><b>{ws.user.name}</b><small>{rName(ws.user.role)}</small></span></a>
      <button type="button" onClick={signOut} data-tip={tip('Log out')} aria-label="Log out"><I n="log-out" s={19} /><span>Log out</span></button></div></aside>
}

function routeTitle(ws: ReturnType<typeof useWS>): { t: string; parent?: [string, string] } {
  const r = ws.route
  if (r.startsWith('client-')) return { t: ws.clientRecords.find(c => c.id === Number(r.slice(7)))?.name ?? 'Client', parent: ['Clients', 'clients'] }
  if (r.startsWith('person-')) return { t: ws.team.find(p => p.id === Number(r.slice(7)))?.name ?? 'Person', parent: ['Team', 'team'] }
  if (r.startsWith('setup-')) return { t: sectName(r.slice(6)), parent: ['Settings', 'app-settings'] }
  return { t: NAV.find(n => n[0] === r)?.[1] ?? '' }
}

function Top() {
  const { ws, pr, signOut, toggleDark } = useShell(), pk = usePickers(), { t, parent } = routeTitle(ws)
  const own = ws.route === 'dashboard' || ws.route === 'my-tasks' || ws.route.startsWith('client-') || ws.route.startsWith('person-')
  const userMenu = (e: React.MouseEvent) => pk.menu(e, [{ icon: 'monitor', name: 'Wall display', run: () => ws.go('wall') }, { icon: 'user', name: 'Your account', run: () => ws.go('setup-account') },
    { icon: pr.dark ? 'sun' : 'moon', name: pr.dark ? 'Light mode' : 'Dark mode', run: toggleDark }, '-', { icon: 'log-out', name: 'Log out', run: signOut }], ws.user.name)
  return <header className="top">{parent ? <nav className="bc" aria-label="Breadcrumb"><a href={'#' + parent[1]}>{parent[0]}</a><I n="chevron-right" s={15} /><span aria-current="page">{t}</span></nav>
    : own ? <div className="ttl">{t}</div> : <h1 className="ttl">{t}</h1>}
    <button type="button" className="gs" aria-label="Search" onClick={() => ws.setSearch(true)}><I n="search" s={17} /><span>Search</span><kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd></button>
    <div className="tr"><SnowButton />{!own && ws.manager && <Btn k="pri" icon="plus" className="qc" onClick={() => ws.newTask()}>Create task</Btn>}
      <button type="button" className="me" aria-label={'Account menu, ' + ws.user.name} onClick={userMenu}><Av p={ws.user} s={32} /></button></div></header>
}

function TabBar() {
  const { ws, pr, nav, on, badge, signOut, toggleDark } = useShell(), pk = usePickers()
  const L = ws.manager ? ['dashboard', 'tasks', '+', 'clients'] : ['my-tasks', 'dashboard', 'board', 'calendar'], rest = nav.filter(n => !L.includes(n[0]))
  const more = (e: React.MouseEvent) => pk.pop(e, () => <>{rest.map(([k, n, ic]) => <MI key={k} icon={ic} onClick={() => { pk.closePop(); ws.go(k) }}>{n}</MI>)}<hr />
    <MI icon="monitor" onClick={() => { pk.closePop(); ws.go('wall') }}>Wall display</MI>
    <MI icon={pr.dark ? 'sun' : 'moon'} onClick={() => { pk.closePop(); toggleDark() }}>{pr.dark ? 'Light mode' : 'Dark mode'}</MI>
    <MI icon="log-out" onClick={() => { pk.closePop(); signOut() }}>Log out</MI></>, { title: 'More' })
  return <nav className="tabbar" aria-label="Main">{L.map(k => k === '+' ? <button type="button" key={k} className="fab" aria-label="Create task" onClick={() => ws.newTask()}><I n="plus" s={24} /></button>
    : (([, n, ic]) => <a key={k} href={'#' + k} aria-current={on(k) ? 'page' : undefined}><I n={ic} s={21} /><span>{n}</span>{badge(k) > 0 && <b>{badge(k)}</b>}</a>)(NAV.find(x => x[0] === k)!))}
    <button type="button" onClick={more} className={cx(rest.some(n => on(n[0])) && 'on')}><I n="menu" s={21} /><span>More</span></button></nav>
}

type Hit = { k: string; icon: ReactNode; a: string; b: string; run: () => void }
function GlobalSearch() {
  const ws = useWS(), fa = useFileActions(), [q, setQ] = useState(''), [i, setI] = useState(0), ref = useRef<HTMLDivElement>(null), n = q.trim().toLowerCase()
  const has = (s: string) => s.toLowerCase().includes(n), close = () => ws.setSearch(false)
  const groups: [string, Hit[]][] = n ? ([
    ['Tasks', ws.tasks.filter(t => has(t.title) || has(t.clientName ?? '')).sort((a, b) => Number(has(b.title)) - Number(has(a.title)) || Number(open_(b)) - Number(open_(a)) || byUrg(a, b)).slice(0, 6)
      .map(t => ({ k: 't' + t.id, icon: <SI id={t.status} s={18} />, a: t.title, b: `${t.clientName ?? 'No client'}, ${remain(t, ws.today).toLowerCase()}`, run: () => ws.openTask(t.id) }))],
    ['Clients', ws.seeAll ? ws.clientRecords.filter(c => has(c.name)).slice(0, 4).map(c => ({ k: 'c' + c.id, icon: <I n="briefcase" />, a: c.name,
      b: pl(ws.tasks.filter(t => t.clientId === c.id && open_(t)).length, 'active task'), run: () => ws.go('client-' + c.id) })) : []],
    ['Employees', ws.manager ? ws.team.filter(p => has(p.name) || has(p.email)).slice(0, 4).map(p => ({ k: 'p' + p.id, icon: <Av p={p} s={24} />, a: p.name, b: rName(p.role), run: () => ws.go('person-' + p.id) })) : []],
    ['Files', ws.files.filter(f => f.taskId != null && has(f.name)).slice(0, 5).map(f => ({ k: 'f' + f.id, icon: <Thumb f={f} s={28} />, a: f.name,
      b: `${fmtSize(f.sizeBytes)}, ${ws.tasks.find(t => t.id === f.taskId)?.title ?? ''}`, run: () => canPrev(f) ? fa.preview(f) : ws.openTask(f.taskId) }))],
  ] as [string, Hit[]][]).filter(g => g[1].length)
    : [['Quick access', [ws.manager && { k: 'n', icon: <I n="plus" />, a: 'Create task', b: '', run: () => ws.newTask() },
      ws.manager && { k: 'o', icon: <I n="circle-alert" />, a: 'Overdue tasks', b: '', run: () => ws.openTasks({ due: 'late' }) },
      ws.manager && { k: 'u', icon: <PI id="URGENT" s={18} />, a: 'Urgent tasks', b: '', run: () => ws.openTasks({ pri: ['URGENT'] }) },
      !ws.manager && { k: 'm', icon: <I n="circle-check-big" />, a: 'My tasks', b: '', run: () => ws.go('my-tasks') },
      { k: 'cal', icon: <I n="calendar" />, a: 'Calendar', b: '', run: () => ws.go('calendar') }, { k: 'f', icon: <I n="folder" />, a: 'Files', b: '', run: () => ws.go('files') }].filter(Boolean) as Hit[]]]
  const flat = groups.flatMap(g => g[1]), cur = Math.min(i, flat.length - 1)
  useEffect(() => { ref.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }) }, [cur])
  const run = (x: Hit) => { close(); x.run() }
  let c = -1
  return <div className="layer pal" onMouseDown={e => e.target === e.currentTarget && close()}><section className="panel" role="dialog" aria-modal="true" aria-label="Search"
    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
    <div className="palq"><I n="search" s={20} /><input id="gs" autoFocus type="text" autoComplete="off" role="combobox" aria-expanded="true" aria-controls="gsl"
      aria-activedescendant={flat[cur] ? 'gs-' + flat[cur].k : undefined} placeholder={ws.manager ? 'Search tasks, clients, people and files' : 'Search your tasks and files'} value={q}
      onChange={e => { setQ(e.target.value); setI(0) }} onKeyDown={e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setI((cur + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % Math.max(1, flat.length)) }
        else if (e.key === 'Enter' && flat[cur]) { e.preventDefault(); run(flat[cur]) }
      }} /><IBtn icon="x" label="Close search" onClick={close} /></div>
    <div className="palr" id="gsl" role="listbox" ref={ref}>{groups.map(([name, l]) => <div key={name}><h3>{name}</h3>{l.map(x => {
      c++
      const k = c
      return <button type="button" key={x.k} id={'gs-' + x.k} role="option" tabIndex={-1} aria-selected={k === cur} onMouseMove={() => k !== cur && setI(k)} onClick={() => run(x)}>
        <span className="gi">{x.icon}</span><span className="ga" dir="auto">{x.a}</span><small>{x.b}</small></button>
    })}</div>)}
      {!flat.length && <Empty sm title="Nothing found" text={`No tasks${ws.manager ? ', clients, people' : ''} or files match “${q}”.`} />}</div>
    <footer className="palf"><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to open</span><span><kbd>Esc</kbd> to close</span></footer></section></div>
}

function View() {
  const ws = useWS(), r = ws.route
  if (ws.loading) return <div className="page"><Skel /></div>
  if (ws.failure && !r.startsWith('setup-')) return <div className="page"><ErrorState title="This page didn’t load" text={ws.failure} onRetry={() => void ws.reload()} /></div>
  if (r.startsWith('client-')) return <ClientPage key={r} id={Number(r.slice(7))} />
  if (r.startsWith('person-')) return <Person key={r} id={Number(r.slice(7))} />
  if (r.startsWith('setup-') || r === 'app-settings') return <Settings />
  const V = ({ dashboard: Dashboard, 'my-tasks': MyTasks, tasks: AllTasks, board: BoardPage, calendar: CalendarPage, clients: Clients, team: Team, files: FilesPage } as Record<string, () => ReactNode>)[r]
  return V ? <V key={r} /> : null
}

function Shell() {
  const ws = useWS(), pr = usePrefs(), width = useWidth()
  useEffect(() => { document.title = 'PARTT Workspace' }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((document.activeElement as HTMLElement)?.tagName ?? '')
      const layered = !!document.querySelector('.layer, .pophost')
      if (ws.route === 'wall') return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ws.setSearch(!ws.search) }
      else if (!typing && !layered && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'c' && ws.manager) { e.preventDefault(); ws.newTask() }
      else if (!typing && !layered && e.key === '/') { e.preventDefault(); ws.setSearch(true) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [ws])
  if (ws.route === 'wall') return <><Wall /><UIHost /></>
  return <div className={cx('app', (pr.collapsed || width < 1100) && 'col-')}>
    <a className="skip" href="#main" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus() }}>Skip to content</a>
    <Sidebar /><div className="body"><Top /><main id="main" tabIndex={-1}><View /></main><TabBar /></div>
    {ws.openId != null && <TaskPanel key={ws.openId} id={ws.openId} />}
    {ws.form && <TaskForm key={ws.form.task?.id ?? 'new'} task={ws.form.task} ctx={ws.form.ctx} />}
    {ws.search && <GlobalSearch />}<Tray /><Snowfall /><UIHost /></div>
}

export function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [attempt, setAttempt] = useState(0)
  const change = useRef((s: Session, note = '') => { setSession(s); setNotice(note) }).current
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        let current = await getSession()
        if (!current.user && current.demo && import.meta.env.VITE_DEMO_AUTO_LOGIN === 'true'
          && !new URLSearchParams(location.search).has('signIn') && !sessionStorage.getItem('partt-demo-entered')) {
          sessionStorage.setItem('partt-demo-entered', 'true')
          current = await login(DEMO[0][0], DEMO_PASSWORD).catch(() => current)
        }
        if (live) { setSession(current); setError('') }
      } catch (problem) { if (live) setError(message(problem)) }
    })()
    return () => { live = false }
  }, [attempt])
  useEffect(() => {
    const expired = () => { void getSession().then(next => change(next, 'Your session ended. Sign in to continue.')).catch(() => {}) }
    window.addEventListener('partt-session-expired', expired)
    return () => window.removeEventListener('partt-session-expired', expired)
  }, [change])
  return <PrefsProvider><UIProvider>{!session ? <div className="login"><main><div className="lin"><Word h={46} />
    {error ? <><p className="note late" role="alert" style={{ marginTop: 24 }}><I n="triangle-alert" s={18} />{error}</p><Btn k="pri" icon="refresh-cw" onClick={() => setAttempt(a => a + 1)}>Try again</Btn></>
      : <p className="sub" role="status" style={{ marginTop: 24 }}>Loading workspace…</p>}</div></main><div className="lart" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <Mark s={220} key={i} />)}</div></div>
    : !session.user ? <><Login demo={session.demo} notice={notice} onLogin={s => change(s)} /><UIHost /></>
      : <WorkspaceProvider key={session.user.id} session={session} onSession={change}><Shell /></WorkspaceProvider>}</UIProvider></PrefsProvider>
}
