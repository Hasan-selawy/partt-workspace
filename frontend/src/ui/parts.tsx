import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cx, initials, pN } from '../lib/model'
import { pl } from '../lib/time'
import type { Person, Priority, Status } from '../types'
import { Mark } from './brand'
import { I, type IconName } from './icons'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>
export function Btn({ k = 'plain', icon, sm, children, className, type = 'button', ...rest }:
  ButtonProps & { k?: string; icon?: IconName; sm?: boolean }) {
  return <button type={type} {...rest} className={cx('btn', k, sm && 'sm', !children && 'sq', className)}>
    {icon && <I n={icon} s={sm ? 16 : 18} />}{children != null && children !== false && <span>{children}</span>}
  </button>
}
export const IBtn = ({ icon, label, s = 18, className, ...rest }: ButtonProps & { icon: IconName; label: string; s?: number }) =>
  <button type="button" aria-label={label} data-tip={label} {...rest} className={cx('ib', className)}><I n={icon} s={s} /></button>

export type AvPerson = Pick<Person, 'name' | 'color'> & { active?: boolean }
export const Av = ({ p, s = 26 }: { p: AvPerson; s?: number }) =>
  <span className={cx('av', 'c' + (p.color % 7), p.active === false && 'off')} style={{ '--s': s + 'px' } as React.CSSProperties} title={p.name}>{initials(p.name)}</span>

export function Avs({ people, s = 26, max = 3, name, team }: { people: AvPerson[]; s?: number; max?: number; name?: boolean; team?: number }) {
  if (!people.length) return <span className="mut">Unassigned</span>
  const shown = people.slice(0, people.length > max ? max - 1 : max), extra = people.slice(shown.length)
  return <span className="avs" aria-label={people.map(p => p.name).join(', ')}>
    {shown.map((p, i) => <Av key={p.name + i} p={p} s={s} />)}
    {extra.length > 0 && <span className="av more" style={{ '--s': s + 'px' } as React.CSSProperties} title={extra.map(p => p.name).join(', ')}>+{extra.length}</span>}
    {name && <span className="avn">{people.length === 1 ? people[0].name : team && people.length >= team && team > 2 ? 'Entire team'
      : people.length === 2 ? people.map(p => p.name).join(', ') : pl(people.length, 'person', 'people')}</span>}
  </span>
}

const statusCls: Record<Status, string> = { TODO: 'todo', IN_PROGRESS: 'prog', TO_DISCUSS: 'discuss', WAITING: 'wait', DONE: 'done' }
/** Status shape carries the meaning, color supports it. */
export function SI({ id, s = 16 }: { id: Status; s?: number }) {
  return <svg className={'si s-' + statusCls[id]} width={s} height={s} viewBox="0 0 16 16" aria-hidden="true">
    {id === 'TODO' && <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.8" />}
    {id === 'IN_PROGRESS' && <g><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M8 4.2a3.8 3.8 0 0 1 0 7.6z" fill="currentColor" /></g>}
    {id === 'TO_DISCUSS' && <path d="M3.2 1.8h9.6c.9 0 1.6.7 1.6 1.6v6.4c0 .9-.7 1.6-1.6 1.6H7.6L4.4 14.4v-3H3.2c-.9 0-1.6-.7-1.6-1.6V3.4c0-.9.7-1.6 1.6-1.6z" fill="currentColor" />}
    {id === 'WAITING' && <g fill="currentColor"><rect x="3.2" y="2.4" width="3.4" height="11.2" rx="1" /><rect x="9.4" y="2.4" width="3.4" height="11.2" rx="1" /></g>}
    {id === 'DONE' && <g><circle cx="8" cy="8" r="7" fill="currentColor" /><path d="M4.9 8.2l2.1 2.1 4.1-4.4" fill="none" stroke="var(--bg)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></g>}
  </svg>
}
export const sCls = (id: Status) => statusCls[id]

export function PI({ id, s = 16 }: { id: Priority; s?: number }) {
  const n = pN(id)
  if (n === 3) return <svg className="pi p-urgent" width={s} height={s} viewBox="0 0 16 16" aria-hidden="true">
    <rect x="1" y="1" width="14" height="14" rx="3.4" fill="currentColor" /><path d="M8 4v4.8M8 11.6v.1" stroke="var(--bg)" strokeWidth="2" strokeLinecap="round" /></svg>
  return <svg className={'pi p-' + id.toLowerCase()} width={s} height={s} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    {[0, 1, 2].map(k => <rect key={k} x={1.6 + k * 4.7} y={10 - k * 4} width="3.2" height={4.4 + k * 4} rx="1" opacity={k <= n ? 1 : .22} />)}
  </svg>
}
const priName: Record<Priority, string> = { LOW: 'Low', NORMAL: 'Normal', HIGH: 'High', URGENT: 'Urgent' }
export const Pri = ({ id, bare }: { id: Priority; bare?: boolean }) =>
  <span className={cx('pri', 'p-' + id.toLowerCase())} title={priName[id] + ' priority'}><PI id={id} />{bare ? <span className="sr">{priName[id]}</span> : priName[id]}</span>

export const Clip = ({ n }: { n: number }) => n ? <span className="clip" title={pl(n, 'attachment')}><I n="paperclip" s={14} />{n}</span> : null
export const Bar = ({ v, label }: { v: number; label?: string }) =>
  <span className="bar" role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? 'Progress'}><i style={{ width: v + '%' }} /></span>

export const Empty = ({ title, text, children, sm }: { title: string; text?: string; children?: ReactNode; sm?: boolean }) =>
  <div className={cx('empty', sm && 'sm')}><Mark s={sm ? 36 : 56} c="ghost" /><h3>{title}</h3>{text && <p>{text}</p>}{children}</div>
export const ErrorState = ({ title, text, onRetry }: { title: string; text: string; onRetry?: () => void }) =>
  <div className="empty err" role="alert"><span className="eico"><I n="triangle-alert" s={26} /></span><h3>{title}</h3><p>{text}</p>
    {onRetry && <Btn k="pri" icon="refresh-cw" onClick={onRetry}>Try again</Btn>}</div>
export const Skel = () => <div className="skels" aria-busy="true" aria-label="Loading"><div className="sk h" /><div className="sk l" />
  <div className="skr">{[0, 1, 2, 3, 4, 5, 6].map(i => <div key={i} className="sk b" />)}</div>
  {[0, 1, 2, 3, 4, 5, 6, 7].map(i => <div key={i} className="sk r" style={{ width: 100 - i % 3 * 6 + '%' }} />)}</div>

export const Sw = ({ on, label, onChange, id, disabled }: { on: boolean; label: string; onChange: (v: boolean) => void; id?: string; disabled?: boolean }) =>
  <button type="button" id={id} role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={cx('sw', on && 'on')} onClick={() => onChange(!on)}><i /></button>

export function Seg<T extends string>({ value, opts, onChange, label }: { value: T; opts: [T, string, IconName?][]; onChange: (v: T) => void; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{opts.map(([v, n, ic]) =>
    <button type="button" key={v} aria-pressed={v === value} aria-label={ic ? n : undefined} data-tip={ic ? n : undefined} onClick={() => onChange(v)}>
      {ic ? <I n={ic} s={17} /> : n}</button>)}</div>
}

export const Field = ({ label, id, err, hint, children, opt }: { label: string; id: string; err?: string | null; hint?: ReactNode; children: ReactNode; opt?: boolean }) =>
  <div className={cx('field', err && 'bad')}><label htmlFor={id}>{label}{opt && <> <span className="mut">(optional)</span></>}</label>{children}
    {err ? <p className="ferr" id={id + '-e'}><I n="circle-alert" s={14} />{err}</p> : hint ? <p className="hint">{hint}</p> : null}</div>

export const Search = ({ id, value, onInput, ph }: { id: string; value: string; onInput: (v: string) => void; ph: string }) =>
  <label className="srch"><I n="search" s={17} /><span className="sr">{ph}</span>
    <input id={id} type="search" placeholder={ph} value={value} onChange={e => onInput(e.target.value)} /></label>

export function PwIn({ id, v, on, auto, bad }: { id: string; v: string; on: (v: string) => void; auto: string; bad?: boolean }) {
  const [show, setShow] = useState(false)
  return <div className="pw"><input id={id} type={show ? 'text' : 'password'} autoComplete={auto} value={v} aria-invalid={!!bad} onChange={e => on(e.target.value)} />
    <IBtn icon={show ? 'eye-off' : 'eye'} label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} /></div>
}
