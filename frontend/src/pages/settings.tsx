import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, getSession, message } from '../api'
import { usePrefs, useWS, type Mode, type SidebarColor } from '../state'
import { cx, rName, sName } from '../lib/model'
import { dn, fmtDay, fmtLong, fmtTime, MO, pl, TZ } from '../lib/time'
import type { Account, Client, DriveStatus, Status } from '../types'
import { Word } from '../ui/brand'
import { I, type IconName } from '../ui/icons'
import { phone, usePickers, useUI } from '../ui/layers'
import { Av, Avs, Btn, Empty, Field, PwIn, Sw } from '../ui/parts'

type Sect = [string, string, IconName, 'a' | 'm' | 'e']
const SECT: Sect[] = [['drive', 'Google Drive', 'hard-drive', 'a'], ['import', 'Import tasks', 'import', 'm'], ['timezone', 'Time zone', 'globe', 'a'],
  ['account', 'Your account', 'user', 'e'], ['password', 'Password', 'lock', 'e'], ['appearance', 'Appearance', 'monitor', 'e']]
export const sectName = (k: string) => SECT.find(s => s[0] === k)?.[1] ?? 'Settings'

function FormSec({ title, text, children, onSave, busy }: { title: string; text?: string; children: ReactNode; onSave?: () => void; busy?: boolean }) {
  return <form className="fs" onSubmit={e => { e.preventDefault(); onSave?.() }}><h2>{title}</h2>{text && <p className="hint">{text}</p>}{children}
    {onSave && <div className="brow"><button type="submit" className="btn pri" disabled={busy}><span>{busy ? 'Saving…' : 'Save changes'}</span></button></div>}</form>
}

function Drive() {
  const ui = useUI(), [st, setSt] = useState<DriveStatus | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const [parent, setParent] = useState(''), [shared, setShared] = useState(''), [root, setRoot] = useState(''), [rootErr, setRootErr] = useState('')
  useEffect(() => { api<DriveStatus>('/drive').then(setSt).catch(e => setErr(message(e))) }, [])
  const useFolder = async () => {
    if (!root.trim()) { setRootErr('Paste the link of a Google Drive folder'); return }
    setBusy(true)
    try { setSt(await api<DriveStatus>('/drive/root', { method: 'PUT', body: JSON.stringify({ folder: root.trim() }) })); setRoot(''); ui.toast('Workspace folder updated') }
    catch (error) { setRootErr(message(error)) }
    finally { setBusy(false) }
  }
  const connect = async () => {
    setBusy(true)
    try { const { url } = await api<{ url: string }>('/drive/authorize', { method: 'POST', body: JSON.stringify({ parent, sharedDrive: shared }) }); location.assign(url) }
    catch (error) { ui.toast(message(error), { bad: true }); setBusy(false) }
  }
  const failed = new URLSearchParams(location.search).has('driveError')
  if (!st) return <FormSec title="Google Drive">{err ? <p className="note late"><I n="triangle-alert" s={17} />{err}</p> : <p className="hint">Checking the connection…</p>}</FormSec>
  const mock = st.provider !== 'drive'
  const [state, icon, head, text]: [string, IconName, string, string] = st.connected ? ['ok', 'cloud-upload', 'Uploads are available', 'Files go straight to the company’s Google Drive.']
    : mock ? ['ok', 'hard-drive', 'Uploads are available', 'Files are kept in the server’s own storage. Set STORAGE_PROVIDER to drive on the server to use Google Drive instead.']
      : !st.configured ? ['expired', 'triangle-alert', 'Google Drive isn’t set up', 'Add the Google OAuth client ID, secret, redirect address and encryption key to the server environment.']
        : ['off', 'cloud-upload', 'Uploads are off', 'Connect the company’s Google Drive so employees can attach files to tasks.']
  return <FormSec title="Google Drive">
    {failed && <p className="note late" role="alert"><I n="circle-alert" s={18} />Google Drive authorization could not be completed. Check the server configuration and try again.</p>}
    <div className={'dst ' + (busy ? 'busy' : state)} role="status"><span className="eico"><I n={icon} s={24} /></span><div><b>{busy ? 'Connecting to Google' : head}</b><p>{busy ? 'You’ll be sent to Google to approve access.' : text}</p></div>
      {!mock && st.configured && <Btn k="pri" icon={st.connected ? 'refresh-cw' : 'link'} disabled={busy} onClick={() => void connect()}>{st.connected ? 'Reconnect' : 'Connect Google Drive'}</Btn>}</div>
    {!mock && st.configured && !st.connected && <div className="f2"><Field label="Parent folder ID" id="d-parent" opt><input id="d-parent" maxLength={150} value={parent} onChange={e => setParent(e.target.value)} /></Field>
      <Field label="Shared Drive ID" id="d-shared" opt><input id="d-shared" maxLength={150} value={shared} onChange={e => setShared(e.target.value)} /></Field></div>}
    <dl className="info"><div><dt>Status</dt><dd>{st.connected || mock ? <span className="acct"><I n="circle-check" s={15} />{st.connected ? 'Connected' : 'Server storage'}</span>
      : <span className="bad ic"><I n="triangle-alert" s={15} />Not connected</span>}</dd></div>
      <div><dt>Storage</dt><dd>{mock ? 'Server storage' : 'Google Drive'}</dd></div>
      {st.rootFolderId && <div><dt>Workspace folder</dt><dd><a className="lnk ic" href={'https://drive.google.com/drive/folders/' + st.rootFolderId} target="_blank" rel="noreferrer"><I n="folder" s={16} />Open in Google Drive</a></dd></div>}
      <div><dt>Folders</dt><dd>Numbered client folders, then sections, months and categories</dd></div></dl>
    {st.connected && !mock && <div className="f2 rootf"><Field label="Use an existing folder" id="d-root" err={rootErr} hint="Paste the Google Drive link of the folder that holds the numbered client folders.">
      <input id="d-root" placeholder="https://drive.google.com/drive/folders/…" value={root} onChange={e => { setRoot(e.target.value); setRootErr('') }} /></Field>
      <div className="brow"><Btn icon="folder" disabled={busy} onClick={() => void useFolder()}>Use this folder</Btn></div></div>}
  </FormSec>
}

function TimeZone() {
  const { today } = useWS()
  return <FormSec title="Time zone" text="Decides when a task counts as due today or overdue, for everyone in the company.">
    <Field label="Business time zone" id="tz"><input id="tz" disabled value={TZ.replace('_', ' ')} /></Field>
    <p className="ctext">It is {fmtTime(Date.now())} on {fmtLong(today)} here. The work week starts on Sunday, and Friday and Saturday are marked as the weekend in date pickers.
      The time zone is set on the server.</p></FormSec>
}

function AccountSec() {
  const ws = useWS(), ui = useUI(), p = ws.user
  const [d, setD] = useState({ name: p.name, email: p.email }), [e, setE] = useState<{ name?: string; email?: string }>({}), [busy, setBusy] = useState(false)
  const save = async () => {
    const x: typeof e = {}
    if (!d.name.trim()) x.name = 'Enter your name'
    if (!/^\S+@\S+\.\S+$/.test(d.email.trim())) x.email = 'Enter a valid email address'
    setE(x)
    if (Object.keys(x).length) return
    setBusy(true)
    try {
      const saved = await api<Account>('/employees/' + p.id, { method: 'PUT', body: JSON.stringify({ name: d.name.trim(), email: d.email.trim(), role: p.role, active: true,
        editDeadlines: p.editDeadlines, editPriorities: p.editPriorities, editNotes: p.editNotes }) })
      if (saved.email !== p.email) { ws.onSession(await getSession(), 'Your email changed. Sign in with the new address.'); return }
      await ws.refreshUser(); ws.setTeam(all => all.map(x => x.id === saved.id ? saved : x)); ui.toast('Account saved')
    } catch (error) { ui.toast(message(error), { bad: true }) } finally { setBusy(false) }
  }
  return <FormSec title="Your account" onSave={ws.admin ? () => void save() : undefined} busy={busy}>
    <div className="acr"><Av p={p} s={56} /><div><b>{p.name}</b><small>{rName(p.role)}</small></div></div>
    <Field label="Name" id="ac-n" err={e.name} hint={!ws.admin ? 'Only an administrator can change this.' : undefined}><input id="ac-n" disabled={!ws.admin} maxLength={100} value={d.name} onChange={x => setD({ ...d, name: x.target.value })} /></Field>
    <Field label="Email address" id="ac-e" err={e.email} hint={ws.admin ? 'Changing your email signs you out.' : 'Only an administrator can change this.'}>
      <input id="ac-e" type="email" disabled={!ws.admin} maxLength={254} value={d.email} onChange={x => setD({ ...d, email: x.target.value })} /></Field>
    {p.role === 'EMPLOYEE' && <dl className="info" style={{ marginBottom: 20 }}><div><dt>See all tasks and clients</dt><dd>{p.viewAll ? 'Allowed' : 'Not allowed'}</dd></div><div><dt>Change deadlines</dt><dd>{p.editDeadlines ? 'Allowed' : 'Not allowed'}</dd></div>
      <div><dt>Change priority</dt><dd>{p.editPriorities ? 'Allowed' : 'Not allowed'}</dd></div><div><dt>Edit notes</dt><dd>{p.editNotes ? 'Allowed' : 'Not allowed'}</dd></div></dl>}
  </FormSec>
}

function Password() {
  const ws = useWS(), z = { c: '', n: '', r: '' }, [d, setD] = useState(z), [e, setE] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false)
  const rules: [string, boolean][] = [['At least 12 characters', d.n.length >= 12], ['Different from your current password', !!d.n && d.n !== d.c]]
  const save = async () => {
    const x: Record<string, string> = {}
    if (!d.c) x.c = 'Enter your current password'
    if (!rules.every(r => r[1])) x.n = 'The new password doesn’t meet the rules below'
    if (d.r !== d.n || !d.r) x.r = 'The passwords don’t match'
    setE(x)
    if (Object.keys(x).length) return
    setBusy(true)
    try { await api('/profile/password', { method: 'POST', body: JSON.stringify({ currentPassword: d.c, password: d.n }) }); ws.onSession(await getSession(), 'Password changed. Sign in with your new password.') }
    catch (error) { setE({ c: message(error) }); setBusy(false) }
  }
  return <FormSec title="Change password" text="Changing your password signs you out on every device." onSave={() => void save()} busy={busy}>
    <Field label="Current password" id="pw-c" err={e.c}><PwIn id="pw-c" auto="current-password" v={d.c} on={v => setD({ ...d, c: v })} bad={!!e.c} /></Field>
    <Field label="New password" id="pw-n" err={e.n}><PwIn id="pw-n" auto="new-password" v={d.n} on={v => setD({ ...d, n: v })} bad={!!e.n} /></Field>
    <ul className="rules">{rules.map(([t, ok]) => <li key={t} className={ok ? 'ok' : undefined}><I n={ok ? 'circle-check' : 'circle'} s={16} />{t}</li>)}</ul>
    <Field label="Repeat new password" id="pw-r" err={e.r}><PwIn id="pw-r" auto="new-password" v={d.r} on={v => setD({ ...d, r: v })} bad={!!e.r} /></Field></FormSec>
}

function Appearance() {
  const pr = usePrefs()
  return <FormSec title="Appearance" text="Only changes how PARTT Workspace looks for you, on this device.">
    <div className="modes" role="radiogroup" aria-label="Theme">{([['light', 'Light'], ['dark', 'Dark'], ['system', 'Match my device']] as [Mode, string][]).map(([v, n]) =>
      <button type="button" key={v} role="radio" aria-checked={pr.mode === v} className={cx('md-' + v, pr.mode === v && 'on')} onClick={() => pr.setMode(v)}><span className="mp"><i /><u /><u /><u /></span><b>{n}</b></button>)}</div>
    <div className="field"><span className="lab">Sidebar color</span><div className="lgs" role="radiogroup" aria-label="Sidebar color">{([['navy', 'Navy'], ['ivory', 'Ivory'], ['red', 'Red']] as [SidebarColor, string][]).map(([v, n]) =>
      <button type="button" key={v} role="radio" aria-checked={pr.sidebar === v} className={cx('lgb', 'b-' + v, pr.sidebar === v && 'on')} onClick={() => pr.setSidebar(v)}><Word h={34} /><span>{n}</span></button>)}</div></div>
    <div className="swr"><div><b>Collapse the sidebar</b><small>Shows icons only, for more room on small laptops</small></div><Sw label="Collapse the sidebar" on={pr.collapsed} onChange={pr.setCollapsed} /></div>
    <div className="field" style={{ marginTop: 20 }}><span className="lab">Brand colors</span><div className="sws">{[['#0B0344', 'Navy'], ['#E7292B', 'Red'], ['#FFFFF9', 'Ivory'], ['#0A001A', 'Ink'], ['#D1D3D4', 'Grey'], ['#F78813', 'Orange']].map(([c, n]) =>
      <div key={c}><i style={{ background: c }} /><b>{n}</b><small>{c}</small></div>)}</div></div></FormSec>
}

/* ---------- import wizard: the sheet is mapped in the browser, then checked and imported by the server ---------- */
const ISTEPS = ['Upload', 'Preview', 'Columns', 'Match', 'Check', 'Confirm', 'Results']
type FieldId = 'title' | 'client' | 'who' | 'due' | 'status' | 'desc' | 'skip'
const FLD: [FieldId, string, string[]][] = [['title', 'Task', ['task', 'title', 'name']], ['client', 'Client or project', ['project', 'client', 'brand']],
  ['who', 'Assigned to', ['owner', 'assignee', 'responsible', 'assigned to', 'owners']], ['due', 'Deadline', ['deadline', 'due', 'due date', 'date']],
  ['status', 'Status', ['status', 'state']], ['desc', 'Notes', ['notes', 'note', 'comments', 'description']], ['skip', 'Do not import', []]]
function csv(text: string) {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  text = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < text.length; i++) {
    const x = text[i]
    if (quoted) { if (x === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += x }
    else if (x === '"') quoted = true
    else if (x === ',') { row.push(cell); cell = '' }
    else if (x === '\n' || x === '\r') { if (x === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(v => v.trim())) rows.push(row); row = [] }
    else cell += x
  }
  row.push(cell)
  if (row.some(v => v.trim())) rows.push(row)
  return rows
}
const quote = (v: string) => /[",\n\r]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v
const nrm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
function dist(a: string, b: string) {
  const m = Array.from({ length: a.length + 1 }, (_, i) => [i])
  for (let j = 1; j <= b.length; j++) m[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return m[a.length][b.length]
}
function guess<T extends { id: number; name: string; email?: string }>(v: string, list: T[]) {
  const n = nrm(v)
  if (!n) return null
  const exact = list.find(x => nrm(x.name) === n || (x.email && nrm(x.email) === n)) ?? (list.filter(x => nrm(x.name.split(' ')[0]) === n).length === 1 ? list.find(x => nrm(x.name.split(' ')[0]) === n) : undefined)
  if (exact) return exact.id
  const close = list.map(x => ({ x, d: Math.min(dist(nrm(x.name), n), dist(nrm(x.name.split(' ')[0]), n)) })).sort((a, b) => a.d - b.d)[0]
  return close && close.d <= 1 && n.length > 3 ? close.x.id : null
}
function pDate(s: string): { v: string | null; bad?: boolean } {
  s = (s || '').trim()
  if (!s) return { v: null }
  const mk = (y: number, mo: number, d: number) => { const t = new Date(Date.UTC(y, mo - 1, d)); return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? { v: t.toISOString().slice(0, 10) } : { v: null, bad: true } }
  let m
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) return mk(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1])
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return mk(+m[1], +m[2], +m[3])
  if ((m = s.match(/^(\d{1,2})[ -]([a-z]{3})[a-z]*[ -]?(\d{4})?$/i))) { const i = MO.findIndex(x => x.toLowerCase() === m![2].toLowerCase()); if (i >= 0) return mk(m[3] ? +m[3] : new Date().getUTCFullYear(), i + 1, +m[1]) }
  return { v: null, bad: true }
}
function pStatus(s: string): Status {
  s = (s || '').toLowerCase()
  return /done|complete|finish/.test(s) && !/not|in/.test(s.replace(/finish/, '')) ? 'DONE' : /progress|ongoing|working|doing/.test(s) ? 'IN_PROGRESS'
    : /wait|pending|hold|blocked/.test(s) ? 'WAITING' : /discuss|review/.test(s) ? 'TO_DISCUSS' : 'TODO'
}
const splitO = (s: string) => (s || '').split(/\s*(?:,|&|\+|\/|;|\band\b|،)\s*/).map(x => x.trim()).filter(Boolean)
type Imp = { step: number; err?: string; name: string; heads: string[]; rows: string[][]; map: FieldId[]; pm: Record<string, number | 'none' | null>; cm: Record<string, number | 'new' | 'none'>; off: Record<number, boolean>
  server?: Record<number, string | null>; checking?: boolean; res?: { n: number; skip: number; clients: number; un: number; problems: string[] } }
type CheckRow = { i: number; title: string; cn: string; cid: number | 'new' | 'none' | undefined; who: number[]; due: string | null; status: Status; desc: string; st: 'ok' | 'warn' | 'dup' | 'bad'; why: string; on: boolean }

function Import() {
  const ws = useWS(), ui = useUI(), pk = usePickers(), input = useRef<HTMLInputElement>(null)
  const [m, setM] = useState<Imp>({ step: 0, name: '', heads: [], rows: [], map: [], pm: {}, cm: {}, off: {} })
  const st = m.step, people = ws.assignable, clients = ws.clientRecords.filter(c => !c.archived)
  const col = (r: string[], k: FieldId) => { const i = m.map.indexOf(k); return i < 0 ? '' : (r[i] || '').trim() }
  const load = (name: string, text: string) => {
    const R = csv(text)
    if (R.length < 2 || R[0].length < 2) { setM({ ...m, step: 0, err: `“${name}” has no rows to import. In Google Sheets choose File, Download, Comma separated values, then upload that file.` }); return }
    const heads = R[0].map(x => x.trim()), used = new Set<string>()
    const map = heads.map(x => { const f = FLD.find(f => f[2].includes(x.toLowerCase()) && !used.has(f[0])); if (f) used.add(f[0]); return f ? f[0] : 'skip' })
    setM({ step: 1, name, heads, rows: R.slice(1), map, pm: {}, cm: {}, off: {} })
  }
  const read = (f?: File) => {
    if (!f) return
    if (!/\.csv$/i.test(f.name)) { setM({ ...m, step: 0, err: `“${f.name}” is not a CSV file. In Google Sheets choose File, Download, Comma separated values.` }); return }
    if (f.size > 2 * 1024 * 1024) { setM({ ...m, step: 0, err: 'The file is larger than 2 MB. Split the sheet and import it in parts.' }); return }
    const r = new FileReader()
    r.onload = () => load(f.name, String(r.result))
    r.onerror = () => setM({ ...m, step: 0, err: 'The file could not be read. Try downloading it again.' })
    r.readAsText(f)
  }
  const sample = () => {
    const d = (n: number) => { const x = new Date((dn(ws.today) + n) * 864e5); return `${String(x.getUTCDate()).padStart(2, '0')}/${String(x.getUTCMonth() + 1).padStart(2, '0')}/${x.getUTCFullYear()}` }
    const c = clients.map(x => x.name), p = people.map(x => x.name.split(' ')[0])
    const C = (i: number) => c[i % Math.max(1, c.length)] ?? 'New client', P = (i: number) => p[i % Math.max(1, p.length)] ?? 'Rana'
    load('PARTT tasks.csv', `Deadline,Project,Task,Owner,Status,Notes,Days left\n${d(2)},${C(0)},Prepare gift box mockups,${P(0)},In progress,Two sizes,2\n`
      + `${d(5)},${C(1)},Shoot store walkthrough,"${P(1)}, ${P(2)}",To do,Bring the gimbal,5\n${d(-3)},${C(2)},Print table menus,${P(3)},Waiting,"Waiting for prices",-3\n`
      + `end of month,${C(3)},Update profile bio,${P(4)} & ${P(0)},To do,,\n${d(4)},${C(0)},Prepare staff uniforms brief,Rana,To discuss,,4\n${d(7)},${C(1)},,${P(1)},To do,Check with the team,7\n`
      + `${d(12)},Petra Studio,Create welcome presentation,${P(2)} + ${P(3)},To do,New client,12\n`)
  }
  const to = (n: number) => {
    let next = { ...m, step: n }
    if (n === 3) {
      const ow = [...new Set(m.rows.flatMap(r => splitO(col(r, 'who'))))], cl = [...new Set(m.rows.map(r => col(r, 'client')).filter(Boolean))]
      next = { ...next, pm: Object.fromEntries(ow.map(x => [x, m.pm[x] !== undefined ? m.pm[x] : guess(x, people)])), cm: Object.fromEntries(cl.map(x => [x, m.cm[x] ?? guess(x, clients) ?? 'new'])) }
    }
    setM(next)
    document.getElementById('main')?.scrollTo(0, 0)
  }
  const nameOf = (cid: CheckRow['cid'], cn: string) => cid === 'new' ? cn : typeof cid === 'number' ? clients.find(c => c.id === cid)?.name ?? '' : ''
  const toCsv = (rows: CheckRow[], names: (r: CheckRow) => string) => ['Deadline,Project,Task,Owner,Status,Notes,Days left', ...rows.map(r => [r.due ?? '', names(r), r.title,
    r.who.map(id => people.find(p => p.id === id)!.name).join(' + '), sName(r.status), r.desc.slice(0, 4000), ''].map(quote).join(','))].join('\n')
  const send = (body: string, commit: boolean) => { const data = new FormData(); data.append('file', new Blob([body], { type: 'text/csv' }), 'import.csv'); return api<{ rows: { row: number; problem: string | null }[]; imported: number }>(`/tasks/import?commit=${commit}`, { method: 'POST', body: data }) }
  const check = (): CheckRow[] => m.rows.map((r, i) => {
    const title = col(r, 'title'), cn = col(r, 'client'), cid = cn ? m.cm[cn] : 'none', who = [...new Set(splitO(col(r, 'who')).map(x => m.pm[x]).filter((x): x is number => typeof x === 'number'))]
    const d = pDate(col(r, 'due')), server = m.server?.[i]
    let st: CheckRow['st'] = 'ok', why = ''
    if (!title) { st = 'bad'; why = 'No task name, this row can’t be imported' }
    else if (server && /duplicate/i.test(server)) { st = 'dup'; why = 'Already in PARTT Workspace' }
    else if (server) { st = 'bad'; why = server.replace(/\.$/, '') }
    else if (d.bad) { st = 'warn'; why = `“${col(r, 'due')}” is not a date, imported without a deadline` }
    else if (!who.length) { st = 'warn'; why = 'Nobody matched, imported as unassigned' }
    const on = m.off[i] === undefined ? st === 'ok' || st === 'warn' : !m.off[i]
    return { i, title, cn, cid, who, due: d.v ?? null, status: pStatus(col(r, 'status')), desc: col(r, 'desc'), st, why, on: on && st !== 'bad' }
  })
  useEffect(() => {
    if (st !== 4 || m.server) return
    let live = true
    const rows = check().filter(r => r.title)
    setM(x => ({ ...x, checking: true }))
    send(toCsv(rows, r => r.cid === 'new' ? '' : nameOf(r.cid, r.cn)), false).then(res => {
      if (live) setM(x => ({ ...x, checking: false, server: Object.fromEntries(res.rows.map(s => [rows[s.row - 2]?.i, s.problem])) }))
    }).catch(error => { if (live) { ui.toast(message(error), { bad: true }); setM(x => ({ ...x, checking: false, step: 3 })) } })
    return () => { live = false }
  }, [st, m.server])
  const run = async () => {
    const rows = check().filter(r => r.on), made: Record<string, Client> = {}
    setM(x => ({ ...x, checking: true }))
    try {
      for (const r of rows.filter(r => r.cid === 'new')) {
        if (made[nrm(r.cn)]) continue
        made[nrm(r.cn)] = await api<Client>('/clients', { method: 'POST', body: JSON.stringify({ name: r.cn.slice(0, 120), contact: '', email: '', notes: '', color: Object.keys(made).length % 6 }) })
      }
      if (Object.keys(made).length) ws.setClientRecords(all => [...all, ...Object.values(made)].sort((a, b) => a.name.localeCompare(b.name)))
      const res = await send(toCsv(rows, r => nameOf(r.cid, r.cn)), true)
      const problems = res.rows.filter(x => x.problem).map(x => `${rows[x.row - 2]?.title ?? 'Row ' + x.row}: ${x.problem}`)
      setM(x => ({ ...x, step: 6, checking: false, res: { n: res.imported, skip: m.rows.length - res.imported, clients: Object.keys(made).length, un: rows.filter(r => !r.who.length).length, problems } }))
      void ws.reload(true)
    } catch (error) { ui.toast(message(error), { bad: true }); setM(x => ({ ...x, checking: false })) }
  }
  const rows = st >= 4 && st < 6 ? check() : [], cnt = (k: CheckRow['st']) => rows.filter(r => r.st === k).length, on = rows.filter(r => r.on)
  const miss = m.map.length ? (['title'] as FieldId[]).filter(k => !m.map.includes(k)).map(k => FLD.find(f => f[0] === k)![1]) : []
  const nav = (next: () => void, label?: string, dis?: boolean) => <div className="wnav">{st > 0 && st < 6 && <Btn onClick={() => st === 1 ? setM({ ...m, step: 0 }) : to(st - 1)}>Back</Btn>}
    <span className="sp" /><Btn k="pri" disabled={dis || m.checking} onClick={next}>{m.checking ? 'Working…' : label ?? 'Continue'}</Btn></div>
  const fieldName = (k: FieldId) => FLD.find(f => f[0] === k)![1]
  return <div className="wiz"><h2>Import tasks from Google Sheets</h2>
    <ol className="steps">{ISTEPS.map((n, i) => <li key={n} className={cx(i === st && 'on', i < st && 'ok')} aria-current={i === st ? 'step' : undefined}><i>{i < st ? <I n="check" s={14} /> : i + 1}</i><span>{n}</span></li>)}</ol>
    {st === 0 && <>{m.err && <p className="note late" role="alert"><I n="circle-alert" s={18} />{m.err}</p>}
      <div className="drop big" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); read(e.dataTransfer.files[0]) }}><I n="table" s={30} />
        <p><button type="button" className="lnk" onClick={() => input.current?.click()}>Choose a CSV file</button>{phone() ? '' : ' or drop it here'}<small>In Google Sheets: File, Download, Comma separated values (.csv)</small></p>
        <input ref={input} type="file" accept=".csv,text/csv" className="sr" tabIndex={-1} aria-label="CSV file" onChange={e => { read(e.target.files?.[0]); e.target.value = '' }} />
        <button type="button" className="demo" onClick={sample}>Use a sample sheet</button></div>
      <p className="hint">Nothing changes until you confirm in step 6.</p></>}
    {st === 1 && <><p className="ctext"><b>{m.name}</b> has {pl(m.rows.length, 'row')} and {m.heads.length} columns. Does this look like your sheet?</p>
      <div className="tw"><table className="tt plain"><thead><tr>{m.heads.map((x, i) => <th key={i}>{x}</th>)}</tr></thead>
        <tbody>{m.rows.slice(0, 6).map((r, j) => <tr key={j}>{m.heads.map((_, i) => <td key={i} dir="auto">{r[i] || <span className="mut">Empty</span>}</td>)}</tr>)}</tbody></table></div>
      {m.rows.length > 6 && <p className="hint">And {m.rows.length - 6} more rows.</p>}{nav(() => to(2))}</>}
    {st === 2 && <><p className="ctext">We matched your columns by name. Change any that are wrong.</p><div className="maps">{m.heads.map((x, i) => {
      const example = m.rows.find(r => r[i])?.[i]
      return <div key={i}><span><b>{x}</b><small dir="auto">{example ? 'Example: ' + example : 'Empty column'}</small></span><I n="arrow-right" s={16} />
        <button type="button" className="sel" aria-label={'Field for ' + x} onClick={e => pk.one(e, x, FLD.map(f => [f[0], f[1]]), m.map[i], v => setM({ ...m, server: undefined, map: m.map.map((z, j) => j === i ? v : v !== 'skip' && z === v ? 'skip' : z) }))}>
          {m.map[i] === 'skip' ? <span className="mut">Do not import</span> : fieldName(m.map[i])}<I n="chevron-down" s={16} /></button>
        {/days?\s*left/i.test(x) && m.map[i] === 'skip' && <p className="hint">Not needed. Days left are calculated from the deadline.</p>}</div>
    })}</div>{miss.length > 0 && <p className="note late"><I n="circle-alert" s={17} />Choose a column for {miss.join(' and ')} to continue.</p>}{nav(() => to(3), undefined, miss.length > 0)}</>}
    {st === 3 && <><h3>People</h3>{Object.keys(m.pm).length ? <div className="maps">{Object.keys(m.pm).map(x => <div key={x}><span><b dir="auto">{x}</b></span><I n="arrow-right" s={16} />
      <button type="button" className={cx('sel', m.pm[x] === null && 'need')} onClick={e => pk.one<number | 'none'>(e, x, [...people.map(p => [p.id, p.name, <Av p={p} s={22} />] as [number, string, ReactNode]), ['none', 'Leave unassigned', <I n="minus" s={17} />]],
        m.pm[x], v => setM({ ...m, server: undefined, pm: { ...m.pm, [x]: v } }))}>
        {m.pm[x] === 'none' ? <span className="mut">Leave unassigned</span> : typeof m.pm[x] === 'number' ? <Avs people={[people.find(p => p.id === m.pm[x])!]} s={22} name /> : 'Choose a person'}<I n="chevron-down" s={16} /></button></div>)}</div>
      : <p className="hint">No “Assigned to” column, so tasks are imported unassigned.</p>}
      <h3>Clients</h3>{Object.keys(m.cm).length ? <div className="maps">{Object.keys(m.cm).map(x => <div key={x}><span><b dir="auto">{x}</b></span><I n="arrow-right" s={16} />
        <button type="button" className="sel" onClick={e => pk.one<number | 'new' | 'none'>(e, x, [['new', 'Add as a new client', <I n="plus" s={17} />], ['none', 'No client', <I n="minus" s={17} />], ...clients.map(c => [c.id, c.name] as [number, string])],
          m.cm[x], v => setM({ ...m, server: undefined, cm: { ...m.cm, [x]: v } }), { w: 260 })}>
          {m.cm[x] === 'new' ? <span className="ic"><I n="plus" s={16} />Add as a new client</span> : m.cm[x] === 'none' ? <span className="mut">No client</span> : clients.find(c => c.id === m.cm[x])?.name}<I n="chevron-down" s={16} /></button></div>)}</div>
        : <p className="hint">No client column, so tasks are imported without a client.</p>}
      {Object.values(m.pm).some(v => v === null) && <p className="note"><I n="info" s={17} />{Object.keys(m.pm).filter(x => m.pm[x] === null).join(', ')} {Object.values(m.pm).filter(v => v === null).length === 1 ? 'is' : 'are'} not in the team list. Choose who should get these tasks, or leave them unassigned.</p>}
      {nav(() => to(4), undefined, Object.values(m.pm).some(v => v === null))}</>}
    {st === 4 && <>{m.checking || !m.server ? <p className="ctext">Checking your rows against PARTT Workspace…</p>
      : <p className="ctext">{pl(cnt('ok'), 'row')} ready, {cnt('warn')} to look at, {pl(cnt('dup'), 'duplicate')}, {cnt('bad')} that can’t be imported.</p>}
      <ul className="chk">{[...rows].sort((a, b) => ['bad', 'dup', 'warn', 'ok'].indexOf(a.st) - ['bad', 'dup', 'warn', 'ok'].indexOf(b.st)).map(r => <li key={r.i} className={'c-' + r.st}>
        <button type="button" role="checkbox" aria-checked={r.on} disabled={r.st === 'bad'} aria-label={'Import ' + (r.title || 'row ' + (r.i + 2))} className={cx('cb', r.on && 'on')}
          onClick={() => setM({ ...m, off: { ...m.off, [r.i]: r.on } })}>{r.on && <I n="check" s={13} />}</button>
        <div><b dir="auto">{r.title || `Row ${r.i + 2}`}</b><small>{r.cid === 'new' ? r.cn + ' (new client)' : r.cid === 'none' || !r.cid ? 'No client' : nameOf(r.cid, r.cn)}, {r.due == null ? 'no deadline' : fmtDay(r.due)}, {sName(r.status).toLowerCase()}</small></div>
        <Avs people={r.who.map(id => people.find(p => p.id === id)!)} s={24} />
        {r.why ? <p><I n={r.st === 'dup' ? 'copy' : 'circle-alert'} s={15} />{r.why}</p> : <p className="ok"><I n="circle-check" s={15} />Ready</p>}</li>)}</ul>
      {nav(() => to(5), undefined, !on.length || !m.server)}</>}
    {st === 5 && <><div className="big1"><strong>{on.length}</strong><div><b>{on.length === 1 ? 'task' : 'tasks'} will be added</b>
      <p>{pl(new Set(on.flatMap(r => r.who)).size, 'person gets', 'people get')} new work{new Set(on.filter(r => r.cid === 'new').map(r => r.cn)).size ? `, and ${pl(new Set(on.filter(r => r.cid === 'new').map(r => r.cn)).size, 'new client')} will be created` : ''}.
        {' '}{pl(rows.length - on.length, 'row')} will be skipped. Your spreadsheet stays as it is.</p></div></div>{nav(() => void run(), `Import ${pl(on.length, 'task')}`)}</>}
    {st === 6 && m.res && <><div className="big1 ok"><strong>{m.res.n}</strong><div><b>{m.res.n === 1 ? 'task' : 'tasks'} imported</b>
      <p>{[m.res.clients && pl(m.res.clients, 'new client') + ' created', m.res.skip && pl(m.res.skip, 'row') + ' skipped', m.res.un && pl(m.res.un, 'task') + ' still unassigned'].filter(Boolean).join(', ') || 'Every row came through'}.</p></div></div>
      {m.res.problems.length > 0 && <ul className="rules" style={{ marginTop: 16 }}>{m.res.problems.map(p => <li key={p}><I n="circle-alert" s={15} />{p}</li>)}</ul>}
      <div className="wnav"><Btn onClick={() => setM({ step: 0, name: '', heads: [], rows: [], map: [], pm: {}, cm: {}, off: {} })}>Import another file</Btn><span className="sp" />
        <Btn k="pri" onClick={() => ws.openTasks({ scope: 'all' })}>See all tasks</Btn></div></>}
  </div>
}

export function Settings() {
  const ws = useWS(), r = ws.route
  const mine = SECT.filter(s => s[3] === 'e' || (s[3] === 'm' && ws.manager) || ws.admin)
  let cur = r.startsWith('setup-') ? r.slice(6) : null
  if (cur && !mine.some(s => s[0] === cur)) return <div className="page"><Empty title="Administrators only" text="Ask an administrator if you need something changed here."><Btn onClick={() => ws.go('app-settings')}>Back to settings</Btn></Empty></div>
  if (!cur && !phone()) cur = mine[0][0]
  const View = ({ drive: Drive, import: Import, timezone: TimeZone, account: AccountSec, password: Password, appearance: Appearance } as Record<string, () => ReactNode>)[cur ?? '']
  return <div className="page set">{(!phone() || !cur) && <nav className="snav" aria-label="Settings">{mine.map(([k, n, ic]) =>
    <a key={k} href={'#setup-' + k} aria-current={cur === k ? 'page' : undefined}><I n={ic} />{n}</a>)}</nav>}
    {View && <div className="sbody" key={cur}><View /></div>}</div>
}
