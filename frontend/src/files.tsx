import { useRef, useState } from 'react'
import { api, message } from './api'
import { useWS } from './state'
import { byUrg, cx, open_ } from './lib/model'
import { agoDay, fmtSize, fmtStamp, pl } from './lib/time'
import type { Attachment, Task } from './types'
import { addUploads, cancelUpload, clearUploads, eta, retryUpload, useUploads, type Up } from './uploads'
import { I, type IconName } from './ui/icons'
import { Layer, phone, useUI } from './ui/layers'
import { Bar, Btn, Empty, Field, IBtn, Search } from './ui/parts'
import { clientName, usePick } from './tasks/bits'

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
export function Thumb({ f, s = 40 }: { f: { name: string; mimeType?: string; id?: number; taskId?: number; sizeBytes?: number }; s?: number }) {
  const t = ftype(f.name), real = f.id && f.mimeType && /^image\/(png|jpeg|gif|webp)$/.test(f.mimeType) && (f.sizeBytes ?? 0) < 25e6
  return <span className={'th t-' + t} style={{ '--s': s + 'px' } as React.CSSProperties}>
    {real ? <img src={fileUrl(f as Attachment, true)} alt="" loading="lazy" /> : t === 'img' || t === 'vid' ? <><Art name={f.name} />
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

/** Drop zone for one task. Without a task yet, files are handed to onFiles and uploaded after the task is created. */
export function Uploader({ taskId, onFiles }: { taskId?: number; onFiles?: (files: File[]) => void }) {
  const list = useUploads(), [over, setOver] = useState(false), input = useRef<HTMLInputElement>(null)
  const add = (files: File[]) => { if (!files.length) return; if (onFiles) onFiles(files); else if (taskId) addUploads(files, taskId) }
  const mine = list.filter(u => u.taskId === taskId && u.state !== 'done')
  return <div className="upl"><div className={cx('drop', over && 'over')} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
    onDrop={e => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]) }}>
    <I n="cloud-upload" s={24} /><p><button type="button" className="lnk" onClick={() => input.current?.click()}>Browse files</button>{phone() ? '' : ' or drop them here'}
      <small>Photos, video, PSD, AI, PDF, ZIP. Large files resume if the connection drops.</small></p>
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

function UploadTo({ tasks }: { tasks: Task[] }) {
  const { closeModal } = useUI(), pick = usePick(), [task, setTask] = useState<number | null>(tasks.length === 1 ? tasks[0].id : null)
  const chosen = tasks.find(t => t.id === task)
  return <Layer title="Upload files" onClose={closeModal} foot={<Btn k="pri" onClick={closeModal}>Done</Btn>}>
    <p className="ctext">Files are filed under the client and task you choose.</p>
    <Field label="Task" id="u-task"><button type="button" id="u-task" className="sel" onClick={e => pick.one(e, 'Task',
      tasks.map(t => [t.id, <span className="two">{t.title}<small>{clientName(t)}</small></span>]), task, setTask, { w: 320 })}>
      {chosen ? chosen.title : <span className="mut">Choose a task</span>}<I n="chevron-down" s={16} /></button></Field>
    {task && <Uploader key={task} taskId={task} />}</Layer>
}

const SORTS: [string, string][] = [['name', 'Name'], ['sizeBytes', 'Size'], ['uploadedBy', 'Uploaded by'], ['createdAt', 'Uploaded']]
type FileFilter = { path: string[]; q: string; type: string; sort: string; dir: 1 | -1 }

export function Browser({ files, tasks, rootName, level0 }: { files: Attachment[]; tasks: Task[]; rootName: string; level0?: string }) {
  const ws = useWS(), ui = useUI(), pick = usePick(), fa = useFileActions()
  const [f, setF] = useState<FileFilter>({ path: [], q: '', type: 'all', sort: 'createdAt', dir: -1 })
  const byId = new Map(tasks.map(t => [t.id, t]))
  const fold = (t: Task) => ({ c: clientName(t), t: t.title })
  const path = level0 ? [level0, ...f.path] : f.path
  const inP = (t: Task) => { const x = fold(t); return (!path[0] || x.c === path[0]) && (!path[1] || x.t === path[1]) }
  const q = f.q.trim().toLowerCase()
  const here = files.filter(x => { const t = byId.get(x.taskId); return t && inP(t) })
  const vis = here.filter(x => (f.type === 'all' || ftype(x.name) === f.type) && (!q || x.name.toLowerCase().includes(q) || byId.get(x.taskId)!.title.toLowerCase().includes(q)))
  const flat = !!q || f.type !== 'all' || path.length >= 2
  const folders = path.length >= 2 ? [] : [...new Set(tasks.filter(inP).map(t => path.length ? fold(t).t : fold(t).c))].sort().map(n => {
    const l = here.filter(x => { const z = fold(byId.get(x.taskId)!); return (path.length ? z.t : z.c) === n })
    return { n, c: l.length, size: l.reduce((s, x) => s + x.sizeBytes, 0) }
  })
  const sorted = [...vis].sort((a, b) => (f.sort === 'name' ? a.name.localeCompare(b.name) : f.sort === 'uploadedBy' ? (a.uploadedBy ?? '').localeCompare(b.uploadedBy ?? '')
    : f.sort === 'sizeBytes' ? a.sizeBytes - b.sizeBytes : a.createdAt.localeCompare(b.createdAt)) * f.dir)
  const nav = (p: string[]) => setF({ ...f, path: p, q: '', type: 'all' })
  const crumbs = [rootName, ...f.path], ctx = tasks.filter(inP)
  const open = (x: Attachment) => canPrev(x) ? fa.preview(x) : ws.openTask(x.taskId)
  const sortBy = (k: string) => setF({ ...f, sort: k, dir: f.sort === k ? (f.dir * -1 as 1 | -1) : 1 })
  const upload = () => ui.modal(<UploadTo tasks={[...ctx].sort((a, b) => Number(open_(b)) - Number(open_(a)) || byUrg(a, b))} />)
  return <>
    <div className="tools"><Search id="fq" value={f.q} onInput={v => setF({ ...f, q: v })} ph={path.length ? 'Search in ' + path[path.length - 1] : 'Search all files'} />
      <button type="button" className={cx('fbtn', f.type !== 'all' && 'on')} onClick={e => pick.one(e, 'File type', [['all', 'All types'], ...Object.entries(FT).map(([k, v]) => [k, v[0], <I n={v[1]} s={17} />] as [string, string, React.ReactNode])], f.type, v => setF({ ...f, type: v }))}>
        {f.type === 'all' ? 'File type' : FT[f.type][0]}<I n="chevron-down" s={14} /></button>
      <button type="button" className="fbtn" onClick={e => pick.one(e, 'Sort by', SORTS, f.sort, v => setF({ ...f, sort: v, dir: v === 'createdAt' || v === 'sizeBytes' ? -1 : 1 }))}>
        <I n="arrow-up-down" s={15} />{SORTS.find(x => x[0] === f.sort)![1]}</button><span className="sp" />
      <Btn k="pri" icon="upload" disabled={!ctx.length} onClick={upload}>Upload files</Btn></div>
    <nav className="crumbs" aria-label="Folder path">{crumbs.map((c, i) => <span key={i} className="ic">{i > 0 && <I n="chevron-right" s={14} />}
      {i === crumbs.length - 1 ? <b aria-current="page">{c}</b> : <button type="button" onClick={() => nav(f.path.slice(0, i))}>{c}</button>}</span>)}</nav>
    {!flat && folders.length > 0 && <div className="folds">{folders.map(x => <button type="button" key={x.n} onClick={() => nav([...f.path, x.n])}><I n="folder" s={22} />
      <span><b dir="auto">{x.n}</b><small>{x.c ? `${pl(x.c, 'file')}, ${fmtSize(x.size)}` : 'Empty'}</small></span></button>)}</div>}
    {!flat && sorted.length > 0 && <h2 className="fh">Recent files</h2>}
    {sorted.length ? <div className="tw"><table className="tt ft"><thead><tr>{[['name', 'Name'], ['task', 'Task'], ['sizeBytes', 'Size'], ['uploadedBy', 'Uploaded by'], ['createdAt', 'Uploaded']].map(([k, n]) =>
      <th key={k} className={'k-' + (k === 'sizeBytes' ? 'mb' : k === 'uploadedBy' ? 'by' : k === 'createdAt' ? 'at' : k)}>{k === 'task' ? n : <button type="button" onClick={() => sortBy(k)}>{n}
        {f.sort === k && <I n={f.dir > 0 ? 'arrow-up' : 'arrow-down'} s={13} />}</button>}</th>)}<th className="k-act"><span className="sr">Actions</span></th></tr></thead>
      <tbody>{(flat ? sorted : sorted.slice(0, 8)).map(x => <tr key={x.id} onClick={() => open(x)}>
        <td className="k-name"><span className="fnm"><Thumb f={x} s={34} /><button type="button" className="tname" onClick={e => { e.stopPropagation(); open(x) }}>{x.name}</button></span></td>
        <td className="k-task">{byId.get(x.taskId)!.title}</td><td className="k-mb nw">{fmtSize(x.sizeBytes)}</td><td className="k-by nw">{x.uploadedBy ?? '—'}</td>
        <td className="k-at nw">{agoDay(x.createdAt)}</td>
        <td className="k-act" onClick={e => e.stopPropagation()}><IBtn icon="ellipsis" label="File actions" onClick={e => pick.menu(e, [
          canPrev(x) && { icon: 'eye', name: 'Preview', run: () => fa.preview(x) }, { icon: 'download', name: 'Download', run: () => fa.download(x) },
          { icon: 'square-check', name: 'Open task', run: () => ws.openTask(x.taskId) }, fa.canDelete && '-', fa.canDelete && { icon: 'trash-2', name: 'Delete', danger: true, run: () => fa.remove(x) }])} /></td></tr>)}</tbody></table></div>
      : (flat || !folders.length) && <Empty title={q || f.type !== 'all' ? 'No files match' : 'No files here yet'} text={q || f.type !== 'all' ? 'Try another word or file type.' : 'Files attached to these tasks appear here automatically.'}>
        {q || f.type !== 'all' ? <Btn onClick={() => setF({ ...f, q: '', type: 'all' })}>Clear search</Btn> : ctx.length > 0 && <Btn icon="upload" onClick={upload}>Upload files</Btn>}</Empty>}
  </>
}

export function FilesPage() {
  const ws = useWS()
  return <div className="page">{ws.tasks.length ? <Browser files={ws.files} tasks={ws.tasks} rootName="PARTT Workspace" />
    : <Empty title="No files yet" text="Folders appear as soon as the first file is attached to a task." />}</div>
}
