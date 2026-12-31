'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { measureBreaks, planA4Pages, type PageSlice } from '@/lib/print/a4-plan'

type Head = { table: number; left: number; width: number; height: number }

/** Szerokość kartki A4 w pikselach CSS (210 mm przy 96 dpi). */
const A4_WIDTH_PX = (210 / 25.4) * 96

/**
 * Dokument pokazany jako kartki A4 (210 × 297 mm): podgląd na ekranie, „Pobierz PDF” i „Drukuj”
 * wyglądają tak samo – widać granice stron, gdzie kończy się kartka i co trafi na następną.
 *
 * Treść (`render`) rysowana jest raz na każdą stronę i przesunięta do właściwego fragmentu.
 * Strony dzielą się między wierszami tabel i blokami `data-pdf-block` (lib/print/a4-plan.ts);
 * tabela oznaczona `data-repeat-head` ma nagłówek powtórzony na kolejnej stronie.
 * `band` – pasek na górze każdej strony, `footer(strona, stron)` – stopka każdej strony.
 * Marginesy: 24 pt jak w PDF i w `@page` wydruku, więc treść ma na kartce zawsze tę samą szerokość.
 */
export function A4Pages({
  render,
  band,
  footer,
}: {
  /** Treść dokumentu; `primary` = pierwsza kopia, na której liczony jest podział (i np. ściśnięcie faktury) */
  render: (primary: boolean) => ReactNode
  band?: ReactNode
  footer?: (page: number, total: number) => ReactNode
}) {
  const outerRef = useRef<HTMLDivElement>(null)
  const stackRef = useRef<HTMLDivElement>(null)
  const flowRef = useRef<HTMLDivElement>(null)
  const slotRef = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState<PageSlice[]>([{ from: 0, to: Number.POSITIVE_INFINITY, head: null }])
  const [heads, setHeads] = useState<Head[]>([])
  const [scale, setScale] = useState(1)
  const [stackHeight, setStackHeight] = useState<number | null>(null)

  useLayoutEffect(() => {
    const flow = flowRef.current
    const slot = slotRef.current
    const outer = outerRef.current
    const stack = stackRef.current
    if (!flow || !slot || !outer || !stack) return
    let frame = 0
    let lastKey = ''
    const evaluate = () => {
      // Na wąskim ekranie (telefon) kartki pomniejszone, żeby mieściły się w całości
      const s = Math.min(1, (outer.clientWidth || A4_WIDTH_PX) / A4_WIDTH_PX)
      setScale(prev => (Math.abs(prev - s) > 0.001 ? s : prev))
      const { total, candidates, heads: hs } = measureBreaks(flow)
      const plan = planA4Pages(total, slot.clientHeight, candidates, hs)
      const key = JSON.stringify([plan, hs])
      if (key !== lastKey) {
        lastKey = key
        setPages(plan)
        setHeads(hs.map(h => ({ table: h.table, left: h.left, width: h.width, height: h.height })))
      }
      setStackHeight(stack.offsetHeight)
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(evaluate)
    }
    evaluate()
    const ro = new ResizeObserver(schedule)
    ro.observe(flow)
    ro.observe(slot)
    ro.observe(outer)
    ro.observe(stack)
    // Zmiana treści (pozycje, logo, kody QR, ściśnięcie faktury) zmienia podział
    const mo = new MutationObserver(schedule)
    mo.observe(flow, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-dense', 'src'],
    })
    flow.addEventListener('load', schedule, true)
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      mo.disconnect()
      flow.removeEventListener('load', schedule, true)
    }
  }, [])

  const total = pages.length
  return (
    <div
      ref={outerRef}
      className="a4-pages w-full overflow-hidden print:overflow-visible"
      style={stackHeight != null && scale < 1 ? { height: stackHeight * scale } : undefined}
      data-a4-pages={total}
    >
      {/* Wydruk: A4 z marginesem 24 pt – tak samo jak kartka w podglądzie i w „Pobierz PDF” */}
      <style>{'@media print { @page { size: A4; margin: 24pt; } }'}</style>
      <div
        ref={stackRef}
        className="a4-stack flex w-[210mm] flex-col gap-4"
        style={{ ['--a4-scale' as string]: scale, marginInline: scale < 1 ? 0 : 'auto' }}
      >
        {pages.map((p, i) => {
          const head = p.head != null ? heads[p.head] : undefined
          const headH = head?.height ?? 0
          const finite = Number.isFinite(p.to)
          return (
            <div
              key={i}
              data-a4-page={i + 1}
              className="a4-page relative h-[297mm] w-[210mm] shrink-0 overflow-hidden bg-white shadow-md ring-1 ring-black/5"
              style={{ padding: '24pt' }}
            >
              <div className="a4-inner flex flex-col overflow-hidden" style={{ height: 'calc(297mm - 48pt - 1px)' }}>
                {band}
                <div ref={i === 0 ? slotRef : undefined} data-a4-slot className="relative min-h-0 flex-1">
                  <div
                    className="relative overflow-hidden"
                    style={finite ? { height: headH + p.to - p.from } : { height: '100%' }}
                  >
                    {head && <RepeatedHead flowRef={flowRef} head={head} />}
                    <div
                      ref={i === 0 ? flowRef : undefined}
                      className="relative"
                      style={i === 0 ? undefined : { top: headH - p.from }}
                      aria-hidden={i === 0 ? undefined : true}
                    >
                      {render(i === 0)}
                    </div>
                  </div>
                </div>
                {footer?.(i + 1, total)}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Nagłówek tabeli powtórzony na górze strony: kopia z pierwszej strony z tymi samymi szerokościami kolumn. */
function RepeatedHead({ flowRef, head }: { flowRef: React.RefObject<HTMLDivElement | null>; head: Head }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = ref.current
    const src = flowRef.current?.querySelectorAll<HTMLTableElement>('table[data-repeat-head]')[head.table]
    if (!box || !src?.tHead) return
    const table = src.cloneNode(false) as HTMLTableElement
    table.style.width = `${head.width}px`
    table.style.tableLayout = 'fixed'
    const thead = src.tHead.cloneNode(true) as HTMLTableSectionElement
    const srcCells = src.tHead.rows[0]?.cells
    const cells = thead.rows[0]?.cells
    if (srcCells && cells)
      for (let c = 0; c < cells.length; c++)
        cells[c].style.width = `${srcCells[c]?.getBoundingClientRect().width ?? 0}px`
    // Szerokości z getBoundingClientRect są w skali podglądu – przeliczone na px kartki
    const s = src.getBoundingClientRect().width / (src.offsetWidth || 1) || 1
    if (cells) for (let c = 0; c < cells.length; c++) cells[c].style.width = `${parseFloat(cells[c].style.width) / s}px`
    table.appendChild(thead)
    box.replaceChildren(table)
  })
  return (
    <div
      ref={ref}
      className="absolute inset-x-0 top-0 z-[1] bg-white"
      style={{ height: head.height, paddingLeft: head.left }}
    />
  )
}
