'use client'

import { useRef, type ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { MAIL_LOCALE } from '@/lib/mail/texts'
import type { MailAddress } from '@/lib/mail/types'

/** Kolor awatara stały dla adresu (te same osoby zawsze w tym samym kolorze). */
const PALETTE = [
  'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300',
  'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300',
  'bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300',
  'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300',
  'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300',
]

function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

export function initials(a: MailAddress | null | undefined): string {
  const src = (a?.name || a?.address || '?').replace(/["'<>()[\]]/g, '').trim()
  const words = src.split(/[\s._@-]+/).filter(w => /\p{L}|\d/u.test(w))
  if (!words.length) return '?'
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase()
}

export function SenderAvatar({ addr, size = 36 }: { addr: MailAddress | null | undefined; size?: number }) {
  const c = PALETTE[hash((addr?.address || addr?.name || '').toLowerCase()) % PALETTE.length]
  return (
    <span
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold ${c}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      aria-hidden
    >
      {initials(addr)}
    </span>
  )
}

/** Licznik: 3941 → „3,9 tys.”, 20986 → „21 tys.” (pełna liczba w podpowiedzi). */
export function compactCount(n: number): string {
  if (n < 1000) return String(n)
  return new Intl.NumberFormat(MAIL_LOCALE, { notation: 'compact', maximumFractionDigits: n < 10_000 ? 1 : 0 }).format(
    n,
  )
}

export function IconAction({
  label,
  onClick,
  children,
  active,
  disabled,
  className = '',
}: {
  label: string
  onClick?: () => void
  children: ReactNode
  active?: boolean
  disabled?: boolean
  className?: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-40 ${active ? 'bg-primary/10 text-primary' : ''} ${className}`}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** Uchwyt do przeciągania granicy paneli (mysz i dotyk); onMove dostaje przesunięcie od początku przeciągania. */
export function Splitter({
  dir,
  onMove,
  onEnd,
  label,
}: {
  dir: 'x' | 'y'
  onMove: (delta: number) => void
  onEnd: () => void
  label: string
}) {
  const start = useRef<number | null>(null)
  return (
    <div
      role="separator"
      aria-orientation={dir === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      title={label}
      onPointerDown={e => {
        start.current = dir === 'x' ? e.clientX : e.clientY
        e.currentTarget.setPointerCapture(e.pointerId)
        document.body.style.userSelect = 'none'
      }}
      onPointerMove={e => {
        if (start.current == null) return
        onMove((dir === 'x' ? e.clientX : e.clientY) - start.current)
      }}
      onPointerUp={e => {
        if (start.current == null) return
        start.current = null
        e.currentTarget.releasePointerCapture(e.pointerId)
        document.body.style.userSelect = ''
        onEnd()
      }}
      className={`group relative hidden shrink-0 md:block ${dir === 'x' ? 'w-2 cursor-col-resize' : 'h-2 cursor-row-resize'}`}
    >
      <span
        className={`absolute rounded-full bg-border transition group-hover:bg-primary/60 group-active:bg-primary ${dir === 'x' ? 'inset-y-6 left-1/2 w-[3px] -translate-x-1/2' : 'inset-x-6 top-1/2 h-[3px] -translate-y-1/2'}`}
      />
    </div>
  )
}
