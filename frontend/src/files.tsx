import { useEffect, useRef, useState } from 'react'
import { api, message } from './api'
import { useWS } from './state'
import { cx } from './lib/model'
import { agoDay, fmtSize, fmtStamp, pl } from './lib/time'
import type { Attachment, LibEntry, Listing, Structure, Task } from './types'
import { addUploads, cancelUpload, clearUploads, eta, onUploaded, retryUpload, useUploads, type Up } from './uploads'
import { I, type IconName } from './ui/icons'
import { Layer, phone, useUI } from './ui/layers'
import { Bar, Btn, Empty, Field, IBtn, Search } from './ui/parts'
import { usePick } from './tasks/bits'

const FT: Record<string, [string, IconName, string[]]> = {
  img: ['Image', 'file-image', ['jpg', 'jpeg', 'png', 'webp', 'gif', 'tif', 'tiff', 'heic', 'raw', 'cr3']],
  vid: ['Video', 'file-video', ['mp4', 'mov', 'avi', 'mkv', 'webm']], psd: ['Photoshop', 'image', ['psd', 'psb']],
  ai: ['Illustrator', 'pen-tool', ['ai', 'eps', 'svg']], pdf: ['PDF', 'file-text', ['pdf']], zip: ['Archive', 'file-archive', ['zip', 'rar', '7z']],
  doc: ['Document', 'file-text', ['docx', 'doc', 'xlsx', 'xls', 'csv', 'pptx', 'txt']],
}
const ext = (n: string) => (n.split('.').pop() ?? '').toLowerCase()
export const ftype = (n: string) => Object.keys(FT).find(k => FT[k][2].includes(ext(n))) ?? 'doc'
const PREVIEW = /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm)|application\/pdf)$/
export const canPrev = (f: Attachment) => PREVIEW.test(f.mimeType)
export const fileUrl = (f: Attachment, preview = false) => `/api/tasks/${f.taskId}/attachments/${f.id}${preview ? '?preview=true' : ''}`

/** Placeholder artwork so video files and unloaded images still have a recognisable thumbnail. */
function Art({ name }: { name: string }) {
  let s = 7
  for (const c of name) s = (s * 31 + c.charCodeAt(0)) % 2147483647
  const r = (a: number, b: number) => { s = s * 16807 % 2147483647; return a + (s % 1000) / 1000 * (b - a) }
  const P = [['#0B0344', '#E7292B', '#FFFFF9'], ['#D1D3D4', '#0B0344', '#F78813'], ['#F9C9A0', '#0A001A', '#E7292B'], ['#B5B2C4', '#FFFFF9', '#0B0344'], ['#F4B9BA', '#0B0344', '#F78813']][Math.floor(r(0, 4.99))]
  const k = Math.floor(r(0, 2.99)), x = r(34, 66)
  return <svg className="art" viewBox="0 0 100 70" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="100" height="70" fill={P[0]} />
    {k === 0 ? <g><rect y="50" width="100" height="20" fill={P[1]} opacity=".55" /><rect x={x - 9} y="20" width="18" height="36" rx="4" fill={P[2]} /><rect x={x - 5} y="12" width="10" height="9" rx="2" fill={P[1]} /></g>
      : k === 1 ? <g><circle cx={x} cy="35" r="21" fill={P[1]} /><path d={`M${x - 21} 35a21 21 0 0 0 42 0z`} fill={P[2]} /></g>
        : <g><path d={`M0 70V${r(38, 52)}L${x - 10} 18 ${x + 26} 70z`} fill={P[1]} /><path d={`M${x - 6} 70L${x + 20} 30 100 62v8z`} fill={P[2]} /></g>}</svg>
}
export function Thumb({ f, s = 40, src }: { f: { name: string; mimeType?: string; id?: number | string; taskId?: number | null; sizeBytes?: number | null }; s?: number; src?: string }) {
  const t = ftype(f.name), real = f.id && f.mimeType && /^image\/(png|jpeg|gif|webp)$/.test(f.mimeType) && (f.sizeBytes ?? 0) < 25e6
  return <span className={'th t-' + t} style={{ '--s': s + 'px' } as React.CSSProperties}>
    {real ? <img src={src ?? fileUrl(f as Attachment, true)} alt="" loading="lazy" /> : t === 'img' || t === 'vid' ? <><Art name={f.name} />
      {t === 'vid' && <svg className="play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="#FFFFF9" /></svg>}</> : <b>{ext(f.name)}</b>}</span>
}

function Preview({ f }: { f: Attachment }) {
  const { closeModal } = useUI(), ws = useWS(), task = ws.tasks.find(t => t.id === f.taskId), t = ftype(f.name)
  return <Layer title={f.name} wide head={<h2 className="plainh">{f.name}</h2>} onClose={closeModal}
    foot={<><Btn onClick={closeModal}>Close</Btn><a className="btn pri" href={fileUrl(f)} download><I n="download" /><span>Download</span></a></>}>
    <div className={'pv t-' + t}>{f.mimeType.startsWith('image/') ? <img src={fileUrl(f, true)} alt={f.name} />
      : f.mimeType.startsWith('video/') ? <video src={fileUrl(f, true)} controls preload="metadata" />
        : <div className="sheet1"><h3>{f.name.replace(/\.\w+$/, '').replace(/_/g, ' ')}</h3>{[92, 100, 84, 0, 96, 100, 70, 0, 88, 94, 60].map((w, i) => w ? <i key={i} style={{ width: w + '%' }} /> : <br key={i} />)}</div>}</div>
    {f.mimeType === 'application/pdf' && <p className="hint"><a className="lnk" href={fileUrl(f, true)} target="_blank" rel="noreferrer">Open the PDF in a new tab</a> to read it in full.</p>}
    <dl className="meta2"><div><dt>Size</dt><dd>{fmtSize(f.sizeBytes)}</dd></div><div><dt>Uploaded by</dt><dd>{f.uploadedBy ?? 'Unknown'}</dd></div>
      <div><dt>Uploaded</dt><dd>{fmtStamp(f.createdAt)}</dd></div><div><dt>Task</dt><dd>{task?.title ?? 'Not linked'}</dd></div></dl>
  </Layer>
}

export function useFileActions() {
  const ui = useUI(), ws = useWS()
  const preview = (f: Attachment) => ui.modal(<Preview f={f} />)
  const remove = (f: Attachment) => ui.confirm({
    title: 'Delete this file?', text: `“${f.name}” is removed from the task and from storage. This can’t be undone.`, label: 'Delete file',
    run: async () => {
      try { await api(`/tasks/${f.taskId}/attachments/${f.id}`, { method: 'DELETE' }); ws.setFiles(all => all.filter(x => x.id !== f.id)); ui.toast('File deleted') }
      catch (error) { ui.toast(message(error), { bad: true }) }
    },
  })
  const download = (f: Attachment) => { const a = document.createElement('a'); a.href = fileUrl(f); a.download = f.name; a.click() }
  return { preview, remove, download, canDelete: ws.manager }
}

export function FileList({ files }: { files: Attachment[] }) {
  const fa = useFileActions()
  if (!files.length) return null
  return <ul className="fl">{files.map(f => <li key={f.id}><Thumb f={f} /><div className="fi"><b dir="auto">{f.name}</b>
    <small>{fmtSize(f.sizeBytes)}{f.uploadedBy ? ', ' + f.uploadedBy : ''}, {agoDay(f.createdAt)}</small></div>
    {canPrev(f) && <IBtn icon="eye" label={'Preview ' + f.name} onClick={() => fa.preview(f)} />}
    <a className="ib" href={fileUrl(f)} download aria-label={'Download ' + f.name} data-tip={'Download ' + f.name}><I n="download" /></a>
    {fa.canDelete && <IBtn icon="trash-2" label={'Delete ' + f.name} onClick={() => fa.remove(f)} />}</li>)}</ul>
}

export function UpRow({ u }: { u: Up }) {
  const p = u.size ? u.received / u.size * 100 : 0
  return <li className={'up ' + u.state}><Thumb f={u} s={36} /><div className="fi"><div className="un"><b dir="auto">{u.name}</b><span>{u.state === 'done' ? '' : Math.floor(p) + '%'}</span></div>
    {u.state !== 'done' && <Bar v={p} label={'Uploading ' + u.name} />}
    <small>{u.state === 'up' ? `${fmtSize(u.received)} of ${fmtSize(u.size)}, ${eta(u)}${u.resumed ? ', resumed' : ''}`
      : u.state === 'wait' ? `Connection lost. Reconnecting, ${fmtSize(u.received)} is already saved`
        : u.state === 'fail' ? `${u.why}. Retry continues from ${Math.floor(p)}%` : `${fmtSize(u.size)}, uploaded`}</small></div>
    {u.state === 'fail' && <Btn sm icon="rotate-ccw" onClick={() => retryUpload(u)}>Retry</Btn>}
    {u.state === 'done' ? <span className="ok"><I n="circle-check" s={19} /><span className="sr">Uploaded</span></span>
      : <IBtn icon="x" label={'Cancel ' + u.name} onClick={() => cancelUpload(u)} />}</li>
}

let structureCache: Promise<Structure> | null = null
const loadStructure = () => structureCache ??= api<Structure>('/library/structure').catch(error => { structureCache = null; throw error })
export function useStructure() {
  const [s, setS] = useState<Structure | null>(null)
  useEffect(() => { loadStructure().then(setS).catch(() => setS(null)) }, [])
  return s
}

/** Where a task's files are filed: a client-level section, or a month, category and optional shoot under Monthly Work. */
export type Dest = { clientId: number | null; section: string; month: string; category: string; shoot: string; shootDate: string; part: string }
const DEST_KEY = 'partt-save-to'
const remembered = (): Partial<Dest> => { try { return JSON.parse(localStorage.getItem(DEST_KEY) ?? '{}') } catch { return {} } }
const defaultDest = (task: Task | undefined, today: string, s: Structure): Dest => {
  const r = remembered()
  return { clientId: task?.clientId ?? null, section: r.section && s.sections.includes(r.section) ? r.section : s.monthly, month: (task?.deadline ?? today).slice(0, 7),
    category: r.category && s.categories.includes(r.category) ? r.category : '', shoot: '', shootDate: today, part: '' }
}
export function segments(d: Dest, s: Structure) {
  if (d.section !== s.monthly) return [d.section]
  const [y, m] = d.month.split('-')
  const out = [s.monthly, y, s.months[Number(m) - 1]]
  if (d.category) {
    out.push(d.category)
    if (s.shoots[d.category] && d.shoot.trim()) { out.push(`${d.shootDate} - ${d.shoot.trim()}`); if (d.part) out.push(d.part) }
  }
  return out
}

function SaveTo({ value, s, onSave }: { value: Dest; s: Structure; onSave: (d: Dest) => void }) {
  const { closeModal } = useUI(), ws = useWS(), pick = usePick(), [d, setD] = useState(value), [err, setErr] = useState('')
  const set = (x: Partial<Dest>) => { setD({ ...d, ...x }); setErr('') }
  const client = ws.clients.find(c => c.id === d.clientId), monthly = d.section === s.monthly, parts = s.shoots[d.category]
  const save = () => {
    if (!d.clientId) { setErr('Choose the client whose folder gets these files'); return }
    localStorage.setItem(DEST_KEY, JSON.stringify({ section: d.section, category: d.category }))
    onSave(d); closeModal()
  }
  return <Layer title="Where should these files go?" onClose={closeModal} foot={<><Btn onClick={closeModal}>Cancel</Btn><Btn k="pri" onClick={save}>Use this folder</Btn></>}>
    <Field label="Client" id="st-client" err={err}><button type="button" id="st-client" data-af="" className="sel" onClick={e => pick.client(e, d.clientId, v => set({ clientId: v }), false)}>
      {client ? client.name : <span className="mut">Choose a client</span>}<I n="chevron-down" s={16} /></button></Field>
    <Field label="Folder" id="st-section"><button type="button" id="st-section" className="sel" onClick={e => pick.one(e, 'Folder', s.sections.map(x => [x, x]), d.section, v => set({ section: v }), { w: 300 })}>
      {d.section}<I n="chevron-down" s={16} /></button></Field>
    {monthly && <div className="f2"><Field label="Month" id="st-month"><input id="st-month" type="month" value={d.month} onChange={e => e.target.value && set({ month: e.target.value })} /></Field>
      <Field label="Category" id="st-cat" opt><button type="button" id="st-cat" className="sel" onClick={e => pick.one(e, 'Category', [['', 'The month folder itself'], ...s.categories.map(x => [x, x] as [string, string])], d.category, v => set({ category: v, part: '' }), { w: 280 })}>
        {d.category || <span className="mut">The month folder itself</span>}<I n="chevron-down" s={16} /></button></Field></div>}
    {monthly && parts && <><div className="f2"><Field label="Shoot name" id="st-shoot" opt hint="Creates a dated shoot folder with its standard subfolders."><input id="st-shoot" maxLength={80} placeholder="Product Shoot" value={d.shoot} onChange={e => set({ shoot: e.target.value })} /></Field>
      <Field label="Shoot date" id="st-date"><input id="st-date" type="date" value={d.shootDate} onChange={e => e.target.value && set({ shootDate: e.target.value })} /></Field></div>
      {d.shoot.trim() && <Field label="Subfolder" id="st-part" opt><button type="button" id="st-part" className="sel" onClick={e => pick.one(e, 'Subfolder', [['', 'The shoot folder itself'], ...parts.map(x => [x, x] as [string, string])], d.part, v => set({ part: v }))}>
        {d.part || <span className="mut">The shoot folder itself</span>}<I n="chevron-down" s={16} /></button></Field>}</>}
    <p className="hint">{client ? client.name : 'Client'} › {segments(d, s).join(' › ')}</p>
  </Layer>
}

/** Drop zone for one task. Without a task yet, files are handed to onFiles and uploaded after the task is created. */
export function Uploader({ taskId, onFiles }: { taskId?: number; onFiles?: (files: File[]) => void }) {
  const ws = useWS(), ui = useUI(), s = useStructure(), list = useUploads(), [over, setOver] = useState(false), input = useRef<HTMLInputElement>(null)
  const task = taskId ? ws.tasks.find(t => t.id === taskId) : undefined
  const [picked, setPicked] = useState<Dest | null>(null)
  const dest = s && taskId ? picked ?? defaultDest(task, ws.today, s) : null
  const clientOf = (d: Dest) => ws.clients.find(c => c.id === d.clientId)?.name
  const choose = (then?: (d: Dest) => void) => s && dest && ui.modal(<SaveTo value={dest} s={s} onSave={d => { setPicked(d); then?.(d) }} />)
  const send = async (files: File[], d: Dest) => {
    try {
      const folder = await api<{ id: string }>('/library/paths', { method: 'POST', body: JSON.stringify({ clientId: d.clientId, segments: segments(d, s!) }) })
      addUploads(files, taskId!, folder.id)
    } catch (error) { ui.toast(message(error), { bad: true }) }
  }
  const add = (files: File[]) => {
    if (!files.length) return
    if (onFiles) { onFiles(files); return }
    if (!taskId) return
    if (!dest) { addUploads(files, taskId); return }
    if (!dest.clientId) { choose(d => void send(files, d)); return }
    void send(files, dest)
  }
  const mine = list.filter(u => u.taskId === taskId && u.state !== 'done')
  return <div className="upl">
    {dest && <div className="saveto"><I n="folder" s={16} /><span>Saves to <b dir="auto">{dest.clientId ? [clientOf(dest), ...segments(dest, s!)].join(' › ') : 'a client folder you choose'}</b></span>
      <button type="button" className="lnk" aria-label="Change where files are saved" onClick={() => choose()}>Change</button></div>}
    <div className={cx('drop', over && 'over')} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
    onDrop={e => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]) }}>
    <I n="cloud-upload" s={24} /><p><button type="button" className="lnk" onClick={() => input.current?.click()}>Browse files</button>{phone() ? '' : ' or drop them here'}
      <small>Photos, video, RAW, PSD, AI, PDF, ZIP. Large files resume if the connection drops.</small></p>
    <input ref={input} type="file" multiple className="sr" tabIndex={-1} aria-label="Choose files" onChange={e => { add([...e.target.files ?? []]); e.target.value = '' }} /></div>
    {mine.length > 0 && <ul className="fl">{mine.map(u => <UpRow key={u.id} u={u} />)}</ul>}</div>
}

export function Tray() {
  const ws = useWS(), list = useUploads(), [open, setOpen] = useState(true)
  if (!list.length || ws.openId || ws.form) return null
  const active = list.filter(u => u.state === 'up' || u.state === 'wait').length, failed = list.filter(u => u.state === 'fail').length
  const done = list.filter(u => u.state === 'done').length, total = list.reduce((s, u) => s + u.size, 0), sent = list.reduce((s, u) => s + u.received, 0)
  const p = total ? sent / total * 100 : 100
  return <aside className={cx('tray', !open && 'min')} aria-label="Uploads"><header>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><b>{active ? `Uploading ${pl(active, 'file')}` : failed ? `${pl(failed, 'upload')} need${failed === 1 ? 's' : ''} attention` : `${pl(done, 'file')} uploaded`}</b>
      <span>{active ? Math.floor(p) + '%' : ''}</span><I n={open ? 'chevron-down' : 'chevron-right'} s={16} /></button>
    {!active && <IBtn icon="x" label="Dismiss" onClick={clearUploads} />}</header>
    {!open && active > 0 && <Bar v={p} />}{open && <ul className="fl">{list.map(u => <UpRow key={u.id} u={u} />)}</ul>}</aside>
}

const libUrl = (id: string, preview = false) => `/api/library/files/${encodeURIComponent(id)}${preview ? '?preview=true' : ''}`
const native = (x: LibEntry) => x.mimeType.startsWith('application/vnd.google-apps.')
const canPrevLib = (x: LibEntry) => PREVIEW.test(x.mimeType)

function LibPreview({ x }: { x: LibEntry }) {
  const { closeModal } = useUI(), t = ftype(x.name)
  return <Layer title={x.name} wide head={<h2 className="plainh">{x.name}</h2>} onClose={closeModal}
    foot={<><Btn onClick={closeModal}>Close</Btn>{x.link && <a className="btn" href={x.link} target="_blank" rel="noreferrer"><I n="external-link" /><span>Open in Drive</span></a>}
      <a className="btn pri" href={libUrl(x.id)} download><I n="download" /><span>Download</span></a></>}>
    <div className={'pv t-' + t}>{x.mimeType.startsWith('image/') ? <img src={libUrl(x.id, true)} alt={x.name} />
      : x.mimeType.startsWith('video/') ? <video src={libUrl(x.id, true)} controls preload="metadata" />
        : <div className="sheet1"><h3>{x.name.replace(/\.\w+$/, '').replace(/_/g, ' ')}</h3>{[92, 100, 84, 0, 96, 100, 70].map((w, i) => w ? <i key={i} style={{ width: w + '%' }} /> : <br key={i} />)}</div>}</div>
    {x.mimeType === 'application/pdf' && <p className="hint"><a className="lnk" href={libUrl(x.id, true)} target="_blank" rel="noreferrer">Open the PDF in a new tab</a> to read it in full.</p>}
    <dl className="meta2"><div><dt>Size</dt><dd>{x.sizeBytes == null ? '—' : fmtSize(x.sizeBytes)}</dd></div><div><dt>Added by</dt><dd>{x.modifiedBy ?? 'Unknown'}</dd></div>
      <div><dt>Modified</dt><dd>{x.modifiedAt ? fmtStamp(x.modifiedAt) : '—'}</dd></div><div><dt>Task</dt><dd>{x.taskTitle ?? 'Not linked'}</dd></div></dl>
  </Layer>
}

function NewFolder({ parent, shoot, onDone }: { parent: Listing; shoot: boolean; onDone: () => void }) {
  const { closeModal } = useUI(), ws = useWS(), [name, setName] = useState(''), [date, setDate] = useState(ws.today), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const save = async () => {
    if (!name.trim()) { setErr(shoot ? 'Name the shoot' : 'Name the folder'); return }
    setBusy(true)
    try {
      await api('/library/folders', { method: 'POST', body: JSON.stringify({ parentId: parent.id, name: shoot ? `${date} - ${name.trim()}` : name.trim() }) })
      closeModal(); onDone()
    } catch (error) { setErr(message(error)); setBusy(false) }
  }
  return <Layer title={shoot ? 'New shoot' : 'New folder'} onClose={closeModal} foot={<><Btn onClick={closeModal}>Cancel</Btn><Btn k="pri" disabled={busy} onClick={() => void save()}>{busy ? 'Creating…' : 'Create'}</Btn></>}>
    <form onSubmit={e => { e.preventDefault(); void save() }}>
      {shoot && <Field label="Shoot date" id="nf-date"><input id="nf-date" type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} /></Field>}
      <Field label={shoot ? 'Shoot name' : 'Folder name'} id="nf-name" err={err} hint={shoot ? `Creates “${date} - ${name.trim() || 'Product Shoot'}” with its standard subfolders.` : undefined}>
        <input id="nf-name" data-af="" maxLength={shoot ? 80 : 120} placeholder={shoot ? 'Product Shoot' : ''} value={name} onChange={e => { setName(e.target.value); setErr('') }} /></Field>
      <button type="submit" className="sr" tabIndex={-1} aria-hidden="true">Create</button></form>
  </Layer>
}

const LSORTS: [string, string][] = [['name', 'Name'], ['sizeBytes', 'Size'], ['modifiedBy', 'Added by'], ['modifiedAt', 'Modified']]

/** Live view of the workspace folders in Google Drive. Files added directly in Drive appear here too. */
export function Library({ start, clip }: { start: string; clip?: boolean }) {
  const ws = useWS(), ui = useUI(), pick = usePick(), s = useStructure()
  const [id, setId] = useState(start), [data, setData] = useState<Listing | null>(null), [err, setErr] = useState('')
  const [q, setQ] = useState(''), [type, setType] = useState('all'), [sort, setSort] = useState<[string, 1 | -1]>(['name', 1])
  const [over, setOver] = useState(false), [tick, setTick] = useState(0), input = useRef<HTMLInputElement>(null)
  const list = useUploads()
  useEffect(() => { setId(start) }, [start])
  useEffect(() => {
    let live = true
    setErr('')
    api<Listing>('/library/folders/' + encodeURIComponent(id)).then(x => { if (live) setData(x) }).catch(error => { if (live) { setErr(message(error)); setData(null) } })
    return () => { live = false }
  }, [id, tick])
  useEffect(() => onUploaded((_, folder) => { if (folder && (folder === id || folder === data?.id)) setTick(t => t + 1) }), [id, data?.id])
  const refresh = () => setTick(t => t + 1)
  const go = (next: string) => { setId(next); setQ(''); setType('all') }
  if (err) return <Empty title="The workspace folders could not be loaded" text={err}><Btn icon="refresh-cw" onClick={refresh}>Try again</Btn></Empty>
  if (!data) return <p className="hint">Loading folders…</p>
  const crumbs = clip ? data.path.slice(Math.max(0, data.path.findIndex(c => c.id === start))) : data.path
  const atRoot = data.path.length === 1, shoot = !!s?.shoots[data.name]
  const n = q.trim().toLowerCase()
  const match = (x: LibEntry) => (!n || x.name.toLowerCase().includes(n)) && (type === 'all' || (!x.folder && ftype(x.name) === type))
  const folders = data.entries.filter(x => x.folder && match(x))
  const [key, dir] = sort
  const files = data.entries.filter(x => !x.folder && match(x)).sort((a, b) => (key === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true })
    : key === 'sizeBytes' ? (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0) : key === 'modifiedBy' ? (a.modifiedBy ?? '').localeCompare(b.modifiedBy ?? '')
      : (a.modifiedAt ?? '').localeCompare(b.modifiedAt ?? '')) * dir)
  const sortBy = (k: string) => setSort([k, key === k ? (dir * -1 as 1 | -1) : 1])
  const upload = (picked: File[]) => { if (picked.length && !atRoot) addUploads(picked, null, data.id) }
  const open = (x: LibEntry) => native(x) ? x.link && window.open(x.link, '_blank', 'noopener') : canPrevLib(x) ? ui.modal(<LibPreview x={x} />)
    : (() => { const a = document.createElement('a'); a.href = libUrl(x.id); a.download = x.name; a.click() })()
  const trash = (x: LibEntry) => ui.confirm({
    title: 'Move this file to the trash?', text: `“${x.name}” moves to the Google Drive trash, where it can be restored for 30 days.`, label: 'Move to trash',
    run: async () => {
      try { await api('/library/files/' + encodeURIComponent(x.id), { method: 'DELETE' }); ui.toast('File moved to the trash'); refresh() }
      catch (error) { ui.toast(message(error), { bad: true }) }
    },
  })
  const busy = list.filter(u => u.folderId === data.id && u.state !== 'done')
  return <div className={cx('flib', over && 'over')} onDragOver={e => { if (!atRoot) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
    onDrop={e => { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]) }}>
    <div className="tools"><Search id="fq" value={q} onInput={setQ} ph={'Search in ' + data.name} />
      <button type="button" className={cx('fbtn', type !== 'all' && 'on')} onClick={e => pick.one(e, 'File type', [['all', 'All types'], ...Object.entries(FT).map(([k, v]) => [k, v[0], <I n={v[1]} s={17} />] as [string, string, React.ReactNode])], type, setType)}>
        {type === 'all' ? 'File type' : FT[type][0]}<I n="chevron-down" s={14} /></button>
      <button type="button" className="fbtn" onClick={e => pick.one(e, 'Sort by', LSORTS, key, v => setSort([v, v === 'modifiedAt' || v === 'sizeBytes' ? -1 : 1]))}>
        <I n="arrow-up-down" s={15} />{LSORTS.find(x => x[0] === key)![1]}</button><span className="sp" />
      <IBtn icon="refresh-cw" label="Refresh" onClick={refresh} />
      {data.link && <a className="ib" href={data.link} target="_blank" rel="noreferrer" aria-label="Open in Google Drive" data-tip="Open in Google Drive"><I n="external-link" /></a>}
      {!atRoot && <Btn icon="folder-plus" onClick={() => ui.modal(<NewFolder parent={data} shoot={shoot} onDone={refresh} />)}>{shoot ? 'New shoot' : 'New folder'}</Btn>}
      {!atRoot && <Btn k="pri" icon="upload" onClick={() => input.current?.click()}>Upload files</Btn>}
      <input ref={input} type="file" multiple className="sr" tabIndex={-1} aria-label="Choose files to upload here" onChange={e => { upload([...e.target.files ?? []]); e.target.value = '' }} /></div>
    <nav className="crumbs" aria-label="Folder path">{crumbs.map((c, i) => <span key={c.id} className="ic">{i > 0 && <I n="chevron-right" s={14} />}
      {i === crumbs.length - 1 ? <b aria-current="page">{c.name}</b> : <button type="button" onClick={() => go(c.id)}>{c.name}</button>}</span>)}</nav>
    {busy.length > 0 && <ul className="fl">{busy.map(u => <UpRow key={u.id} u={u} />)}</ul>}
    {folders.length > 0 && <div className="folds">{folders.map(x => <button type="button" key={x.id} onClick={() => go(x.id)}><I n="folder" s={22} />
      <span><b dir="auto">{x.name}</b><small>Folder</small></span></button>)}</div>}
    {files.length > 0 && <div className="tw"><table className="tt ft"><thead><tr>{[['name', 'Name'], ['task', 'Task'], ['sizeBytes', 'Size'], ['modifiedBy', 'Added by'], ['modifiedAt', 'Modified']].map(([k, label]) =>
      <th key={k} className={'k-' + (k === 'sizeBytes' ? 'mb' : k === 'modifiedBy' ? 'by' : k === 'modifiedAt' ? 'at' : k)}>{k === 'task' ? label : <button type="button" onClick={() => sortBy(k)}>{label}
        {key === k && <I n={dir > 0 ? 'arrow-up' : 'arrow-down'} s={13} />}</button>}</th>)}<th className="k-act"><span className="sr">Actions</span></th></tr></thead>
      <tbody>{files.map(x => <tr key={x.id} onClick={() => open(x)}>
        <td className="k-name"><span className="fnm"><Thumb f={x} s={34} src={libUrl(x.id, true)} /><button type="button" className="tname" onClick={e => { e.stopPropagation(); open(x) }}>{x.name}</button></span></td>
        <td className="k-task">{x.taskId != null && x.taskTitle ? <button type="button" className="lnk" onClick={e => { e.stopPropagation(); ws.openTask(x.taskId) }}>{x.taskTitle}</button> : '—'}</td>
        <td className="k-mb nw">{x.sizeBytes == null ? '—' : fmtSize(x.sizeBytes)}</td><td className="k-by nw">{x.modifiedBy ?? '—'}</td>
        <td className="k-at nw">{x.modifiedAt ? agoDay(x.modifiedAt) : '—'}</td>
        <td className="k-act" onClick={e => e.stopPropagation()}><IBtn icon="ellipsis" label="File actions" onClick={e => pick.menu(e, [
          canPrevLib(x) && { icon: 'eye', name: 'Preview', run: () => ui.modal(<LibPreview x={x} />) },
          !native(x) && { icon: 'download', name: 'Download', run: () => { const a = document.createElement('a'); a.href = libUrl(x.id); a.download = x.name; a.click() } },
          !!x.link && { icon: 'external-link', name: 'Open in Google Drive', run: () => { window.open(x.link!, '_blank', 'noopener') } },
          x.taskId != null && { icon: 'square-check', name: 'Open task', run: () => ws.openTask(x.taskId) },
          ws.manager && '-', ws.manager && { icon: 'trash-2', name: 'Move to trash', danger: true, run: () => trash(x) }])} /></td></tr>)}</tbody></table></div>}
    {!folders.length && !files.length && <Empty title={n || type !== 'all' ? 'Nothing matches' : 'This folder is empty'}
      text={n || type !== 'all' ? 'Try another word or file type.' : atRoot ? 'Client folders appear here.' : 'Drop files here or use Upload files. Files added in Google Drive show up here too.'}>
      {(n || type !== 'all') && <Btn onClick={() => { setQ(''); setType('all') }}>Clear search</Btn>}</Empty>}
    {!atRoot && <p className="hint libdrop"><I n="cloud-upload" s={16} />{phone() ? 'Files you upload here' : 'Drop files anywhere on this page. They'} go straight to this folder in Google Drive.</p>}
  </div>
}

export function ClientFiles({ clientId }: { clientId: number }) {
  const [folder, setFolder] = useState<string | null>(null), [err, setErr] = useState('')
  useEffect(() => {
    let live = true
    api<{ id: string }>('/library/clients/' + clientId).then(x => { if (live) setFolder(x.id) }).catch(error => { if (live) setErr(message(error)) })
    return () => { live = false }
  }, [clientId])
  if (err) return <Empty title="This client’s folder could not be opened" text={err} />
  return folder ? <Library start={folder} clip /> : <p className="hint">Opening the client folder…</p>
}

export function FilesPage() {
  return <div className="page"><Library start="root" /></div>
}
