'use client'

import * as React from 'react'

import { cn } from '@/lib/utils'

function Table({
  className,
  containerClassName,
  ...props
}: React.ComponentProps<'table'> & { /** np. stała wysokość z przewijaniem w środku */ containerClassName?: string }) {
  const box = React.useRef<HTMLDivElement | null>(null)
  // Tabela szersza niż ekran przewija się w poziomie: wtedy kontener dostaje fokus z klawiatury
  // (strzałki przewijają), inaczej nie dokłada zbędnego przystanku tabulatora (WCAG 2.1.1, axe scrollable-region-focusable).
  React.useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const sync = () => {
      const scrolls = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1
      if (scrolls) {
        el.tabIndex = 0
        el.setAttribute('role', 'region')
        if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', 'Tabela – przewiń, aby zobaczyć więcej')
      } else if (el.getAttribute('role') === 'region') {
        el.removeAttribute('tabindex')
        el.removeAttribute('role')
        el.removeAttribute('aria-label')
      }
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [])
  return (
    <div
      ref={box}
      data-slot="table-container"
      className={cn(
        'relative w-full overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        containerClassName,
      )}
    >
      <table data-slot="table" className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return (
    <thead
      data-slot="table-header"
      className={cn('bg-muted/50 [&_tr]:border-b [&_tr]:hover:bg-transparent', className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return <tbody data-slot="table-body" className={cn('[&_tr:last-child]:border-0', className)} {...props} />
}

function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        'bg-muted/50 border-t font-medium [&>tr]:last:border-b-0 [&>tr]:hover:bg-transparent [&>tr>td]:shadow-none!',
        className,
      )}
      {...props}
    />
  )
}

// Wiersz pod kursorem: niebieskie tło + pasek po lewej (w nagłówku bez paska – tam są <th>).
// Wiersz z własnym kolorem hover (np. do zwrotu, rozwinięte szczegóły) zachowuje swój kolor, bez paska.
const ROW_HOVER_BAR = '[&:hover>td:first-child]:shadow-[inset_3px_0_0_0_var(--row-hover-bar)]'

function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  const customHover = typeof className === 'string' && /(^|\s)hover:bg-/.test(className)
  return (
    <tr
      data-slot="table-row"
      className={cn(
        'hover:bg-row-hover data-[state=selected]:bg-muted border-b border-border/70 transition-colors',
        !customHover && ROW_HOVER_BAR,
        className,
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        'text-muted-foreground h-11 px-3 text-left align-middle text-xs font-semibold uppercase tracking-[0.06em] whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]',
        className,
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        'px-3 py-3 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]',
        className,
      )}
      {...props}
    />
  )
}

function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return (
    <caption data-slot="table-caption" className={cn('text-muted-foreground mt-4 text-sm', className)} {...props} />
  )
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption }
