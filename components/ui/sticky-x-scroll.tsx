'use client'

import * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * Szeroka tabela z poziomym paskiem przewijania przyklejonym do dołu ekranu.
 * Strona przewija się normalnie (jeden pionowy pasek), a poziomy pasek jest widoczny zawsze,
 * także przy długiej liście – nie trzeba przewijać na sam dół, żeby przesunąć tabelę w bok.
 * Własny pasek treści jest ukryty; przewijanie kółkiem / gestem w poziomie działa jak wcześniej.
 * Tabelę w środku podaj z `containerClassName="overflow-visible"`, żeby nie przewijała się sama.
 */
export function StickyXScroll({ children, className }: { children: React.ReactNode; className?: string }) {
  const body = React.useRef<HTMLDivElement>(null)
  const bar = React.useRef<HTMLDivElement>(null)
  const syncing = React.useRef(false)
  const [size, setSize] = React.useState({ scroll: 0, client: 0 })

  React.useEffect(() => {
    const el = body.current
    if (!el) return
    const update = () => setSize({ scroll: el.scrollWidth, client: el.clientWidth })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [])

  const sync = (from: HTMLDivElement | null, to: HTMLDivElement | null) => {
    if (!from || !to) return
    if (syncing.current) {
      syncing.current = false
      return
    }
    if (to.scrollLeft !== from.scrollLeft) {
      syncing.current = true
      to.scrollLeft = from.scrollLeft
    }
  }

  const overflow = size.scroll > size.client + 1

  return (
    <div className={className}>
      <div
        ref={body}
        className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={() => sync(body.current, bar.current)}
      >
        {children}
      </div>
      {overflow && (
        <div
          ref={bar}
          aria-hidden
          // Wyraźny pasek (12 px, zawsze widoczny) zamiast cienkiego / znikającego paska systemu
          className="sticky bottom-0 z-20 overflow-x-auto overflow-y-hidden border-t bg-card/95 backdrop-blur-sm [scrollbar-color:var(--muted-foreground)_transparent] [&::-webkit-scrollbar]:h-3 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/40 hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/60 [&::-webkit-scrollbar-track]:bg-muted/60"
          onScroll={() => sync(bar.current, body.current)}
        >
          <div style={{ width: size.scroll, height: 1 }} />
        </div>
      )}
    </div>
  )
}
