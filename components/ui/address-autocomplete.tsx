'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { CheckCircle2, Loader2, MapPin } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { AddressSuggestion } from '@/lib/address/suggest'

type Props = Omit<React.ComponentProps<'input'>, 'value' | 'onChange'> & {
  value: string
  onChange: (value: string) => void
  /** wybrana podpowiedź (np. żeby wpisać kod i miejscowość do osobnych pól) */
  onPick?: (s: AddressSuggestion) => void
  /** co wstawić do pola po wyborze: pełny adres (domyślnie) albo samą ulicę z numerem */
  fill?: 'full' | 'line1'
  /** pokaż ostrzeżenie, gdy w polu brakuje kodu pocztowego */
  warnNoPostal?: boolean
}

const hasPostal = (s: string) => /\b\d{2}-\d{3}\b/.test(s)

/**
 * Pole adresu z podpowiedziami: wpisz kawałek ulicy, miejscowości albo kod pocztowy,
 * a lista zaproponuje pełny adres z kodem (dane OSM + GUGiK, przez /api/address-suggest).
 */
export function AddressAutocomplete({
  value,
  onChange,
  onPick,
  fill = 'full',
  warnNoPostal = false,
  className,
  ...rest
}: Props) {
  const [items, setItems] = useState<AddressSuggestion[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(-1)
  const typed = useRef(false)
  const listId = useId()

  useEffect(() => {
    if (!typed.current) return
    const q = value.trim()
    if (q.replace(/[^\p{L}\d]/gu, '').length < 3) {
      setItems([])
      return
    }
    const ctrl = new AbortController()
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        const r = await fetch(`/api/address-suggest?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        const j = (await r.json()) as { suggestions?: AddressSuggestion[] }
        setItems(j.suggestions ?? [])
        setActive(-1)
        setOpen(true)
      } catch {
        /* przerwane albo brak sieci – zostaje zwykłe pole */
      } finally {
        if (!ctrl.signal.aborted) setLoading(false)
      }
    }, 350)
    return () => {
      ctrl.abort()
      clearTimeout(t)
    }
  }, [value])

  const pick = (s: AddressSuggestion) => {
    typed.current = false
    onChange(fill === 'line1' ? s.line1 || s.city : s.full)
    onPick?.(s)
    setOpen(false)
    setItems([])
  }

  const show = open && items.length > 0

  return (
    <div className="relative">
      <Input
        {...rest}
        className={cn('pr-8', className)}
        value={value}
        autoComplete="off"
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        onChange={e => {
          typed.current = true
          onChange(e.target.value)
        }}
        onFocus={e => {
          if (items.length) setOpen(true)
          rest.onFocus?.(e)
        }}
        onBlur={e => {
          setTimeout(() => setOpen(false), 150)
          rest.onBlur?.(e)
        }}
        onKeyDown={e => {
          if (show && e.key === 'ArrowDown') {
            e.preventDefault()
            setActive(a => Math.min(a + 1, items.length - 1))
          } else if (show && e.key === 'ArrowUp') {
            e.preventDefault()
            setActive(a => Math.max(a - 1, 0))
          } else if (show && e.key === 'Enter' && active >= 0) {
            e.preventDefault()
            pick(items[active])
          } else if (e.key === 'Escape' && show) {
            e.stopPropagation()
            setOpen(false)
          }
          rest.onKeyDown?.(e)
        }}
      />
      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
      </span>
      {show && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md"
        >
          {items.map((s, i) => (
            <li
              key={`${s.full}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cn(
                'flex cursor-pointer items-start gap-2 rounded px-2 py-1.5',
                i === active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
              )}
              onMouseDown={e => {
                e.preventDefault()
                pick(s)
              }}
              onMouseEnter={() => setActive(i)}
            >
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{s.full}</span>
                {s.region && <span className="block truncate text-xs text-muted-foreground">{s.region}</span>}
              </span>
              {s.verified && (
                <span title="Kod pocztowy potwierdzony w bazie adresów GUGiK">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                </span>
              )}
            </li>
          ))}
          <li className="px-2 pt-1 text-[10px] text-muted-foreground">Dane adresowe: © OpenStreetMap, GUGiK</li>
        </ul>
      )}
      {warnNoPostal && value.trim().length > 0 && !hasPostal(value) && !show && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
          Brak kodu pocztowego. Zacznij pisać ulicę i numer albo kod, a podpowiem pełny adres.
        </p>
      )}
    </div>
  )
}
