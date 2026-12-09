import { describe, expect, it } from 'vitest'
import { dateKey, matchesMetric, searchTasks, shiftDate } from './dashboard'
import type { Task } from './types'

function task(id: number, fields: Partial<Task> = {}): Task {
  return {
    id, title: 'Sample brief', description: '', notes: '', clientId: null, clientName: null, clientColor: null,
    assignees: [], deadline: null, priority: 'NORMAL', status: 'TODO', createdBy: 1, creatorName: 'Alex',
    createdAt: '2026-01-10T12:00:00Z', updatedAt: '2026-01-10T12:00:00Z', completedAt: null, ...fields,
  }
}

describe('Business deadlines', () => {
  it('rolls the workday forward at Amman midnight', () => {
    expect(dateKey(new Date('2026-01-31T20:59:59Z'))).toBe('2026-01-31')
    expect(dateKey(new Date('2026-01-31T21:00:00Z'))).toBe('2026-02-01')
    expect(shiftDate('2026-02-27', 7)).toBe('2026-03-06')
  })
  it('groups the seven-day window and excludes completed tasks from overdue and urgent', () => {
    const now = ['2026-01-10', '2026-01-11', '2026-01-17'] as const
    expect(matchesMetric(task(1, { deadline: '2026-01-17' }), 'upcoming', ...now)).toBe(true)
    expect(matchesMetric(task(1, { deadline: '2026-01-18' }), 'upcoming', ...now)).toBe(false)
    const done = task(1, { deadline: '2025-12-31', status: 'DONE', priority: 'URGENT' })
    expect(matchesMetric(done, 'overdue', ...now)).toBe(false)
    expect(matchesMetric(done, 'urgent', ...now)).toBe(false)
    expect(matchesMetric(done, 'completed', ...now)).toBe(true)
  })
  it('applies client, assignee, and text filters before sorting', () => {
    const person = { id: 8, name: 'Sara', color: 3 }
    const tasks = [
      task(1, { clientId: 2, assignees: [person], deadline: '2026-01-10' }),
      task(2, { clientId: 2, assignees: [person], priority: 'HIGH' }),
      task(3, { clientId: 3, assignees: [person], priority: 'URGENT' }),
    ]
    expect(searchTasks(tasks, 'sara', '', 'all', '2026-01-10', 2, 8, 'priority').map(item => item.id)).toEqual([2, 1])
  })
})
