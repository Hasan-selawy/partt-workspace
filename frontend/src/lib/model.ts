import type { Priority, Role, Status, Task } from '../types'
import { agoDay, dn, pl } from './time'

export const STATUS: { id: Status; name: string; cls: string }[] = [
  { id: 'TODO', name: 'To do', cls: 'todo' }, { id: 'IN_PROGRESS', name: 'In progress', cls: 'prog' },
  { id: 'TO_DISCUSS', name: 'To discuss', cls: 'discuss' }, { id: 'WAITING', name: 'Waiting', cls: 'wait' },
  { id: 'DONE', name: 'Done', cls: 'done' },
]
export const PRI: { id: Priority; name: string; cls: string }[] = [
  { id: 'LOW', name: 'Low', cls: 'low' }, { id: 'NORMAL', name: 'Normal', cls: 'normal' },
  { id: 'HIGH', name: 'High', cls: 'high' }, { id: 'URGENT', name: 'Urgent', cls: 'urgent' },
]
export const ROLES: { id: Role; name: string; text: string }[] = [
  { id: 'EMPLOYEE', name: 'Employee', text: 'Works on their own tasks. You can let them see all tasks and clients below' },
  { id: 'MANAGER', name: 'Manager', text: 'Sees everyone, creates and assigns tasks, manages clients, and can be assigned tasks' },
  { id: 'ADMIN', name: 'Administrator', text: 'Everything, plus accounts and Google Drive' },
]
export const sOf = (id: Status) => STATUS.find(s => s.id === id)!
export const sName = (id: Status) => sOf(id).name
export const pOf = (id: Priority) => PRI.find(p => p.id === id)!
export const pName = (id: Priority) => pOf(id).name
export const pN = (id: Priority) => PRI.findIndex(p => p.id === id)
export const rName = (id: Role) => ROLES.find(r => r.id === id)!.name

export const open_ = (t: Task) => t.status !== 'DONE'
export const left = (t: Task, today: string) => t.deadline == null ? null : dn(t.deadline) - dn(today)
export const late = (t: Task, today: string) => open_(t) && t.deadline != null && left(t, today)! < 0
export type Tone = 'done' | 'none' | 'late' | 'today' | 'soon' | 'ok'
export function tone(t: Task, today: string): Tone {
  if (!open_(t)) return 'done'
  const d = left(t, today)
  return d == null ? 'none' : d < 0 ? 'late' : d === 0 ? 'today' : d === 1 ? 'soon' : 'ok'
}
const doneTxt = (t: Task) => {
  const a = t.completedAt ? agoDay(t.completedAt) : ''
  return 'Done ' + (a === 'Today' || a === 'Yesterday' ? a.toLowerCase() : a)
}
export function remain(t: Task, today: string) {
  if (!open_(t)) return doneTxt(t).trim()
  const d = left(t, today)
  return d == null ? 'No deadline' : d < 0 ? `${pl(-d, 'day')} overdue` : d === 0 ? 'Due today' : d === 1 ? 'Due tomorrow' : `${d} days left`
}
export const byUrg = (a: Task, b: Task) =>
  (a.deadline == null ? 1e9 : dn(a.deadline)) - (b.deadline == null ? 1e9 : dn(b.deadline)) || pN(b.priority) - pN(a.priority) || b.id - a.id

export function count(ts: Task[], today: string) {
  const o = ts.filter(open_)
  return {
    all: ts.length, open: o.length, prog: ts.filter(t => t.status === 'IN_PROGRESS').length, done: ts.length - o.length,
    late: o.filter(t => late(t, today)).length, today: o.filter(t => left(t, today) === 0).length,
    urgent: o.filter(t => t.priority === 'URGENT').length,
    next: o.filter(t => t.deadline != null && left(t, today)! >= 0).sort(byUrg)[0] as Task | undefined,
  }
}
export const loadWord = (n: number) => n >= 7 ? 'Heavy' : n >= 4 ? 'Steady' : n >= 1 ? 'Light' : 'Free'

/** Task filter state for one list. A client id of 0 means "no client". */
export type Due = 'any' | 'late' | 'today' | 'tomorrow' | 'week' | 'none'
export type Scope = 'open' | 'done' | 'all'
export type TF = {
  q: string; client: number[]; who: number[]; status: Status[]; pri: Priority[]; due: Due; scope: Scope
  group: 'none' | 'who' | 'client' | 'status' | 'due'; sort: string; dir: 1 | -1; page: number; sel: number[]
}
export const blankT = (): TF => ({ q: '', client: [], who: [], status: [], pri: [], due: 'any', scope: 'open', group: 'none', sort: 'due', dir: 1, page: 0, sel: [] })
export const DUES: [Due, string][] = [['any', 'Any deadline'], ['late', 'Overdue'], ['today', 'Due today'], ['tomorrow', 'Due tomorrow'], ['week', 'Next 7 days'], ['none', 'No deadline']]
export function inDue(t: Task, d: Due, today: string) {
  if (d === 'any') return true
  if (d === 'none') return t.deadline == null
  if (t.deadline == null || !open_(t)) return false
  const n = left(t, today)!
  return d === 'late' ? n < 0 : d === 'today' ? n === 0 : d === 'tomorrow' ? n === 1 : n >= 0 && n <= 7
}
export const text = (t: Task) => [t.title, t.clientName ?? '', ...t.assignees.map(p => p.name)].join(' ').toLowerCase()
export const applyF = (ts: Task[], f: TF, today: string) => ts.filter(t =>
  (!f.q || text(t).includes(f.q.toLowerCase())) && (!f.client.length || f.client.includes(t.clientId ?? 0))
  && (!f.who.length || f.who.some(w => t.assignees.some(p => p.id === w))) && (!f.status.length || f.status.includes(t.status))
  && (!f.pri.length || f.pri.includes(t.priority)) && inDue(t, f.due, today))
export const nF = (f: TF) => f.client.length + f.who.length + f.status.length + f.pri.length + (f.due !== 'any' ? 1 : 0) + (f.q ? 1 : 0)
export const cleared = (f: TF): TF => ({ ...f, q: '', client: [], who: [], status: [], pri: [], due: 'any', page: 0, sel: [] })

export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(w => [...w][0] ?? '').join('').toUpperCase() || '?'
export const cx = (...a: unknown[]) => a.filter(Boolean).join(' ')
