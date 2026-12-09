import type { Metric, Priority, Status, Task } from './types'

export const statusLabels: Record<Status, string> = {
  TODO: 'To do', IN_PROGRESS: 'In progress', TO_DISCUSS: 'To discuss', WAITING: 'Waiting', DONE: 'Done',
}
export const priorityLabels: Record<Priority, string> = {
  URGENT: 'Urgent', HIGH: 'High', NORMAL: 'Normal', LOW: 'Low',
}
export const metricLabels: Record<Metric, string> = {
  total: 'Total tasks', open: 'Open tasks', completed: 'Completed', overdue: 'Overdue', today: 'Due today',
  tomorrow: 'Due tomorrow', upcoming: 'Upcoming', urgent: 'Urgent', noDeadline: 'No deadline', unassigned: 'Unassigned',
}
export type TaskFilter = 'all' | Exclude<Metric, 'total'>

const businessDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Amman', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function dateKey(date: Date) {
  return businessDate.format(date)
}

export function shiftDate(date: string, days: number) {
  const value = new Date(date + 'T12:00:00Z')
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

export function relativeDeadline(deadline: string, today: string) {
  const days = (Date.parse(deadline) - Date.parse(today)) / 86_400_000
  if (days === 0) return 'Due today'
  if (days === 1) return 'Due tomorrow'
  if (days < 0) return `${-days} ${days === -1 ? 'day' : 'days'} overdue`
  return `${days} days remaining`
}

export function dueLabel(deadline: string | null, style: 'short' | 'long' = 'short') {
  if (!deadline) return '—'
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Amman', month: style, day: 'numeric',
    ...(style === 'long' ? { weekday: 'long' } : {}),
    ...(deadline.slice(0, 4) !== dateKey(new Date()).slice(0, 4) ? { year: 'numeric' } : {}),
  }).format(new Date(deadline + 'T12:00:00Z'))
}

export function matchesMetric(task: Task, metric: TaskFilter, today: string, tomorrow: string, through: string) {
  if (metric === 'all') return true
  if (metric === 'completed') return task.status === 'DONE'
  if (task.status === 'DONE') return false
  switch (metric) {
    case 'open': return true
    case 'overdue': return task.deadline !== null && task.deadline < today
    case 'today': return task.deadline === today
    case 'tomorrow': return task.deadline === tomorrow
    case 'upcoming': return task.deadline !== null && task.deadline >= today && task.deadline <= through
    case 'urgent': return task.priority === 'URGENT'
    case 'noDeadline': return task.deadline === null
    case 'unassigned': return task.assignees.length === 0
  }
}

export type Sort = 'deadline' | 'deadline-desc' | 'priority' | 'status' | 'client' | 'updated'
const priorities = Object.keys(priorityLabels)
const statuses = Object.keys(statusLabels)

export function searchTasks(tasks: Task[], query: string, status: Status | '', metric: TaskFilter,
  today: string, client: number | null, assignee: number | null, sort: Sort) {
  const term = query.trim().toLowerCase()
  const tomorrow = shiftDate(today, 1)
  const through = shiftDate(today, 7)
  const filtered = tasks.filter(task =>
    (!status || task.status === status) && (client === null || task.clientId === client) &&
    (assignee === null || task.assignees.some(person => person.id === assignee)) &&
    matchesMetric(task, metric, today, tomorrow, through) &&
    (!term || [task.title, task.description, task.notes, task.clientName ?? '', ...task.assignees.map(person => person.name)]
      .some(text => text.toLowerCase().includes(term))))
  const byDate = (a: Task, b: Task) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') || b.id - a.id
  return filtered.sort((a, b) => {
    switch (sort) {
      case 'deadline-desc': return (b.deadline ?? '').localeCompare(a.deadline ?? '') || b.id - a.id
      case 'priority': return priorities.indexOf(a.priority) - priorities.indexOf(b.priority) || byDate(a, b)
      case 'status': return statuses.indexOf(a.status) - statuses.indexOf(b.status) || byDate(a, b)
      case 'client': return (a.clientName ?? '').localeCompare(b.clientName ?? '') || byDate(a, b)
      case 'updated': return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
      default: return byDate(a, b)
    }
  })
}
