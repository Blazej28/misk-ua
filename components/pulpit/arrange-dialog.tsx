'use client'

import { useRef, useState, type PointerEvent } from 'react'
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { arrange, EMPTY_LAYOUT, moveTo, type BoardId, type BoardLayout } from '@/lib/pulpit/core'
import { cn } from '@/lib/utils'

/** „Ułóż pulpit”: przeciąganie za uchwyt (palcem albo myszą) lub strzałki, przełącznik pokazuje i ukrywa kartę. */
export function ArrangeDialog({
  board,
  layout,
  save,
  open,
  onOpenChange,
}: {
  board: BoardId
  layout: BoardLayout
  save: (l: BoardLayout) => void
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const list = useRef<HTMLUListElement>(null)
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null)
  const cards = arrange(board, drag ? { ...layout, order: drag.order } : layout)
  const order = cards.map(c => c.id)

  const onMove = (e: PointerEvent) => {
    if (!drag || !list.current) return
    // Miejsce = ile pozostałych wierszy ma środek nad palcem
    const index = [...list.current.children].filter(li => {
      const r = li.getBoundingClientRect()
      return (li as HTMLElement).dataset.id !== drag.id && r.top + r.height / 2 < e.clientY
    }).length
    if (order.indexOf(drag.id) !== index) setDrag({ id: drag.id, order: moveTo(order, drag.id, index) })
  }
  const drop = () => {
    if (drag) save({ ...layout, order: drag.order })
    setDrag(null)
  }
  const show = (id: string, on: boolean) =>
    save({ ...layout, hidden: on ? layout.hidden.filter(x => x !== id) : [...layout.hidden, id] })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] flex-col">
        <DialogHeader>
          <DialogTitle>Ułóż pulpit</DialogTitle>
          <DialogDescription>Przeciągnij karty i wyłącz te, których nie potrzebujesz.</DialogDescription>
        </DialogHeader>
        <ul ref={list} className="-mx-2 min-h-0 flex-1 overflow-y-auto">
          {cards.map((c, i) => (
            <li
              key={c.id}
              data-id={c.id}
              className={cn(
                'flex min-h-12 items-center gap-1 rounded-lg px-2',
                drag?.id === c.id && 'bg-primary/10 shadow-sm',
              )}
            >
              <span
                className="cursor-grab touch-none p-2 text-muted-foreground active:cursor-grabbing"
                aria-hidden
                onPointerDown={e => {
                  e.preventDefault()
                  e.currentTarget.setPointerCapture(e.pointerId)
                  setDrag({ id: c.id, order })
                }}
                onPointerMove={onMove}
                onPointerUp={drop}
                onPointerCancel={() => setDrag(null)}
              >
                <GripVertical className="h-5 w-5" />
              </span>
              <label
                htmlFor={`karta-${c.id}`}
                className={cn('min-w-0 flex-1 cursor-pointer text-sm font-medium', c.hidden && 'text-muted-foreground')}
              >
                {c.label}
              </label>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Wyżej: ${c.label}`}
                disabled={i === 0}
                onClick={() => save({ ...layout, order: moveTo(order, c.id, i - 1) })}
              >
                <ArrowUp />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Niżej: ${c.label}`}
                disabled={i === cards.length - 1}
                onClick={() => save({ ...layout, order: moveTo(order, c.id, i + 1) })}
              >
                <ArrowDown />
              </Button>
              <Switch
                id={`karta-${c.id}`}
                className="ml-1"
                checked={!c.hidden}
                onCheckedChange={v => show(c.id, v)}
                aria-label={`Pokaż: ${c.label}`}
              />
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Karta pojawia się na pulpicie, gdy jest w niej coś do pokazania.
        </p>
        <DialogFooter className="flex-row justify-between sm:justify-between">
          <Button variant="ghost" onClick={() => save(EMPTY_LAYOUT)}>
            <RotateCcw /> Przywróć domyślny
          </Button>
          <Button onClick={() => onOpenChange(false)}>Gotowe</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
