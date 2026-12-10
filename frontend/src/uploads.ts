import { useSyncExternalStore } from 'react'
import { api, ApiError, message } from './api'
import type { Attachment } from './types'

export type Up = {
  id: number; file: File; taskId: number | null; folderId: string | null; name: string; size: number; received: number
  state: 'up' | 'wait' | 'fail' | 'done'; why: string; rate: number; resumed: boolean; tries: number
}
type Session = { id: string; received: number; attachment: Attachment | null }
const CHUNK = 4 * 1024 * 1024
let list: Up[] = []
let version = 0
let running = false
let seq = 0
const subs = new Set<() => void>()
const finished = new Set<(file: Attachment, folderId: string | null) => void>()
const ping = () => { version++; list = [...list]; subs.forEach(f => f()) }

export const uploads = () => list
export function useUploads() {
  useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => version)
  return list
}
export function onUploaded(f: (file: Attachment, folderId: string | null) => void) { finished.add(f); return () => { finished.delete(f) } }
/** Uploads to a task, a workspace folder, or both. A task upload without a folder goes to the client's current month. */
export function addUploads(files: File[], taskId: number | null, folderId: string | null = null) {
  for (const file of files) list.push({ id: ++seq, file, taskId, folderId, name: file.name, size: file.size, received: 0, state: 'up', why: '', rate: 0, resumed: false, tries: 0 })
  ping()
  void run()
}
export function retryUpload(u: Up) { u.state = 'up'; u.why = ''; u.tries = 0; ping(); void run() }
export function cancelUpload(u: Up) { u.state = 'fail'; list = list.filter(x => x !== u); ping() }
export function clearUploads() { list = list.filter(u => u.state === 'up' || u.state === 'wait'); ping() }
export const activeUploads = () => list.filter(u => u.state === 'up' || u.state === 'wait').length
export function eta(u: Up) {
  if (!u.rate) return 'Starting'
  const s = (u.size - u.received) / u.rate
  return s > 90 ? Math.round(s / 60) + ' min left' : s > 1 ? Math.ceil(s) + ' s left' : 'Finishing'
}

async function run() {
  if (running) return
  running = true
  try {
    let next: Up | undefined
    while ((next = list.find(u => u.state === 'up'))) await send(next)
  } finally { running = false }
}

async function send(u: Up) {
  const endpoint = u.taskId != null ? `/tasks/${u.taskId}/uploads` : '/library/uploads'
  const stored = `partt-upload:${u.taskId ?? ''}:${u.folderId ?? ''}:${u.name}:${u.size}:${u.file.lastModified}`
  try {
    let session: Session | undefined
    const saved = localStorage.getItem(stored)
    if (saved) {
      try {
        session = await api<Session>(`${endpoint}/${saved}/resume`, { method: 'POST' })
        u.resumed = session.received > 0
      } catch (error) {
        if (!(error instanceof ApiError) || ![404, 410].includes(error.status)) throw error
        localStorage.removeItem(stored)
      }
    }
    if (!session) {
      session = await api<Session>(endpoint, { method: 'POST', body: JSON.stringify({ name: u.name, mimeType: u.file.type, sizeBytes: u.size, folderId: u.folderId }) })
      localStorage.setItem(stored, session.id)
    }
    while (!session.attachment) {
      if (u.state !== 'up') return
      u.received = session.received
      ping()
      const end = Math.min(session.received + CHUNK, u.size), started = Date.now()
      const next: Session = await api<Session>(`${endpoint}/${session.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream', 'Content-Range': `bytes ${session.received}-${end - 1}/${u.size}` },
        body: u.file.slice(session.received, end),
      })
      if (next.received <= session.received && !next.attachment) throw new Error('Upload paused. Select Retry to continue.')
      const rate = (next.received - session.received) / Math.max(1, Date.now() - started) * 1000
      u.rate = u.rate ? u.rate * .6 + rate * .4 : rate
      session = next
    }
    localStorage.removeItem(stored)
    if (!list.includes(u)) return
    u.received = u.size
    u.state = 'done'
    const file = session.attachment
    finished.forEach(f => f(file, u.folderId))
    ping()
  } catch (error) {
    if (!list.includes(u) || u.state !== 'up') return
    if (error instanceof ApiError && error.status === 0 && u.tries < 5) {
      u.state = 'wait'
      u.tries++
      ping()
      window.setTimeout(() => { if (u.state === 'wait' && list.includes(u)) { u.state = 'up'; ping(); void run() } }, 4000)
      return
    }
    u.state = 'fail'
    u.why = message(error).replace(/\.$/, '')
    ping()
  }
}
