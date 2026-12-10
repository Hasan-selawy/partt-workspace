import { dateKey } from '../dashboard'

export const DAY = 864e5
export const TZ = 'Asia/Amman'
export const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const MOL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Whole day number for a YYYY-MM-DD key, so date arithmetic never crosses a time zone. */
export const dn = (key: string) => Date.parse(key.slice(0, 10) + 'T00:00:00Z') / DAY
export const key = (n: number) => new Date(n * DAY).toISOString().slice(0, 10)
export const shift = (k: string, days: number) => key(dn(k) + days)
const date = (n: number) => new Date(n * DAY)
export const wd = (n: number) => date(n).getUTCDay()
export const weekend = (n: number) => wd(n) === 5 || wd(n) === 6
export const monthOf = (n: number) => date(n).getUTCFullYear() * 12 + date(n).getUTCMonth()
export const firstOfMonth = (m: number) => Date.UTC(Math.floor(m / 12), m % 12, 1) / DAY

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const fmtTime = (ms: number | string | Date) => clock.format(new Date(ms))
export const hourNow = () => Number(fmtTime(Date.now()).slice(0, 2))
export const greet = () => { const h = hourNow(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }

export function fmtDay(k: string) {
  const d = date(dn(k)), other = d.getUTCFullYear() !== Number(dateKey(new Date()).slice(0, 4))
  return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MO[d.getUTCMonth()]}${other ? ' ' + d.getUTCFullYear() : ''}`
}
export function fmtLong(k: string) {
  const d = date(dn(k))
  return `${WDL[d.getUTCDay()]}, ${d.getUTCDate()} ${MOL[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}
export function agoDay(stamp: string) {
  const n = dn(dateKey(new Date(stamp))), t = dn(dateKey(new Date()))
  return n === t ? 'Today' : n === t - 1 ? 'Yesterday' : fmtDay(key(n))
}
export const fmtStamp = (stamp: string) => agoDay(stamp) + ', ' + fmtTime(stamp)
export const pl = (n: number, word: string, plural?: string) => `${n} ${n === 1 ? word : plural ?? word + 's'}`
export function fmtSize(bytes: number) {
  const mb = bytes / 1e6
  return mb >= 1e6 ? (mb / 1e6).toFixed(2) + ' TB' : mb >= 1000 ? (mb / 1000).toFixed(mb >= 1e5 ? 0 : 1) + ' GB'
    : mb >= 1 ? (mb >= 100 ? Math.round(mb) : mb.toFixed(1)) + ' MB' : Math.max(1, Math.round(mb * 1000)) + ' KB'
}
