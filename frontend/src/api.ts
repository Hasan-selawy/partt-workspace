import type { Session } from './types'

let csrf = ''

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.method && options.method !== 'GET') headers.set('X-CSRF-TOKEN', csrf)
  if (typeof options.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  let response: Response
  try {
    response = await fetch('/api' + path, { ...options, headers })
  } catch {
    throw new ApiError(0, 'Could not connect to the workspace. Try again.')
  }
  if (!response.ok) {
    if (response.status === 401 && path !== '/login' && path !== '/session') {
      window.dispatchEvent(new Event('partt-session-expired'))
    }
    const problem = await response.json().catch(() => null)
    const fallback = response.status === 401 ? 'Your session has expired. Sign in again.'
      : response.status === 429 ? 'Too many sign-in attempts. Try again in 10 minutes.'
      : response.status === 403 ? 'This action is unavailable. Refresh the page and check your access.'
      : response.status === 404 ? 'This item could not be found.'
      : 'The request could not be completed. Try again.'
    throw new ApiError(response.status, problem?.detail ?? fallback)
  }
  if (response.status === 204) return undefined as T
  return response.json()
}

export async function getSession() {
  const session = await api<Session>('/session')
  csrf = session.csrf
  return session
}

export async function login(email: string, password: string) {
  try {
    await api('/login', { method: 'POST', body: new URLSearchParams({ email, password }) })
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw new Error('The email or password is incorrect. Check both and try again.')
    if (error instanceof ApiError && error.status === 429) throw new Error('Too many sign-in attempts. Wait 10 minutes, then try again.')
    throw error
  }
  return getSession()
}

export async function logout() {
  await api('/logout', { method: 'POST' })
  return getSession()
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}
