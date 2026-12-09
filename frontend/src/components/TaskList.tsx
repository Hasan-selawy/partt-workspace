import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Ellipsis, Flag, ListFilter, Plus } from 'lucide-react'
import { dueLabel, metricLabels, priorityLabels, relativeDeadline, statusLabels, type TaskFilter, type Sort } from '../dashboard'
import type { Priority, Status, Task } from '../types'
import { ProjectPersonFilters, type ProjectPersonFilterProps } from './ProjectPersonFilters'
import { TaskDragContext, TaskDropZone, TaskDragItem } from './TaskDrag'
import { Avatar } from './visuals'
import { Button } from './ui/button'

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`status status-${status.toLowerCase()}`}><i />{statusLabels[status]}</span>
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`priority priority-${priority.toLowerCase()}`}><Flag size={13} />{priorityLabels[priority]}</span>
}

export function Assignees({ task }: { task: Task }) {
  return <div className="avatar-stack">
    {task.assignees.slice(0, 3).map(person => <Avatar key={person.id} person={person} />)}
    {task.assignees.length > 3 && <span className="avatar tone-0" title={task.assignees.slice(3).map(person => person.name).join(', ')}>+{task.assignees.length - 3}</span>}
    {!task.assignees.length && <span className="muted">—</span>}
  </div>
}

export function TaskList({ tasks, filter, onFilter, status, onStatus, priority, onPriority, onOpen, onAdd, onChangeStatus,
  title, count, today, employee, board, sort, onSort, page, onPage, client, onClient, clients, reset, people, assigneeId, onPerson }: {
  tasks: Task[]; filter: TaskFilter; onFilter: (filter: TaskFilter) => void
  status: Status | ''; onStatus: (status: Status | '') => void
  priority: Priority | ''; onPriority: (priority: Priority | '') => void
  onOpen: (task: Task) => void; onAdd?: () => void; onChangeStatus: (task: Task, status: Status) => Promise<void>
  title: string; count: number; today: string; employee: boolean; board: boolean
  sort: Sort; onSort: (sort: Sort) => void; page: number; onPage: (page: number) => void
  reset: () => void
} & ProjectPersonFilterProps) {
  const tabs: TaskFilter[] = employee ? ['all', 'overdue', 'today', 'upcoming', 'noDeadline', 'completed']
    : ['all', 'urgent', 'overdue', 'upcoming']
  if (!tabs.includes(filter)) tabs.push(filter)
  const perPage = 10
  const lastPage = Math.max(1, Math.ceil(tasks.length / perPage))
  const currentPage = Math.min(page, lastPage)
  const pageTasks = tasks.slice((currentPage - 1) * perPage, currentPage * perPage)

  return <section className="panel task-panel" aria-label={title}>
    <div className="panel-heading">
      <div><h2>{title}</h2><p>{board ? 'Drag tasks between columns to change their status.' : employee ? 'Review your assignments and update your progress.' : 'Deadlines, priorities, and team assignments in one place.'}</p></div>
      {onAdd && <Button variant="outline" size="sm" onClick={onAdd}><Plus size={15} /> Add task</Button>}
    </div>
    <div className="task-toolbar">
      <div className="task-tabs" aria-label="Task filters">
        {tabs.map(key => <button key={key} className={filter === key ? 'active' : ''} aria-pressed={filter === key}
          onClick={() => onFilter(key)}>{key === 'all' ? 'All tasks' : metricLabels[key]}{key === 'all' && <span>{count}</span>}</button>)}
      </div>
      <label className="select-filter"><ListFilter size={15} />
        <select aria-label="Filter by status" value={status} onChange={event => onStatus(event.target.value as Status | '')}>
          <option value="">All statuses</option>
          {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select><ChevronDown size={13} />
      </label>
    </div>
    <div className="secondary-filters">
      <ProjectPersonFilters clients={clients} people={people} client={client} assigneeId={assigneeId} onClient={onClient} onPerson={onPerson} />
      <label>Priority <select value={priority} onChange={e => onPriority(e.target.value as Priority | '')}>
        <option value="">All priorities</option>{Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Sort <select value={sort} onChange={e => onSort(e.target.value as Sort)}>
        <option value="deadline">Deadline ↑</option><option value="deadline-desc">Deadline ↓</option>
        <option value="priority">Priority</option><option value="status">Status</option><option value="client">Client</option><option value="updated">Recently updated</option>
      </select></label>
      {tasks.length > 0 && (assigneeId !== null || client !== null) && <Button variant="ghost" size="sm" onClick={reset}>Clear filters</Button>}
    </div>
    {tasks.length ? <>
      {board ? <TaskDragContext onMove={(task, target) => onChangeStatus(task, target as Status)}><div className="kanban">{Object.entries(statusLabels).map(([key, label]) => {
        const lane = tasks.filter(task => task.status === key)
        return <TaskDropZone className="kanban-lane" key={key} id={key}><h3><StatusBadge status={key as Status} /><span>{lane.length}</span></h3>
          {lane.length ? lane.map(task => <TaskDragItem as="article" task={task} source="board" key={task.id}>
            <button className="text-link" onClick={() => onOpen(task)}>{task.title}</button>
            <small>{task.clientName ?? 'No client'}</small>
            <div className="kanban-meta"><PriorityBadge priority={task.priority} /><span>{dueLabel(task.deadline)}</span><Assignees task={task} /></div>
            <select aria-label={`Status for ${task.title}`} value={task.status} onMouseDown={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()} onChange={e => onChangeStatus(task, e.target.value as Status)}>
              {Object.entries(statusLabels).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </TaskDragItem>) : <p>No {label.toLowerCase()} tasks</p>}
        </TaskDropZone>
      })}</div></TaskDragContext> : <div className="task-table-wrap">
        <table className="task-table">
          <thead><tr><th scope="col">Task</th><th scope="col">Client</th><th scope="col">Assignees</th>
            <th scope="col">Due date</th><th scope="col">Priority</th><th scope="col">Status</th>
            <th scope="col"><span className="sr-only">Open task</span></th></tr></thead>
          <tbody>{pageTasks.map(task => {
            const overdue = task.deadline && task.deadline < today && task.status !== 'DONE'
            return <tr key={task.id}>
              <td data-cell="task"><button className="task-name" onClick={() => onOpen(task)}>
                <span className={`task-icon ${task.status === 'DONE' ? 'task-icon-done' : ''}`}><ClipboardList size={16} /></span>
                <span>{task.title}</span>
              </button></td>
              <td data-cell="client">{task.clientName
                ? <span className="client-label"><span className={`client-dot tone-${task.clientColor}`} />{task.clientName}</span>
                : <span className="muted">—</span>}</td>
              <td data-cell="assignees"><Assignees task={task} /></td>
              <td data-cell="due"><span title={task.deadline && task.status !== 'DONE' ? relativeDeadline(task.deadline, today) : undefined} className={`due-date ${overdue ? 'overdue-text' : ''}`}><CalendarDays size={14} />{dueLabel(task.deadline)}</span></td>
              <td data-cell="priority"><PriorityBadge priority={task.priority} /></td>
              <td data-cell="status"><label className="status-change"><StatusBadge status={task.status} />
                <select aria-label={`Status for ${task.title}`} value={task.status} onChange={e => onChangeStatus(task, e.target.value as Status)}>
                  {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select></label></td>
              <td data-cell="action"><Button variant="ghost" size="icon" aria-label={`Open ${task.title}`} onClick={() => onOpen(task)}><Ellipsis size={17} /></Button></td>
            </tr>
          })}</tbody>
        </table>
      </div>}
      <div className="panel-footer">
        <span>Showing {board || lastPage === 1 ? tasks.length : `${(currentPage - 1) * perPage + 1}–${Math.min(currentPage * perPage, tasks.length)}`} of {count} {count === 1 ? 'task' : 'tasks'}</span>
        {!board && lastPage > 1 && <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Previous page" disabled={currentPage === 1} onClick={() => onPage(currentPage - 1)}><ChevronLeft size={16} /></Button>
          {currentPage} / {lastPage}
          <Button variant="outline" size="icon" aria-label="Next page" disabled={currentPage === lastPage} onClick={() => onPage(currentPage + 1)}><ChevronRight size={16} /></Button>
        </div>}
      </div>
    </> : <div className="empty"><ClipboardList size={25} /><h3>No matching tasks</h3><p>Tasks that match your filters will appear here.</p>
      <Button variant="ghost" size="sm" onClick={reset}>Clear filters</Button></div>}
  </section>
}
