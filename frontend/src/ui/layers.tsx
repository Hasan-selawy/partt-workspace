import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cx } from '../lib/model'
import { I, type IconName } from './icons'
import { Btn, IBtn } from './parts'

export const phone = () => window.innerWidth < 720

/** Re-renders when the window crosses one of the layout breakpoints. */
export function useWidth() {
  const bands = [720, 900, 1000, 1100, 1180, 1320]
  const band = () => bands.filter(x => window.innerWidth >= x).length
  const [, setBand] = useState(band)
  useEffect(() => {
    const resize = () => setBand(band)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  return window.innerWidth
}

type PopOpts = { title?: string; w?: number; end?: boolean; multi?: boolean; role?: string; grid?: boolean }
type Pop = PopOpts & { el: HTMLElement; r: DOMRect; render: () => ReactNode; key: number }
type Toast = { id: number; msg: string; bad?: boolean; undo?: () => void }
type Confirm = { title: string; text: ReactNode; label: string; safe?: boolean; run: () => unknown }
type UI = {
  pop: (e: { currentTarget: EventTarget }, render: () => ReactNode, o?: PopOpts) => void
  closePop: () => void
  modal: (node: ReactNode) => void
  closeModal: () => void
  toast: (msg: string, o?: { bad?: boolean; undo?: () => void }) => void
  confirm: (c: Confirm) => void
}
type UIState = { current: Pop | null; modals: { key: number; node: ReactNode }[]; toasts: Toast[] }
const Ctx = createContext<(UI & UIState & { setPop: (p: Pop | null) => void; dismiss: (t: Toast) => void }) | null>(null)
export const useUI = (): UI => useContext(Ctx)!

let seq = 0
export function UIProvider({ children }: { children: ReactNode }) {
  const [pop, setPop] = useState<Pop | null>(null)
  const [modals, setModals] = useState<UIState['modals']>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const api = useRef<UI>(null!)
  if (!api.current) api.current = {
    pop: (e, render, o = {}) => {
      const el = e.currentTarget as HTMLElement
      setPop({ el, r: el.getBoundingClientRect(), render, key: ++seq, ...o })
    },
    closePop: () => setPop(p => { if (p?.el.isConnected) p.el.focus({ preventScroll: true }); return null }),
    modal: node => { setPop(null); setModals(m => [...m, { key: ++seq, node }]) },
    closeModal: () => setModals(m => m.slice(0, -1)),
    toast: (msg, o = {}) => {
      const id = ++seq
      setToasts(t => [...t.slice(-2), { id, msg, ...o }])
      window.setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), o.undo ? 7000 : 4200)
    },
    confirm: c => api.current.modal(<ConfirmLayer {...c} />),
  }
  const dismiss = (t: Toast) => setToasts(all => all.filter(x => x !== t))
  return <Ctx.Provider value={{ ...api.current, current: pop, modals, toasts, setPop, dismiss }}>{children}</Ctx.Provider>
}

function ConfirmLayer({ title, text, label, safe, run }: Confirm) {
  const { closeModal } = useUI()
  return <Layer title={title} onClose={closeModal} foot={<><Btn onClick={closeModal}>Cancel</Btn>
    <Btn k={safe ? 'pri' : 'danger'} data-af="" onClick={() => { closeModal(); run() }}>{label}</Btn></>}>
    <p className="ctext">{text}</p></Layer>
}

/** Renders popovers, modals and toasts inside the app tree so they can read workspace data. */
export function UIHost() {
  const ui = useContext(Ctx)!
  return <>{ui.modals.map(m => <div key={m.key}>{m.node}</div>)}<PopHost />
    <div className="toasts" role="status" aria-live="polite">{ui.toasts.map(t => <div key={t.id} className={cx('toast', t.bad && 'bad')}>
      <I n={t.bad ? 'triangle-alert' : 'check'} s={17} /><span>{t.msg}</span>
      {t.undo && <button type="button" onClick={() => { t.undo!(); ui.dismiss(t) }}>Undo</button>}</div>)}</div></>
}

function PopHost() {
  const { current: p, closePop } = useContext(Ctx)!
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ x?: number; y?: number; sheet?: boolean } | null>(null)
  useLayoutEffect(() => {
    if (!p) { setPos(null); return }
    if (phone()) { setPos({ sheet: true }); return }
    const b = ref.current!.getBoundingClientRect(), r = p.r
    let y = r.bottom + 6
    const x = p.end ? r.right - b.width : r.left
    if (y + b.height > innerHeight - 8) y = r.top - b.height - 6 > 8 ? r.top - b.height - 6 : Math.max(8, innerHeight - b.height - 8)
    setPos({ x: Math.max(8, Math.min(x, innerWidth - b.width - 8)), y })
  }, [p?.key])
  useEffect(() => {
    if (!p || !pos || !ref.current) return
    ref.current.querySelector<HTMLElement>('[data-af],[aria-checked=true],[data-mi]')?.focus({ preventScroll: true })
  }, [p?.key, !!pos])
  useEffect(() => {
    if (!p) return
    const close = () => closePop()
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop() } }
    window.addEventListener('resize', close)
    window.addEventListener('keydown', esc, true)
    return () => { window.removeEventListener('resize', close); window.removeEventListener('keydown', esc, true) }
  }, [p?.key])
  if (!p) return null
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const items = [...ref.current!.querySelectorAll<HTMLElement>('[data-mi]')], i = items.indexOf(document.activeElement as HTMLElement)
      if (items.length && !(p.grid && i < 0 && document.activeElement?.tagName === 'BUTTON')) {
        e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
      }
    }
    if (e.key === 'Tab' && !p.multi) { e.preventDefault(); closePop() }
  }
  const style = pos && !pos.sheet ? { left: pos.x, top: pos.y, width: p.w } : pos ? {} : { visibility: 'hidden' as const, width: p.w }
  return <div className={cx('pophost', pos?.sheet && 'sheet')} onMouseDown={e => e.target === e.currentTarget && closePop()} onKeyDown={key}>
    <div ref={ref} className="pop" role={p.role ?? 'menu'} aria-label={p.title} style={style}>
      {phone() && <div className="grab"><b>{p.title ?? 'Choose'}</b><IBtn icon="x" label="Close" onClick={closePop} /></div>}
      <div className="popb">{p.render()}</div></div></div>
}

export const MI = ({ on, icon, children, onClick, danger, multi, disabled }: {
  on?: boolean | null; icon?: IconName | ReactNode; children: ReactNode; onClick: () => void; danger?: boolean; multi?: boolean; disabled?: boolean
}) => <button type="button" data-mi="" className={cx('mi', danger && 'danger')} disabled={disabled}
  role={multi ? 'menuitemcheckbox' : on != null ? 'menuitemradio' : 'menuitem'} aria-checked={on != null ? !!on : undefined} onClick={onClick}>
  {multi && <span className={cx('cb', on && 'on')}>{on && <I n="check" s={13} />}</span>}
  {icon && (typeof icon === 'string' ? <I n={icon as IconName} s={17} /> : icon)}
  <span className="mil">{children}</span>{on && !multi && <I n="check" s={16} />}</button>

/** Keeps the selection inside the popover so toggles redraw without closing it. */
export function Many<T>({ opts, value, onChange, clear = true }: { opts: [T, ReactNode, ReactNode?][]; value: T[]; onChange: (v: T[]) => void; clear?: boolean }) {
  const [v, setV] = useState(value)
  const set = (next: T[]) => { setV(next); onChange(next) }
  return <>{opts.map(([o, n, ic], i) => <MI key={i} multi on={v.includes(o)} icon={ic} onClick={() => set(v.includes(o) ? v.filter(x => x !== o) : [...v, o])}>{n}</MI>)}
    {clear && v.length > 0 && <><hr /><MI icon="x" onClick={() => set([])}>Clear</MI></>}</>
}

export function usePickers() {
  const { pop, closePop } = useUI()
  const one = <T,>(e: { currentTarget: EventTarget }, title: string, opts: [T, ReactNode, ReactNode?][], val: T | null, cb: (v: T) => void, o: PopOpts = {}) =>
    pop(e, () => opts.map(([v, n, ic], i) => <MI key={i} on={v === val} icon={ic} onClick={() => { closePop(); cb(v) }}>{n}</MI>), { title, w: 220, ...o })
  const many = <T,>(e: { currentTarget: EventTarget }, title: string, opts: [T, ReactNode, ReactNode?][], val: T[], cb: (v: T[]) => void) =>
    pop(e, () => <Many opts={opts} value={val} onChange={cb} />, { title, w: 230, multi: true })
  type Item = { icon?: IconName; name: string; run: () => void; danger?: boolean; disabled?: boolean } | '-' | false | null | undefined
  const menu = (e: React.MouseEvent, items: Item[], title = 'Actions') => {
    e.stopPropagation()
    const list = items.filter(Boolean) as Exclude<Item, false | null | undefined>[]
    pop(e, () => list.map((i, n) => i === '-' ? <hr key={n} /> : <MI key={n} icon={i.icon} danger={i.danger} disabled={i.disabled}
      onClick={() => { closePop(); i.run() }}>{i.name}</MI>), { title, w: 210, end: true })
  }
  return { one, many, menu, pop, closePop }
}

export function Layer({ kind = 'modal', title, onClose, children, foot, wide, head }: {
  kind?: 'modal' | 'drawer'; title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean; head?: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const first = ref.current!.querySelector<HTMLElement>('[data-af]') ?? ref.current!
    first.focus({ preventScroll: true })
    return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }) }
  }, [])
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      if (document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement) (document.activeElement as HTMLElement).blur()
      onClose(); return
    }
    if (e.key !== 'Tab') return
    const all = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select,textarea,a[href],[tabindex="0"]')].filter(x => x.offsetParent)
    if (!all.length) return
    const i = all.indexOf(document.activeElement as HTMLElement)
    if (e.shiftKey && i <= 0) { e.preventDefault(); all[all.length - 1].focus() }
    else if (!e.shiftKey && i === all.length - 1) { e.preventDefault(); all[0].focus() }
  }
  return <div className={'layer ' + kind} onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <section ref={ref} tabIndex={-1} className={cx('panel', wide && 'wide')} role="dialog" aria-modal="true" aria-label={title} onKeyDown={key}>
      <header className="ph">{head ?? <h2>{title}</h2>}<IBtn icon="x" label="Close" onClick={onClose} /></header>
      <div className="pb">{children}</div>{foot && <footer className="pf">{foot}</footer>}</section></div>
}
