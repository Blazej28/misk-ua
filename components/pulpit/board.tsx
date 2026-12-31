'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, LayoutDashboard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/lib/context'
import { arrange, type BoardId, type WidgetId } from '@/lib/pulpit/core'
import { ArrangeDialog } from './arrange-dialog'
import { useBoardLayout } from './use-layout'

/** Link „#do-zaplaty” na tym ekranie: karta ma się rozwinąć, nawet gdy osoba ją zwinęła albo ukryła. */
function useLinkedWidget() {
  const [id, setId] = useState('')
  useEffect(() => {
    const read = () => setId(window.location.hash.slice(1))
    const click = (e: MouseEvent) => {
      const href = (e.target as Element | null)?.closest?.('a[href*="#"]')?.getAttribute('href')
      if (href) setId(href.split('#')[1] ?? '')
    }
    read()
    window.addEventListener('hashchange', read)
    document.addEventListener('click', click, true)
    return () => {
      window.removeEventListener('hashchange', read)
      document.removeEventListener('click', click, true)
    }
  }, [])
  return [id, setId] as const
}

/**
 * Pulpit z kart-widżetów (lib/pulpit/core.ts). Karta, która nie ma nic do pokazania (zwraca null), znika razem
 * z paskiem i przyciskiem zwijania – dlatego do `widgets` wkładaj samą kartę, bez dodatkowego <div>.
 */
export function Board<B extends BoardId>({ board, widgets }: { board: B; widgets: Record<WidgetId<B>, ReactNode> }) {
  const { currentUser } = useApp()
  const { layout, save } = useBoardLayout(board, currentUser?.id ?? '')
  const [arranging, setArranging] = useState(false)
  const [linked, setLinked] = useLinkedWidget()
  const cards = arrange(board, layout)

  const fold = (id: string, folded: boolean) => {
    if (linked === id) setLinked('')
    save({ ...layout, folded: { ...layout.folded, [id]: folded } })
  }

  return (
    <>
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="ghost"
          className="text-muted-foreground"
          data-tour="uloz-pulpit"
          onClick={() => setArranging(true)}
        >
          <LayoutDashboard /> Ułóż pulpit
        </Button>
      </div>
      {cards.map(c => {
        if (c.hidden && linked !== c.id) return null
        const open = !c.folded || linked === c.id
        return (
          <section
            key={c.id}
            id={c.id}
            data-widget={c.id}
            aria-label={c.label}
            className="relative scroll-mt-24 [&:has(>[data-widget-body]:empty)]:hidden"
          >
            {!open && (
              <button
                type="button"
                aria-expanded={false}
                onClick={() => fold(c.id, false)}
                className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border bg-card px-4 py-2.5 text-left font-medium shadow-sm hover:bg-hover sm:px-5"
              >
                {c.label}
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            )}
            <div data-widget-body className={open ? 'space-y-6' : 'hidden'}>
              {widgets[c.id as WidgetId<B>]}
            </div>
            {open && (
              <button
                type="button"
                aria-expanded
                aria-label={`Zwiń: ${c.label}`}
                title="Zwiń"
                onClick={() => fold(c.id, true)}
                className="absolute -top-3 left-1/2 z-10 flex h-6 w-10 -translate-x-1/2 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-sm before:absolute before:-inset-2 hover:text-foreground"
              >
                <ChevronUp className="h-4 w-4" />
              </button>
            )}
          </section>
        )
      })}
      <ArrangeDialog board={board} layout={layout} save={save} open={arranging} onOpenChange={setArranging} />
    </>
  )
}
