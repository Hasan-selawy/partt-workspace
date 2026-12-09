import {
  ArrowDownRight, ArrowRight, ArrowUpRight, BriefcaseBusiness, CalendarCheck2, CalendarDays, ChevronRight,
  CircleAlert, ClipboardList, Cloud, Columns3, Flag, LayoutDashboard, ListTodo, LogOut, Menu, Moon,
  PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, Sparkles, Sun, UserRound, Users, X,
  FileUp, CheckCircle2, Monitor,
} from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError, getSession, login, logout, message } from './api'
import { dateKey, dueLabel, metricLabels, searchTasks, type Sort, type TaskFilter } from './dashboard'
import type { Account, Client, Dashboard, Metric, Priority, Progress, Session, Status, Task } from './types'
import { Button } from './components/ui/button'
import { Avatar, Brand, HeroArt } from './components/visuals'
import { TaskList } from './components/TaskList'
import { TeamCalendar } from './components/TeamCalendar'
import { WallDisplay } from './components/WallDisplay'
import { TaskEditor } from './components/TaskEditor'
import { ClientEditor, Clients, CsvImport, DriveSettings, Profile, roleLabels, Team, TeamEditor } from './components/Management'

const adminDemo = 'admin@partt.test'
const demoPassword = 'partt-demo-workspace'
const navigation = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'tasks', label: 'All tasks', icon: ListTodo },
  { id: 'board', label: 'Kanban board', icon: Columns3 },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'clients', label: 'Clients', icon: BriefcaseBusiness },
  { id: 'team', label: 'Team', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'drive', label: 'Google Drive', icon: Cloud },
  { id: 'profile', label: 'My profile', icon: UserRound },
] as const
type Page = typeof navigation[number]['id'] | 'wall'
const titles: Record<Page, string> = {
  calendar: 'Team calendar', wall: 'Wall display', dashboard: 'Dashboard', tasks: 'All tasks', board: 'Kanban board', clients: 'Clients',
  team: 'Team management', settings: 'Settings', drive: 'Google Drive integration', profile: 'My profile',
}

function currentPage(): Page {
  const route = window.location.hash.slice(1)
  if (route === 'wall') return 'wall'
  return navigation.find(item => item.id === route)?.id ?? 'dashboard'
}

function Login({ demo, onLogin, notice }: { demo: boolean; onLogin: (session: Session) => void; notice: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function signIn(email: string, password: string) {
    setBusy(true)
    setError('')
    try {
      onLogin(await login(email, password))
    } catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    void signIn(email, password)
  }
  return <main className="login-layout"><aside className="login-side"><Brand />
    <div className="login-feature"><HeroArt /><h2>A clear view of the work ahead.</h2>
      <p>Manage client work, keep deadlines in sight, and give your team one place to find their assignments.</p></div>
    <span>PARTT Workspace</span>
  </aside><div className="login-main"><div className="login-card">
    <div className="mobile-brand"><Brand /></div>
    <h1>Sign in to Partt</h1><p>Use your workspace account to get started.</p>
    {notice && <p className="connection-status" role="status">{notice}</p>}
    <form className="editor-form" onSubmit={submit}>
      <label>Email address<input required type="email" autoComplete="username" placeholder="name@example.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label>Password<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}<ArrowRight size={17} /></Button>
    </form>
    {demo && <div className="login-demo"><p>Explore the demo workspace</p>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => signIn(adminDemo, demoPassword)}>Admin demo</Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => signIn('manager@partt.test', demoPassword)}>Manager demo</Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => signIn('olivia@partt.test', demoPassword)}>Employee demo</Button>
    </div>}
  </div></div></main>
}

const primaryMetrics = [
  { key: 'open', icon: ClipboardList, tone: 'violet', hint: 'Across active assignments' },
  { key: 'urgent', icon: Flag, tone: 'red', hint: 'Needs immediate attention' },
  { key: 'overdue', icon: CircleAlert, tone: 'amber', hint: 'Past their deadline' },
  { key: 'upcoming', icon: CalendarCheck2, tone: 'blue', hint: 'Within the next 7 days' },
] as const
const employeeMetrics = [
  primaryMetrics[2],
  { key: 'today', icon: CalendarDays, tone: 'violet', hint: 'Due by the end of today' },
  primaryMetrics[3],
  { key: 'completed', icon: CheckCircle2, tone: 'green', hint: 'Finished assignments' },
] as const
const extraMetrics: Metric[] = ['total', 'completed', 'today', 'tomorrow', 'noDeadline', 'unassigned']

function Overview({ user, dashboard, employee, onMetric, onTasks }: {
  user: Account; dashboard: Dashboard; employee: boolean
  onMetric: (metric: Metric) => void; onTasks: () => void
}) {
  const cards = employee ? employeeMetrics : primaryMetrics
  return <>
    <section className="welcome">
      <div className="welcome-copy"><span className="welcome-kicker"><Sparkles size={14} /> {employee ? 'YOUR WORKSPACE' : 'WORKSPACE OVERVIEW'}</span>
        <h2>Welcome back, {user.name.split(' ')[0]}.</h2>
        <p>{employee ? 'Here’s what’s on your list and what’s coming up next.' : 'Here’s what’s happening across your workspace today.'}</p>
        <Button variant="ghost" size="sm" onClick={onTasks}>{employee ? 'View my tasks' : 'View all tasks'} <ArrowRight size={15} /></Button>
      </div>
      <div className="brand-banner-art" aria-hidden="true"><img src="/brand/mark.svg" alt="" /></div>
    </section>
    <div className="metric-grid">{cards.map(({ key, icon: Icon, tone, hint }) =>
      <button className="metric" key={key} onClick={() => onMetric(key)}>
        <span className={`metric-icon metric-${tone}`}><Icon size={20} /></span><ArrowUpRight className="metric-arrow" size={17} />
        <span className="metric-label">{metricLabels[key]}</span><strong>{dashboard.counts[key]}</strong><small>{hint}</small>
      </button>)}
    </div>
    <div className="extra-metrics">{(employee ? ['noDeadline'] as Metric[] : extraMetrics).map(key =>
      <button key={key} onClick={() => onMetric(key)}><span>{metricLabels[key]}</span><strong>{dashboard.counts[key]}</strong></button>)}</div>
  </>
}

function ProgressPanel({ title, items, workload, onSelect }: {
  title: string; items: Progress[]; workload?: boolean; onSelect: (item: Progress) => void
}) {
  return <section className="panel progress-panel"><div className="panel-heading"><h2>{title}</h2></div>
    {items.length ? <div className="progress-list">{items.map(item => <button key={item.id} onClick={() => onSelect(item)}>
      <span>{item.name}<small>{workload ? `${item.total - item.completed} open · ${item.total} total` : `${item.completed} / ${item.total} complete`}</small></span>
      <progress max={item.total || 1} value={item.completed} /><ChevronRight size={15} />
    </button>)}</div> : <div className="empty"><p>No records yet.</p></div>}
  </section>
}

function Workspace({ user, onSession, theme, onTheme }: {
  user: Account; onSession: (session: Session, notice?: string) => void; theme: string; onTheme: () => void
}) {
  const employee = user.role === 'EMPLOYEE'
  const admin = user.role === 'ADMIN'
  const [requested, setRequested] = useState(currentPage)
  const permitted = !(employee && ['clients', 'team'].includes(requested)) && (admin || requested !== 'drive')
  const page = permitted ? requested : 'dashboard'
  const wallOpen = page === 'wall'
  const calendarOpen = page === 'calendar'
  const [tasks, setTasks] = useState<Task[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [team, setTeam] = useState<Account[]>([])
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState('')
  const [actionError, setActionError] = useState('')
  const [toast, setToast] = useState('')
  const [filter, setFilter] = useState<TaskFilter>('all')
  const [status, setStatus] = useState<Status | ''>('')
  const [priority, setPriority] = useState<Priority | ''>('')
  const [sort, setSort] = useState<Sort>('deadline')
  const [clientFilter, setClientFilter] = useState<number | null>(null)
  const [assigneeFilter, setAssigneeFilter] = useState<Pick<Account, 'id' | 'name'> | null>(null)
  const [query, setQuery] = useState('')
  const [pageNumber, setPageNumber] = useState(1)
  const [editor, setEditor] = useState<Task | null | undefined>()
  const [clientEditor, setClientEditor] = useState<Client | null | undefined>()
  const [accountEditor, setAccountEditor] = useState<Account | null | undefined>()
  const [importing, setImporting] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('partt-sidebar') === 'collapsed')
  const [mobileMenu, setMobileMenu] = useState(false)
  const [reload, setReload] = useState(0)
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const navigate = () => setRequested(currentPage())
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        search.current?.focus()
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 4500)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (wallOpen) return
    let active = true
    const load = async () => {
      try {
        const [tasks, dashboard, clients, team, session] = await Promise.all([
          api<Task[]>('/tasks'), api<Dashboard>('/dashboard'),
          employee ? Promise.resolve([]) : api<Client[]>('/clients'),
          employee ? Promise.resolve([]) : api<Account[]>('/employees'),
          employee && calendarOpen ? getSession() : null,
        ])
        if (active) {
          setTasks(tasks); setDashboard(dashboard); setClients(clients); setTeam(team); setFailure('')
          if (session) onSession(session)
        }
      } catch (error) {
        if (active && error instanceof ApiError && error.status === 401) {
          try { onSession(await getSession(), 'Sign in to continue.') } catch { setFailure(message(error)) }
        } else if (active) setFailure(message(error))
      } finally { if (active) setLoading(false) }
    }
    void load()
    return () => { active = false }
  }, [employee, reload, onSession, wallOpen, calendarOpen])

  useEffect(() => {
    if (!calendarOpen) return
    const refreshCalendar = () => setReload(value => value + 1)
    window.addEventListener('focus', refreshCalendar)
    const timer = window.setInterval(refreshCalendar, 60_000)
    return () => { clearInterval(timer); window.removeEventListener('focus', refreshCalendar) }
  }, [calendarOpen])

  function reset() {
    setFilter('all'); setStatus(''); setPriority(''); setClientFilter(null); setAssigneeFilter(null); setQuery(''); setPageNumber(1)
  }

  function go(target: Page, clear = true) {
    if (clear) reset()
    if (window.location.hash !== '#' + target) window.location.hash = target
    setRequested(target)
    setMobileMenu(false)
  }

  function openMetric(key: Metric) {
    go('tasks')
    setFilter(key === 'total' ? 'all' : key)
  }

  async function signOut() {
    try { onSession(await logout()); window.location.hash = '' }
    catch (error) { setActionError(message(error)) }
  }

  async function changeStatus(task: Task, nextStatus: Status) {
    if (task.status === nextStatus) return
    setActionError('')
    try {
      await api<Task>(`/tasks/${task.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) })
      setReload(value => value + 1)
      setToast('Status updated.')
    } catch (error) { setActionError(message(error)) }
  }

  async function changeDeadline(task: Task, deadline: string | null) {
    if (task.deadline === deadline) return
    setActionError('')
    try {
      const saved = await api<Task>(`/tasks/${task.id}/details`, {
        method: 'PATCH', body: JSON.stringify({ changeDeadline: true, deadline }),
      })
      setTasks(items => items.map(item => item.id === saved.id ? saved : item))
      setReload(value => value + 1)
      setToast(deadline ? 'Deadline moved to ' + dueLabel(deadline) + '.' : 'Deadline removed.')
    } catch (error) {
      setActionError(message(error))
      setReload(value => value + 1)
    }
  }

  const title = page === 'tasks' && employee ? 'My tasks' : titles[page]
  const today = dashboard?.businessDate ?? dateKey(new Date())
  const visible = searchTasks(tasks, query, status, filter, today, clientFilter, assigneeFilter?.id ?? null, sort)
    .filter(task => !priority || task.priority === priority)
  const clientOptions = employee
    ? [...new Map(tasks.filter(task => task.clientId !== null).map(task => [task.clientId!, { id: task.clientId!, name: task.clientName! }])).values()]
    : clients
  const people = [...new Map([...team.filter(person => person.role === 'EMPLOYEE'), ...tasks.flatMap(task => task.assignees)].map(person => [person.id, person])).values()]
    .sort((a, b) => a.name.localeCompare(b.name))
  const projectPersonFilters = {
    clients: clientOptions, people, client: clientFilter, assigneeId: assigneeFilter?.id ?? null,
    onClient: (id: number | null) => { setClientFilter(id); setPageNumber(1) },
    onPerson: (id: number | null) => { setAssigneeFilter(people.find(person => person.id === id) ?? null); setPageNumber(1) },
  }
  async function openTask(task: Task) {
    if (employee) {
      try {
        const session = await getSession()
        onSession(session)
        if (session.user?.id !== user.id) return
      } catch (error) { setActionError(message(error)); return }
    }
    setEditor(task)
  }
  const refresh = () => setReload(value => value + 1)
  const navItem = ({ id, label, icon: Icon }: typeof navigation[number]) =>
    <button key={id} className={`nav-link ${page === id ? 'selected' : ''}`} title={employee && id === 'tasks' ? 'My tasks' : label}
      onClick={() => go(id)} aria-current={page === id ? 'page' : undefined}>
      <Icon size={19} /><span>{employee && id === 'tasks' ? 'My tasks' : label}</span>
    </button>

  if (wallOpen) return <WallDisplay employee={employee} dark={theme === 'dark'} onTheme={onTheme} onExit={() => go('dashboard')} />
  return <div className={`app-shell ${collapsed ? 'shell-collapsed' : ''}`}>
    {mobileMenu && <button className="mobile-overlay" onClick={() => setMobileMenu(false)} aria-label="Close navigation" />}
    <aside className={`sidebar ${mobileMenu ? 'mobile-open' : ''}`}>
      <div className="sidebar-brand"><Brand /><button aria-label="Close navigation" className="sidebar-mobile-close" onClick={() => setMobileMenu(false)}><X size={20} /></button></div>
      <nav aria-label="Workspace navigation">
        <p className="nav-label">WORKSPACE</p>
        {navigation.slice(0, 6).filter(item => !employee || (item.id !== 'clients' && item.id !== 'team')).map(navItem)}
        <p className="nav-label nav-divider">PREFERENCES</p>
        {navigation.slice(6).filter(item => admin || item.id !== 'drive').map(navItem)}
      </nav>
      <div className="sidebar-bottom">
        <button className="sidebar-collapse" onClick={() => {
          setCollapsed(!collapsed); localStorage.setItem('partt-sidebar', collapsed ? '' : 'collapsed')
        }} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}<span>Collapse sidebar</span>
        </button>
        <div className="sidebar-user">
          <button onClick={() => go('profile')} className="sidebar-profile" title="My profile"><Avatar person={user} />
            <span><strong>{user.name}</strong><small>{roleLabels[user.role]}</small></span></button>
          <button className="sidebar-logout" onClick={signOut} title="Sign out" aria-label="Sign out"><LogOut size={17} /></button>
        </div>
      </div>
    </aside>
    <div className="workspace-shell">
      <header className="topbar">
        <div className="breadcrumbs">
          <Button variant="ghost" size="icon" className="mobile-toggle" aria-label="Open navigation" onClick={() => setMobileMenu(true)}><Menu size={22} /></Button>
          <span>Workspace</span><ChevronRight size={14} /><strong>{title}</strong>
        </div>
        <div className="top-actions">
          <label className="global-search"><Search size={17} /><input ref={search} aria-label="Search tasks" placeholder="Search tasks…" value={query} onChange={e => {
            if (page !== 'tasks') go('tasks')
            setQuery(e.target.value); setPageNumber(1)
          }} />{query ? <button aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button> : <kbd>Ctrl K</kbd>}</label>
          <Button variant="ghost" size="icon" className="theme-toggle" onClick={onTheme} aria-label={theme === 'dark' ? 'Use light mode' : 'Use dark mode'}>
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </Button>
          {!employee && <Button className="quick-create" onClick={() => setEditor(null)}><Plus size={17} /><span>New task</span></Button>}
        </div>
      </header>
      <main className="workspace-content">
        <div className="page-heading">
          <div><h1>{title}</h1><p>{page === 'dashboard' ? employee ? 'Your assignments and progress at a glance.' : 'A live view of tasks, deadlines, and team progress.'
            : page === 'tasks' || page === 'board' ? 'Track and organize work across every assignment.' : null}</p></div>
          <div className="heading-actions">
            {page === 'dashboard' && <Button variant="outline" onClick={() => go('wall')}><Monitor size={16} /> Wall display</Button>}
            {page === 'dashboard' && <span className="date-chip"><CalendarDays size={16} />{dueLabel(today, 'long')}</span>}
            {page === 'tasks' && !employee && <Button variant="outline" onClick={() => setImporting(true)}><FileUp size={16} /> Import CSV</Button>}
            {page === 'clients' && <Button onClick={() => setClientEditor(null)}><Plus size={17} /> New client</Button>}
          </div>
        </div>
        {actionError && <p className="form-error alert-banner" role="alert">{actionError}<button onClick={() => setActionError('')} aria-label="Dismiss error"><X size={18} /></button></p>}
        {loading ? <div className="panel empty" role="status">Loading workspace…</div> : failure ? <div className="panel empty">
          <p className="form-error" role="alert">{failure}</p><Button onClick={refresh}>Retry</Button>
        </div> : <>
          {page === 'dashboard' && dashboard && <Overview user={user} dashboard={dashboard} employee={employee} onMetric={openMetric} onTasks={() => go('tasks')} />}
          {(page === 'dashboard' || page === 'tasks' || page === 'board') && <TaskList
            tasks={visible} filter={filter} onFilter={value => { setFilter(value); setPageNumber(1) }}
            status={status} onStatus={value => { setStatus(value); setPageNumber(1) }}
            priority={priority} onPriority={value => { setPriority(value); setPageNumber(1) }}
            sort={sort} onSort={value => { setSort(value); setPageNumber(1) }}
            {...projectPersonFilters} reset={reset} page={pageNumber} onPage={setPageNumber}
            today={today} employee={employee} board={page === 'board'} count={tasks.length}
            title={page === 'dashboard' ? employee ? 'My task overview' : 'Task overview' : page === 'board' ? 'Tasks by status' : title}
            onOpen={openTask} onAdd={employee ? undefined : () => setEditor(null)} onChangeStatus={changeStatus} />}
          {page === 'dashboard' && dashboard && !employee && <div className="overview-progress">
            <ProgressPanel title="Employee workload" items={dashboard.workload} workload onSelect={person => { go('tasks'); setAssigneeFilter(person) }} />
            <ProgressPanel title="Progress by client" items={dashboard.clients} onSelect={client => { go('tasks'); setClientFilter(client.id) }} />
          </div>}
          {page === 'calendar' && <TeamCalendar user={user} tasks={tasks} onOpen={openTask} onDeadline={changeDeadline} />}
          {page === 'clients' && <Clients clients={clients} tasks={tasks} filters={projectPersonFilters} onEdit={setClientEditor} onOpenTask={setEditor}
            onViewTasks={client => { go('tasks', false); setClientFilter(client.id); setPageNumber(1) }} />}
          {page === 'team' && <Team team={team} tasks={tasks} admin={admin} onEdit={setAccountEditor} onNew={() => setAccountEditor(null)}
            onTasks={person => { go('tasks'); setAssigneeFilter(person) }} />}
          {page === 'profile' && <Profile user={user} onChange={session => onSession(session, 'Password changed. Sign in with your new password.')} />}
          {page === 'drive' && <DriveSettings />}
          {page === 'settings' && <section className="panel settings-panel"><div className="panel-heading"><div><h2>Workspace preferences</h2><p>Appearance, account settings, and connected services.</p></div></div>
            <div className="preferences"><span><strong>Appearance</strong><small>Current theme · {theme}</small></span><Button variant="outline" onClick={onTheme}>{theme === 'light' ? 'Use dark mode' : 'Use light mode'}</Button></div>
            <div className="preferences"><span><strong>My profile</strong><small>Account details and password</small></span><Button variant="outline" onClick={() => go('profile')}>Open profile <ArrowDownRight size={15} /></Button></div>
            {admin && <div className="preferences"><span><strong>Google Drive</strong><small>Attachment storage and access</small></span><Button variant="outline" onClick={() => go('drive')}>Manage integration <ArrowDownRight size={15} /></Button></div>}
          </section>}
        </>}
      </main>
    </div>
    {editor !== undefined && <TaskEditor key={editor?.id ?? 'new'} task={editor} actor={user} manage={!employee} employees={team} clients={clients}
      initialClient={clientFilter} onClose={() => setEditor(undefined)} onSaved={refresh} onDeleted={refresh} notify={setToast} />}
    {clientEditor !== undefined && <ClientEditor client={clientEditor} onClose={() => setClientEditor(undefined)} onSaved={refresh} notify={setToast} />}
    {accountEditor !== undefined && <TeamEditor person={accountEditor} onClose={() => setAccountEditor(undefined)} onSaved={refresh} notify={setToast} />}
    {importing && <CsvImport onClose={() => setImporting(false)} onImported={refresh} notify={setToast} />}
    {toast && <div className="toast" role="status"><CheckCircle2 size={19} />{toast}<button aria-label="Dismiss notification" onClick={() => setToast('')}><X size={16} /></button></div>}
  </div>
}

export function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [theme, setTheme] = useState(localStorage.getItem('partt-theme') === 'dark' ? 'dark' : 'light')
  const changeSession = useRef((session: Session, notice = '') => { setSession(session); setNotice(notice) }).current

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('partt-theme', theme)
  }, [theme])

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        let current = await getSession()
        if (!current.user && current.demo && import.meta.env.VITE_DEMO_AUTO_LOGIN === 'true'
            && !new URLSearchParams(window.location.search).has('signIn') && !sessionStorage.getItem('partt-demo-entered')) {
          sessionStorage.setItem('partt-demo-entered', 'true')
          current = await login(adminDemo, demoPassword).catch(() => current)
        }
        if (active) { setSession(current); setError('') }
      } catch (error) { if (active) setError(message(error)) }
    }
    void load()
    return () => { active = false }
  }, [attempt])

  useEffect(() => {
    let active = true
    const expired = () => {
      void getSession().then(next => { if (active) changeSession(next, 'Sign in to continue.') }).catch(() => {})
    }
    window.addEventListener('partt-session-expired', expired)
    return () => { active = false; window.removeEventListener('partt-session-expired', expired) }
  }, [changeSession])

  if (!session) return <main className="initial-loading"><Brand />
    {error ? <><p role="alert">{error}</p><Button onClick={() => setAttempt(value => value + 1)}>Retry</Button></> : <p role="status">Loading workspace…</p>}
  </main>
  if (!session.user) return <Login demo={session.demo} onLogin={changeSession} notice={notice} />
  return <Workspace key={session.user.id} user={session.user} onSession={changeSession} theme={theme} onTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')} />
}
