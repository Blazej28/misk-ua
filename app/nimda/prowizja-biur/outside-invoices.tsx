'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { toast } from 'sonner'
import { APP_LOCALE } from '@/lib/country'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

interface OutsideRow {
  id: string
  companyId: string
  company: string
  companyCount: number
  sellerName: string | null
  sellerNip: string | null
  sellerOffice: string | null
  number: string | null
  issueDate: string | null
  net: number
  matched: string
  status: string
  note: string | null
}

const money = (n: number) => new Intl.NumberFormat(APP_LOCALE, { style: 'currency', currency: 'UAH' }).format(n || 0)
const STATUS: Record<string, string> = { new: 'Do wyjaśnienia', explained: 'Wyjaśnione', ignored: 'Pominięte' }

/**
 * Panel superadmina → „Opłata biur (11%)” → „Usługi księgowe poza MiSK” (od 17.12.2026): faktury zakupu firm w MiSK
 * za usługi księgowe, kadrowe i podatkowe, których nie wystawiono w programie – biuro może fakturować klienta z boku.
 */
export function OutsideAccountingInvoices() {
  const [all, setAll] = useState(false)
  const [rows, setRows] = useState<OutsideRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async (everything: boolean) => {
    setError(null)
    try {
      const r = await fetch(`/api/nimda/prowizja-biur/poza-misk${everything ? '?status=all' : ''}`, {
        cache: 'no-store',
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.error || 'Błąd')
      setRows(d.rows)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void load(all)
  }, [load, all])

  const scan = async () => {
    setBusy(true)
    const r = await fetch('/api/nimda/prowizja-biur/poza-misk', { method: 'POST' })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return toast.error(d?.error || 'Nie udało się sprawdzić')
    toast.success(`Sprawdzono ${d.checked ?? 0} faktur zakupu, znaleziono ${d.found ?? 0}`)
    void load(all)
  }
  const setStatus = async (id: string, status: string) => {
    const note = status === 'new' ? null : window.prompt('Notatka (opcjonalnie):', '')
    if (note === null && status !== 'new') return
    setBusy(true)
    const r = await fetch('/api/nimda/prowizja-biur/poza-misk', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status, note }),
    })
    setBusy(false)
    if (!r.ok) return toast.error('Nie udało się zapisać')
    void load(all)
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <div className="flex flex-wrap items-end justify-between gap-2 p-4">
        <div>
          <p className="font-medium text-foreground">Usługi księgowe poza MiSK</p>
          <p className="text-xs text-muted-foreground">
            Faktury zakupu firm w MiSK (KSeF, zdjęcia, maile) za usługi księgowe, kadrowe i podatkowe, których nie
            wystawiono w programie – od 17.12.2026. Od takich faktur MiSK nie dostaje opłaty, więc warto to wyjaśnić z
            biurem. Program sprawdza nowe zakupy codziennie.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-sm text-foreground/85">
            <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> Pokaż też wyjaśnione
          </label>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void scan()}>
            <Search className="mr-1 h-4 w-4" /> Sprawdź teraz
          </Button>
        </div>
      </div>
      {error && <p className="px-4 pb-3 text-sm text-red-700 dark:text-red-400">{error}</p>}
      {!rows ? (
        !error && <Loader2 className="m-4 h-5 w-5 animate-spin text-muted-foreground" />
      ) : (
        <table className="w-full text-sm text-foreground/85">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-2">Firma w MiSK</th>
              <th className="p-2">Sprzedawca</th>
              <th className="p-2">Faktura</th>
              <th className="p-2 text-right">Netto</th>
              <th className="p-2">Rozpoznane</th>
              <th className="p-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id} className="border-t border-border">
                <td className="p-2">
                  {r.company}
                  {r.companyCount > 1 && (
                    <div className="text-xs text-amber-700 dark:text-amber-400">faktur na liście: {r.companyCount}</div>
                  )}
                </td>
                <td className="p-2">
                  {r.sellerName ?? '—'}
                  <div className="text-xs text-muted-foreground">{r.sellerNip ? `NIP ${r.sellerNip}` : ''}</div>
                  {r.sellerOffice && (
                    <div className="text-xs font-medium text-red-700 dark:text-red-400">
                      biuro w MiSK: {r.sellerOffice}
                    </div>
                  )}
                </td>
                <td className="p-2 whitespace-nowrap">
                  {r.number ?? '—'}
                  <div className="text-xs text-muted-foreground">{r.issueDate ?? ''}</div>
                </td>
                <td className="p-2 text-right whitespace-nowrap">{money(r.net)}</td>
                <td className="p-2 text-xs">{r.matched}</td>
                <td className="p-2">
                  <Badge variant={r.status === 'new' ? 'destructive' : 'secondary'}>
                    {STATUS[r.status] ?? r.status}
                  </Badge>
                  {r.note && <div className="max-w-xs text-xs text-muted-foreground">{r.note}</div>}
                  <div className="mt-1 flex gap-1">
                    {r.status === 'new' ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7"
                          disabled={busy}
                          onClick={() => void setStatus(r.id, 'explained')}
                        >
                          Wyjaśnione
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7"
                          disabled={busy}
                          onClick={() => void setStatus(r.id, 'ignored')}
                        >
                          Pomiń
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7"
                        disabled={busy}
                        onClick={() => void setStatus(r.id, 'new')}
                      >
                        Przywróć
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="p-4 text-center text-muted-foreground">
                  Brak faktur za usługi księgowe spoza MiSK
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  )
}
