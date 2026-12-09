import { Check, CircleCheck, ClipboardList, Clock3 } from 'lucide-react'
import type { Person } from '../types'

export function Brand() {
  return <div className="brand">
    <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>
    <span>Partt<span className="brand-subtitle"> Workspace</span></span>
  </div>
}

export function Avatar({ person }: { person: Person }) {
  const initials = person.name.trim().split(/\s+/).slice(0, 2).map(part => [...part][0]).join('').toUpperCase()
  return <span className={`avatar tone-${person.color}`} title={person.name} aria-label={person.name}>{initials}</span>
}

export function HeroArt() {
  return <div className="hero-art" aria-hidden="true">
    <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" /><div className="hero-orbit orbit-three" />
    <div className="hero-spark spark-one">✦</div><div className="hero-spark spark-two">✦</div><div className="hero-spark spark-three">✧</div>
    <div className="hero-tile hero-tile-back"><Clock3 size={23} /></div>
    <div className="hero-checklist">
      <div className="hero-card-top"><ClipboardList size={18} /><span /></div>
      <div className="hero-check-row"><span><Check size={10} strokeWidth={3} /></span><i /></div>
      <div className="hero-check-row"><span><Check size={10} strokeWidth={3} /></span><i /></div>
      <div className="hero-check-row"><span /><i /></div>
    </div>
    <div className="hero-tile hero-tile-front"><CircleCheck size={25} /></div>
  </div>
}
