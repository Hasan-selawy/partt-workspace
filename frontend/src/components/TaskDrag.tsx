import { createContext, useContext, useState, type ReactNode } from 'react'
import {
  closestCenter, DndContext, DragOverlay, KeyboardSensor, MouseSensor, pointerWithin,
  TouchSensor, useDraggable, useDroppable, useSensor, useSensors,
  type ClientRect, type CollisionDetection, type KeyboardCoordinateGetter,
} from '@dnd-kit/core'
import { GripVertical } from 'lucide-react'
import type { Task } from '../types'

const Saving = createContext(false)
const collisions: CollisionDetection = args => args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)
const center = (rect: ClientRect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })

// Jump a whole day or lane per keystroke, even when cards have different sizes.
const nextZone: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
  const arrows: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }
  const direction = arrows[event.code]
  if (!direction || !context.collisionRect) return
  event.preventDefault()
  const active = center(context.collisionRect)
  const origin = context.over ? center(context.over.rect) : active
  const [dx, dy] = direction
  let bestDistance = Infinity
  let next
  for (const [id, rect] of context.droppableRects) {
    if (id === context.over?.id) continue
    const point = center(rect)
    const forward = (point.x - origin.x) * dx + (point.y - origin.y) * dy
    const sideways = Math.abs((point.x - origin.x) * dy - (point.y - origin.y) * dx)
    if (forward <= 1) continue
    const distance = forward + 4 * sideways
    if (distance < bestDistance) { next = point; bestDistance = distance }
  }
  if (next) return { x: currentCoordinates.x + next.x - active.x, y: currentCoordinates.y + next.y - active.y }
}

export function TaskDragContext({ children, onMove }: {
  children: ReactNode
  onMove: (task: Task, target: string) => Promise<void>
}) {
  const [dragged, setDragged] = useState<Task | null>(null)
  const [saving, setSaving] = useState(false)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: nextZone }),
  )
  return <Saving.Provider value={saving}><DndContext sensors={sensors} collisionDetection={collisions}
    onDragStart={({ active }) => setDragged(active.data.current?.task)}
    onDragCancel={() => setDragged(null)}
    onDragEnd={async ({ active, over }) => {
      setDragged(null)
      const task = active.data.current?.task as Task | undefined
      if (!task || !over || saving) return
      setSaving(true)
      try { await onMove(task, String(over.id)) } finally { setSaving(false) }
    }}>
    {children}
    <DragOverlay dropAnimation={null}>{dragged && <div className="drag-preview"><GripVertical size={15} />{dragged.title}</div>}</DragOverlay>
  </DndContext></Saving.Provider>
}

export function TaskDropZone({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return <div ref={setNodeRef} data-drop-zone={id} className={className + (isOver ? ' drop-active' : '')}>{children}</div>
}

export function TaskDragItem({ task, source, disabled = false, className = '', as: Element = 'div', children }: {
  task: Task; source: string; disabled?: boolean; className?: string; as?: 'div' | 'article'; children: ReactNode
}) {
  const saving = useContext(Saving)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: source + '-' + task.id, data: { task }, disabled: disabled || saving,
  })
  return <Element ref={setNodeRef} className={className + (disabled ? '' : ' task-movable') + (isDragging ? ' drag-source' : '')}
    onMouseDown={event => listeners?.onMouseDown?.(event)} onTouchStart={event => listeners?.onTouchStart?.(event)}>
    {!disabled && <button type="button" ref={setActivatorNodeRef} {...attributes}
      onKeyDown={event => listeners?.onKeyDown?.(event)} disabled={saving} className="drag-grip" aria-label={'Move ' + task.title}
      title="Drag to move, or press Space and use the arrow keys"><GripVertical size={14} /></button>}
    {children}
  </Element>
}
