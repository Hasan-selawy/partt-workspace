import { useEffect, useRef, useSyncExternalStore } from 'react'
import { usePrefs } from './state'
import { usePickers } from './ui/layers'
import { IBtn, Sw } from './ui/parts'

/** Seasonal snowfall, on until someone turns it off in their browser. Size and speed run from 1 to 5. */
type Snow = { on: boolean; size: number; speed: number }
const KEY = 'partt-snow'
const subs = new Set<() => void>()
let snow: Snow = (() => {
  try { return { on: true, size: 3, speed: 3, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return { on: true, size: 3, speed: 3 } }
})()
const setSnow = (patch: Partial<Snow>) => { snow = { ...snow, ...patch }; localStorage.setItem(KEY, JSON.stringify(snow)); subs.forEach(f => f()) }
const useSnow = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => snow)

type Flake = { x: number; y: number; r: number; v: number; sway: number; phase: number; spin: number }

export function Snowfall() {
  const { on, size, speed } = useSnow(), { dark } = usePrefs(), ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!on) return
    const canvas = ref.current!, ctx = canvas.getContext('2d')!
    let flakes: Flake[] = [], frame = 0, last = performance.now()
    const make = (top: boolean): Flake => {
      const r = (0.6 + Math.random()) * (0.8 + size * 0.9)
      return { x: Math.random() * innerWidth, y: top ? -r * 2 : Math.random() * innerHeight, r,
        v: (0.35 + Math.random() * 0.65) * (12 + speed * 16) * (0.6 + r / 8), sway: 8 + Math.random() * 22, phase: Math.random() * 6.3, spin: Math.random() * 6.3 }
    }
    const resize = () => {
      const ratio = Math.min(devicePixelRatio || 1, 2)
      canvas.width = innerWidth * ratio; canvas.height = innerHeight * ratio
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      const count = Math.min(220, Math.round(innerWidth * innerHeight / 9000))
      flakes = flakes.slice(0, count)
      while (flakes.length < count) flakes.push(make(false))
    }
    const draw = (f: Flake) => {
      if (f.r < 3.2) { ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill(); return }
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.spin); ctx.lineWidth = Math.max(1, f.r / 5); ctx.beginPath()
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3); ctx.moveTo(0, 0); ctx.lineTo(0, f.r * 1.5)
        ctx.moveTo(0, f.r * 0.8); ctx.lineTo(f.r * 0.4, f.r * 1.15); ctx.moveTo(0, f.r * 0.8); ctx.lineTo(-f.r * 0.4, f.r * 1.15)
      }
      ctx.stroke(); ctx.restore()
    }
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      ctx.clearRect(0, 0, innerWidth, innerHeight)
      ctx.fillStyle = ctx.strokeStyle = dark ? 'rgba(255,255,255,.85)' : 'rgba(132,152,196,.75)'
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i]
        f.phase += dt * 0.9; f.spin += dt * 0.4
        f.y += f.v * dt; f.x += Math.sin(f.phase) * f.sway * dt
        if (f.y > innerHeight + f.r * 2 || f.x < -40 || f.x > innerWidth + 40) flakes[i] = make(true)
        draw(flakes[i])
      }
      frame = requestAnimationFrame(tick)
    }
    resize()
    addEventListener('resize', resize)
    frame = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(frame); removeEventListener('resize', resize) }
  }, [on, size, speed, dark])
  return on ? <canvas ref={ref} className="snow" aria-hidden="true" /> : null
}

function SnowPanel() {
  const s = useSnow()
  const slider = (key: 'size' | 'speed', label: string, low: string, high: string) => <label className="snowr">
    <span>{label}</span><input type="range" min={1} max={5} step={1} value={s[key]} disabled={!s.on} aria-label={label}
      onChange={e => setSnow({ [key]: Number(e.target.value) })} /><small><span>{low}</span><span>{high}</span></small></label>
  return <div className="snowp">
    <div className="swr"><div><b>Let it snow</b><small>Only on this browser</small></div><Sw label="Let it snow" on={s.on} onChange={on => setSnow({ on })} /></div>
    {slider('size', 'Flake size', 'Small', 'Large')}{slider('speed', 'Speed', 'Gentle', 'Blizzard')}
  </div>
}

export function SnowButton() {
  const { on } = useSnow(), pk = usePickers()
  return <IBtn icon="snowflake" label={on ? 'Snow settings, snowing' : 'Snow settings'} className={on ? 'snowon' : undefined}
    onClick={e => pk.pop(e, () => <SnowPanel />, { title: 'Snow', w: 270, multi: true, role: 'dialog', end: true })} />
}
