export type Person = { id: number; name: string; color: number }
export type Role = 'ADMIN' | 'MANAGER' | 'EMPLOYEE'
export type Account = Person & { email: string; role: Role; active: boolean; editDeadlines: boolean; editPriorities: boolean; editNotes: boolean; viewAll: boolean }
export type Session = { user: Account | null; csrf: string; demo: boolean }
export type Client = { id: number; name: string; contact: string; email: string; notes: string; color: number; archived: boolean }
export type Status = 'TODO' | 'IN_PROGRESS' | 'TO_DISCUSS' | 'WAITING' | 'DONE'
export type Priority = 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW'
export type Task = {
  id: number; title: string; description: string; notes: string; clientId: number | null; clientName: string | null
  clientColor: number | null; assignees: Person[]; deadline: string | null; priority: Priority; status: Status
  createdBy: number; creatorName: string; createdAt: string; updatedAt: string; completedAt: string | null
}
export type TaskInput = Pick<Task, 'title' | 'description' | 'notes' | 'clientId' | 'deadline' | 'priority' | 'status'> & { assigneeIds: number[] }
export type Attachment = { id: number; taskId: number | null; name: string; sizeBytes: number; mimeType: string; uploadedBy: string | null; createdAt: string }
export type LibEntry = {
  id: string; name: string; folder: boolean; mimeType: string; sizeBytes: number | null; modifiedAt: string | null
  modifiedBy: string | null; link: string | null; taskId: number | null; taskTitle: string | null
}
export type Listing = { id: string; name: string; link: string | null; path: { id: string; name: string }[]; entries: LibEntry[] }
export type Structure = { sections: string[]; monthly: string; months: string[]; categories: string[]; shoots: Record<string, string[]> }
export type Activity = { id: number; event: string; detail: string; actor: string; occurredAt: string }
export type Progress = { id: number; name: string; total: number; completed: number }
export type Metric = 'total' | 'open' | 'completed' | 'overdue' | 'today' | 'tomorrow' | 'upcoming' | 'urgent' | 'noDeadline' | 'unassigned'
export type Dashboard = { businessDate: string; counts: Record<Metric, number>; workload: Progress[]; clients: Progress[] }
export type DriveStatus = { provider: string; configured: boolean; connected: boolean; rootFolderId: string | null }
export type EventKind = 'MEETING' | 'EVENT' | 'REMINDER' | 'OTHER'
export type CalendarEvent = {
  id: number; creatorId: number; creatorName: string; version: number; title: string; kind: EventKind
  startsAt: string; endsAt: string; location: string; notes: string
}
