'use client'

import { useEffect, useRef, useState } from 'react'
import { History, Loader2, Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { api } from './api'
import type { BuyerSuggestion } from '@/app/api/invoicing/buyers/route'

export type { BuyerSuggestion }

/** Pole „Szukaj kontrahenta”: podpowiada nabywców z poprzednich faktur sprzedaży (aplikacja + KSeF). */
export function BuyerSearch({ companyId, onPick }: { companyId: string; onPick: (b: BuyerSuggestion) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<BuyerSuggestion[]>([])
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let cancel = false
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        const p = new URLSearchParams({ company_id: companyId })
        if (q.trim()) p.set('q', q.trim())
        const r = await api<{ buyers: BuyerSuggestion[] }>(`/api/invoicing/buyers?${p}`)
        if (!cancel) {
          setItems(r.buyers)
          setActive(0)
        }
      } catch {
        if (!cancel) setItems([])
      } finally {
        if (!cancel) setLoading(false)
      }
    }, 200)
    return () => {
      cancel = true
      clearTimeout(t)
    }
  }, [q, open, companyId])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const pick = (b: BuyerSuggestion) => {
    onPick(b)
    setQ('')
    setOpen(false)
  }

  return (
    <div ref={box} className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="pl-9"
        placeholder="Szukaj kontrahenta z poprzednich faktur: nazwa lub NIP"
        value={q}
        onFocus={() => setOpen(true)}
        onChange={e => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onKeyDown={e => {
          if (!open || !items.length) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive(a => Math.min(a + 1, items.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive(a => Math.max(a - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(items[active])
          } else if (e.key === 'Escape') setOpen(false)
        }}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
      />
      {open && (
        <div className="absolute z-50 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          {loading && !items.length ? (
            <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Szukam…
            </div>
          ) : !items.length ? (
            <div className="px-3 py-2 text-sm text-muted-foreground">
              {q.trim()
                ? 'Brak w historii. Wpisz dane poniżej albo pobierz po NIP.'
                : 'Brak poprzednich faktur sprzedaży.'}
            </div>
          ) : (
            <>
              {!q.trim() && (
                <p className="flex items-center gap-1.5 px-3 pb-1 pt-1.5 text-xs text-muted-foreground">
                  <History className="h-3.5 w-3.5" /> Ostatni kontrahenci
                </p>
              )}
              {items.map((b, i) => (
                <button
                  type="button"
                  key={b.key}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => pick(b)}
                  onMouseEnter={() => setActive(i)}
                  className={`flex w-full flex-col items-start rounded-sm px-3 py-2 text-left text-sm ${
                    i === active ? 'bg-accent text-accent-foreground' : 'hover:bg-hover'
                  }`}
                >
                  <span className="w-full truncate font-medium">{b.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {[
                      b.nip ? `NIP ${b.nip}` : b.tax_id ? `${b.eu_code ?? ''}${b.tax_id}` : null,
                      b.city,
                      b.invoices > 0
                        ? `${b.invoices} ${b.invoices === 1 ? 'faktura' : b.invoices < 5 ? 'faktury' : 'faktur'}`
                        : 'z listy kontrahentów',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}
