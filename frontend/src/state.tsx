import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, getSession, message } from './api'
import { dateKey } from './dashboard'
import { blankT, sName, type TF } from './lib/model'
import { fmtDay } from './lib/time'
import type { Account, Attachment, Client, Dashboard, Person, Session, Status, Task, TaskInput } from './types'
import { useUI } from './ui/layers'
import { onUploaded } from './uploads'

export type Mode = 'light' | 'dark' | 'system'
export type SidebarColor = 'navy' | 'ivory' | 'red'
export type FormCtx = Partial<Pick<TaskInput, 'clientId' | 'deadline' | 'status' | 'assigneeIds'>>
export type Changes = Partial<TaskInput>
export type ClientRef = { id: number; name: string; archived: boolean }

type Prefs = { mode: Mode; setMode: (m: Mode) => void; dark: boolean; collapsed: boolean; setCollapsed: (v: boolean) => void; sidebar: SidebarColor; setSidebar: (v: SidebarColor) => void }
const PrefCtx = createContext<Prefs | null>(null)
export const usePrefs = () => useContext(PrefCtx)!

const prefersDark = () => matchMedia('(prefers-color-scheme: dark)').matches
export function PrefsProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<Mode>(() => {
    const saved = localStorage.getItem('partt-mode') ?? localStorage.getItem('partt-theme')
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  })
  const [system, setSystem] = useState(prefersDark)
  const [collapsed, setCollapsedState] = useState(() => localStorage.getItem('partt-col') === '1')
  const [sidebar, setSidebarState] = useState<SidebarColor>(() => (localStorage.getItem('partt-sidebar-color') as SidebarColor) || 'navy')
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)'), change = () => setSystem(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    const root = document.documentElement
    root.removeAttribute('data-theme')
    if (mode === 'system') root.removeAttribute('data-mode'); else root.setAttribute('data-mode', mode)
    localStorage.setItem('partt-mode', mode)
    localStorage.removeItem('partt-theme')
  }, [mode])
  const value: Prefs = {
    mode, setMode: setModeState, dark: mode === 'system' ? system : mode === 'dark',
    collapsed, setCollapsed: v => { setCollapsedState(v); localStorage.setItem('partt-col', v ? '1' : '') },
    sidebar, setSidebar: v => { setSidebarState(v); localStorage.setItem('partt-sidebar-color', v) },
  }
  return <PrefCtx.Provider value={value}>{children}</PrefCtx.Provider>
}

export type WS = {
  user: Account; manager: boolean; admin: boolean; seeAll: boolean; demo: boolean; today: string
  tasks: Task[]; clients: ClientRef[]; clientRecords: Client[]; team: Account[]; files: Attachment[]
  loading: boolean; failure: string; stale: boolean; reload: (quiet?: boolean) => Promise<void>
  route: string; go: (route: string) => void
  filter: (key: string) => TF; setFilter: (key: string, f: TF | ((f: TF) => TF)) => void; openTasks: (f: Partial<TF>) => void
  openId: number | null; openTask: (id: number | null) => void
  form: { task?: Task; ctx?: FormCtx } | null; newTask: (ctx?: FormCtx) => void; editTask: (t: Task) => void; closeForm: () => void
  search: boolean; setSearch: (v: boolean) => void
  assignable: Account[]; person: (name: string) => Person; filesOf: (taskId: number) => Attachment[]
  canEdit: (t: Task) => boolean; canStatus: (t: Task) => boolean; canDeadline: (t: Task) => boolean
  canPriority: (t: Task) => boolean; canNotes: (t: Task) => boolean
  setStatus: (t: Task, s: Status, o?: { quiet?: boolean }) => Promise<void>
  update: (t: Task, changes: Changes, o?: { quiet?: boolean; msg?: string; undo?: boolean }) => Promise<Task | null>
  removeTasks: (ids: number[]) => Promise<void>
  upsert: (t: Task) => void; setFiles: (f: (files: Attachment[]) => Attachment[]) => void
  setClientRecords: (f: (c: Client[]) => Client[]) => void; setTeam: (f: (a: Account[]) => Account[]) => void
  onSession: (s: Session, notice?: string) => void; refreshUser: () => Promise<Account | null>
}
const Ctx = createContext<WS | null>(null)
export const useWS = () => useContext(Ctx)!

export const inputOf = (t: Task): TaskInput => ({
  title: t.title, description: t.description, notes: t.notes, clientId: t.clientId, deadline: t.deadline,
  priority: t.priority, status: t.status, assigneeIds: t.assignees.map(p => p.id),
})

const MANAGER_ONLY = ['team']
const SEE_ALL = ['tasks', 'clients']
export const homeRoute = (manager: boolean) => manager ? 'dashboard' : 'my-tasks'
const LEGACY: Record<string, string> = { drive: 'setup-drive', profile: 'setup-account', settings: 'app-settings' }
type Access = { manager: boolean; seeAll: boolean; assignable: boolean }
function resolve(hash: string, a: Access) {
  const raw = hash.replace(/^#/, ''), r = LEGACY[raw] ?? raw, home = homeRoute(a.manager)
  if (!r) return home
  if (r.startsWith('client-')) return a.seeAll ? r : home
  if (r.startsWith('person-')) return a.manager ? r : home
  if (r.startsWith('setup-')) return r
  if (r === 'my-tasks') return a.assignable ? r : home
  if (MANAGER_ONLY.includes(r)) return a.manager ? r : home
  if (SEE_ALL.includes(r)) return a.seeAll ? r : home
  return ['dashboard', 'board', 'calendar', 'files', 'app-settings', 'wall'].includes(r) ? r : home
}

export function WorkspaceProvider({ session, onSession, children }: { session: Session; onSession: (s: Session, notice?: string) => void; children: ReactNode }) {
  const { toast } = useUI()
  const [user, setUser] = useState(session.user!)
  const manager = user.role !== 'EMPLOYEE', admin = user.role === 'ADMIN', seeAll = manager || user.viewAll
  const access = useMemo<Access>(() => ({ manager, seeAll, assignable: !admin }), [manager, seeAll, admin])
  const [tasks, setTasks] = useState<Task[]>([])
  const [clientRecords, setClientRecords] = useState<Client[]>([])
  const [team, setTeam] = useState<Account[]>([])
  const [files, setFiles] = useState<Attachment[]>([])
  const [today, setToday] = useState(dateKey(new Date()))
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState('')
  const [stale, setStale] = useState(false)
  const [route, setRoute] = useState(() => resolve(location.hash, access))
  const [filters, setFilters] = useState<Record<string, TF>>({})
  const [openId, setOpenId] = useState<number | null>(null)
  const [form, setForm] = useState<WS['form']>(null)
  const [search, setSearch] = useState(false)
  const busy = useRef(false)

  const reload = useCallback(async (quiet = false) => {
    if (busy.current) return
    busy.current = true
    try {
      const [t, d, c, people, f] = await Promise.all([
        api<Task[]>('/tasks'), api<Dashboard>('/dashboard'),
        seeAll ? api<Client[]>('/clients') : Promise.resolve(null),
        manager ? api<Account[]>('/employees') : Promise.resolve(null),
        api<Attachment[]>('/attachments'),
      ])
      setTasks(t); setToday(d.businessDate); setFiles(f)
      if (c) setClientRecords(c)
      if (people) setTeam(people)
      setFailure(''); setStale(false)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        try { onSession(await getSession(), 'Sign in to continue.') } catch { setFailure(message(error)) }
      } else if (quiet) setStale(true)
      else setFailure(message(error))
    } finally { busy.current = false; setLoading(false) }
  }, [manager, seeAll, onSession])

  useEffect(() => { void reload() }, [reload])
  useEffect(() => {
    const soft = () => { if (document.visibilityState === 'visible') void reload(true) }
    const timer = window.setInterval(soft, 60_000)
    window.addEventListener('focus', soft)
    document.addEventListener('visibilitychange', soft)
    return () => { clearInterval(timer); window.removeEventListener('focus', soft); document.removeEventListener('visibilitychange', soft) }
  }, [reload])
  useEffect(() => onUploaded(file => {
    setFiles(all => [file, ...all.filter(x => x.id !== file.id)])
    setTasks(all => all.map(t => t.id === file.taskId ? { ...t, updatedAt: file.createdAt } : t))
  }), [])
  useEffect(() => {
    const change = () => {
      const next = resolve(location.hash, access)
      setRoute(current => {
        if (current !== next) { setOpenId(null); document.getElementById('main')?.scrollTo(0, 0) }
        return next
      })
      setSearch(false)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [access])

  const go = useCallback((r: string) => {
    if (location.hash.slice(1) !== r) location.hash = r
    else setRoute(resolve(r, access))
  }, [access])

  const clients = useMemo<ClientRef[]>(() => seeAll ? clientRecords
    : [...new Map(tasks.filter(t => t.clientId != null).map(t => [t.clientId!, { id: t.clientId!, name: t.clientName!, archived: false }])).values()]
      .sort((a, b) => a.name.localeCompare(b.name)), [seeAll, clientRecords, tasks])
  const directory = useMemo(() => {
    const map = new Map<string, Person>()
    for (const p of [user, ...team, ...tasks.flatMap(t => t.assignees)]) if (!map.has(p.name)) map.set(p.name, p)
    return map
  }, [user, team, tasks])
  const person = useCallback((name: string) => directory.get(name) ?? { id: 0, name, color: [...name].reduce((s, c) => s + c.charCodeAt(0), 0) % 6 }, [directory])
  const assignable = useMemo(() => team.filter(p => p.active && p.role !== 'ADMIN'), [team])
  const filesOf = useCallback((id: number) => files.filter(f => f.taskId === id), [files])

  const upsert = useCallback((t: Task) => setTasks(all => all.some(x => x.id === t.id) ? all.map(x => x.id === t.id ? t : x) : [t, ...all]), [])
  const mine = (t: Task) => t.assignees.some(p => p.id === user.id)
  const canEdit = (_t: Task) => manager
  const canStatus = (t: Task) => manager || mine(t)
  const canDeadline = (t: Task) => manager || (mine(t) && user.editDeadlines)
  const canPriority = (t: Task) => manager || (mine(t) && user.editPriorities)
  const canNotes = (t: Task) => manager || (user.editNotes && (mine(t) || user.viewAll))

  const fail = (error: unknown) => { toast(message(error), { bad: true }); void reload(true) }

  const setStatus: WS['setStatus'] = async (t, s, o = {}) => {
    if (t.status === s) return
    try {
      const saved = await api<Task>(`/tasks/${t.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: s }) })
      upsert(saved)
      if (!o.quiet) toast(s === 'DONE' ? `“${t.title}” is done` : `Moved to ${sName(s)}`, { undo: () => void setStatus(saved, t.status, { quiet: true }) })
    } catch (error) { fail(error) }
  }

  const update: WS['update'] = async (t, changes, o = {}) => {
    try {
      let saved: Task
      if (manager) {
        saved = await api<Task>(`/tasks/${t.id}`, { method: 'PUT', body: JSON.stringify({ ...inputOf(t), ...changes }) })
      } else {
        saved = await api<Task>(`/tasks/${t.id}/details`, { method: 'PATCH', body: JSON.stringify({
          status: changes.status !== undefined && changes.status !== t.status ? changes.status : undefined,
          ...('deadline' in changes && changes.deadline !== t.deadline ? { changeDeadline: true, deadline: changes.deadline } : {}),
          priority: changes.priority !== undefined && changes.priority !== t.priority ? changes.priority : undefined,
          notes: changes.notes !== undefined && changes.notes !== t.notes ? changes.notes : undefined,
        }) })
      }
      upsert(saved)
      if (o.msg) toast(o.msg, o.undo ? { undo: () => void update(saved, Object.fromEntries(Object.keys(changes).map(k => [k, inputOf(t)[k as keyof TaskInput]])), { quiet: true }) } : {})
      else if (!o.quiet && 'deadline' in changes) toast(changes.deadline ? `Deadline moved to ${fmtDay(changes.deadline)}` : 'Deadline removed')
      return saved
    } catch (error) { fail(error); return null }
  }

  const removeTasks: WS['removeTasks'] = async ids => {
    let gone = 0
    for (const id of ids) {
      try { await api(`/tasks/${id}`, { method: 'DELETE' }); gone++ } catch (error) { toast(message(error), { bad: true }) }
    }
    setTasks(all => all.filter(t => !ids.includes(t.id)))
    setFiles(all => all.filter(f => f.taskId == null || !ids.includes(f.taskId)))
    setOpenId(id => id !== null && ids.includes(id) ? null : id)
    setForm(null)
    if (gone) toast(gone === 1 ? 'Task deleted' : `${gone} tasks deleted`)
  }

  const refreshUser = async () => {
    try {
      const s = await getSession()
      if (!s.user || s.user.id !== user.id) { onSession(s, 'Sign in to continue.'); return null }
      setUser(s.user)
      return s.user
    } catch (error) { toast(message(error), { bad: true }); return null }
  }

  const value: WS = {
    user, manager, admin, seeAll, demo: session.demo, today, tasks, clients, clientRecords, team, files, loading, failure, stale, reload, route, go,
    filter: k => filters[k] ?? blankT(),
    setFilter: (k, f) => setFilters(all => ({ ...all, [k]: typeof f === 'function' ? f(all[k] ?? blankT()) : f })),
    openTasks: f => {
      const target = seeAll ? 'tasks' : 'mine'
      setFilters(all => ({ ...all, [target]: { ...blankT(), ...f } })); go(seeAll ? 'tasks' : 'my-tasks')
    },
    openId, openTask: id => { setOpenId(id); setSearch(false) },
    form, newTask: ctx => { if (manager) { setOpenId(null); setSearch(false); setForm({ ctx }) } },
    editTask: t => setForm({ task: t }), closeForm: () => setForm(null),
    search, setSearch, assignable, person, filesOf,
    canEdit, canStatus, canDeadline, canPriority, canNotes, setStatus, update, removeTasks, upsert, setFiles,
    setClientRecords, setTeam, onSession, refreshUser,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
