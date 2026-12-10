import { createContext, useContext, useState, type ReactNode } from 'react'
import {
  closestCenter, DndContext, DragOverlay, KeyboardSensor, MouseSensor, pointerWithin, TouchSensor, useDraggable, useDroppable,
  useSensor, useSensors, type ClientRect, type CollisionDetection, type KeyboardCoordinateGetter,
} from '@dnd-kit/core'
import { GripVertical } from 'lucide-react'
import { cx } from '../lib/model'
import type { CalendarEvent, Task } from '../types'

export type Payload = { kind: 'task'; task: Task } | { kind: 'event'; event: CalendarEvent }
const Saving = createContext(false)
const collisions: CollisionDetection = args => args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)
const center = (rect: ClientRect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })

// Jump a whole column or day per keystroke, even when cards have different sizes.
const nextZone: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
  const arrows: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }
  const direction = arrows[event.code]
  if (!direction || !context.collisionRect) return
  event.preventDefault()
  const active = center(context.collisionRect)
  const origin = context.over ? center(context.over.rect) : active
  const [dx, dy] = direction
  let best = Infinity, next
  for (const [id, rect] of context.droppableRects) {
    if (id === context.over?.id) continue
    const point = center(rect)
    const forward = (point.x - origin.x) * dx + (point.y - origin.y) * dy
    const sideways = Math.abs((point.x - origin.x) * dy - (point.y - origin.y) * dx)
    if (forward <= 1) continue
    if (forward + 4 * sideways < best) { next = point; best = forward + 4 * sideways }
  }
  if (next) return { x: currentCoordinates.x + next.x - active.x, y: currentCoordinates.y + next.y - active.y }
}

export function DragArea({ children, onDrop }: { children: ReactNode; onDrop: (p: Payload, target: string) => Promise<unknown> | void }) {
  const [dragged, setDragged] = useState<Payload | null>(null)
  const [saving, setSaving] = useState(false)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: nextZone }),
  )
  return <Saving.Provider value={saving}><DndContext sensors={sensors} collisionDetection={collisions}
    onDragStart={({ active }) => setDragged(active.data.current as Payload)} onDragCancel={() => setDragged(null)}
    onDragEnd={async ({ active, over }) => {
      setDragged(null)
      const p = active.data.current as Payload | undefined
      if (!p || !over || saving) return
      setSaving(true)
      try { await onDrop(p, String(over.id)) } finally { setSaving(false) }
    }}>
    {children}
    <DragOverlay dropAnimation={null}>{dragged && <div className="drag-preview"><GripVertical size={15} />
      {dragged.kind === 'task' ? dragged.task.title : dragged.event.title}</div>}</DragOverlay>
  </DndContext></Saving.Provider>
}

type Tag = 'div' | 'section' | 'li' | 'article'
export function Drop({ id, as: El = 'div', className, children, ...rest }: { id: string; as?: Tag; className: string; children: ReactNode } & React.HTMLAttributes<HTMLElement>) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return <El ref={setNodeRef as never} data-drop-zone={id} className={cx(className, isOver && 'over')} {...rest}>{children}</El>
}

export function Drag({ id, payload, label, disabled, as: El = 'div', className, children, ...rest }: {
  id: string; payload: Payload; label: string; disabled?: boolean; as?: Tag; className?: string; children: ReactNode
} & React.HTMLAttributes<HTMLElement>) {
  const saving = useContext(Saving)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id, data: payload, disabled: disabled || saving })
  return <El ref={setNodeRef as never} className={cx(className, !disabled && 'movable', isDragging && 'drag')} {...rest}
    onMouseDown={e => listeners?.onMouseDown?.(e)} onTouchStart={e => listeners?.onTouchStart?.(e)}>
    {children}
    {!disabled && <button type="button" ref={setActivatorNodeRef} {...attributes} onKeyDown={e => listeners?.onKeyDown?.(e)} onClick={e => e.stopPropagation()}
      disabled={saving} className="grip" aria-label={'Move ' + label} title="Press Space, then use the arrow keys to move"><GripVertical size={14} /></button>}
  </El>
}
