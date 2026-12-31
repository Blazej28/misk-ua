'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'

/**
 * Wskazówka „niżej są jeszcze pozycje” na dole menu bocznego.
 * Safari na Macu (i wiele laptopów) chowa pasek przewijania, więc nie było widać,
 * że pod rozwiniętą grupą są kolejne (np. „Firma”). Pokazuje się tylko, gdy menu da się
 * przewinąć w dół; kliknięcie przewija menu.
 */
export function SidebarScrollHint() {
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)

  useEffect(() => {
    const box = ref.current?.closest<HTMLElement>('[data-sidebar="content"]')
    if (!box) return
    const check = () => setMore(box.scrollTop + box.clientHeight < box.scrollHeight - 8)
    check()
    box.addEventListener('scroll', check, { passive: true })
    const ro = new ResizeObserver(check)
    ro.observe(box)
    // Rozwinięcie grupy zmienia wysokość treści, nie samego pudełka
    const mo = new MutationObserver(check)
    mo.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state'] })
    return () => {
      box.removeEventListener('scroll', check)
      ro.disconnect()
      mo.disconnect()
    }
  }, [])

  return (
    <div
      ref={ref}
      aria-hidden={!more}
      className="pointer-events-none sticky bottom-0 -mt-2 flex h-10 shrink-0 items-end justify-center"
    >
      {more && (
        <>
          <div className="absolute inset-0 bg-gradient-to-t from-[oklch(0.175_0.05_263)] to-transparent dark:from-[oklch(0.12_0.025_262)]" />
          <button
            type="button"
            onClick={() => {
              const box = ref.current?.closest<HTMLElement>('[data-sidebar="content"]')
              box?.scrollBy({ top: Math.max(120, (box.clientHeight ?? 0) * 0.6), behavior: 'smooth' })
            }}
            className="pointer-events-auto relative mb-1 flex min-h-6 items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-sidebar-foreground/80 shadow-sm backdrop-blur transition-colors hover:bg-white/20 hover:text-sidebar-foreground"
            title="Przewiń menu w dół"
          >
            <ChevronDown className="h-3.5 w-3.5" />
            Więcej poniżej
          </button>
        </>
      )}
    </div>
  )
}
