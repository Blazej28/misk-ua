'use client'

import { currencyShort } from '@/lib/invoicing/home-currency'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Link2, Loader2, Search, Unlink } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface Row {
  id: string
  invoice_number: string | null
  issue_date: string | null
  gross_amount: number | null
  currency: string | null
  payment_status: string | null
  seller_name: string | null
}
interface Rel extends Row {
  amount: number | null
  days_late: number | null
  source: string
}
interface Data {
  migrated: boolean
  related?: Rel[]
  linked_from?: Rel[]
  options?: Row[]
}

const PAY: Record<string, string> = {
  paid: 'zapłacona',
  unpaid: 'do zapłaty',
  partial: 'zapłacona częściowo',
  transfer_ordered: 'przelew zlecony',
}
const money = (v: number | null, c: string | null) =>
  v === null || v === undefined
    ? ''
    : `${Number(v).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${!c || c === 'UAH' ? 'грн' : c}`
const date = (d: string | null) => (d ? d.split('-').reverse().join('.') : '')
/** Kwota z dokumentu (np. odsetki) i dni opóźnienia dla tej faktury. */
const relInfo = (r: Rel) =>
  [
    r.amount !== null && r.amount !== undefined ? `kwota z dokumentu: ${money(r.amount, null)}` : '',
    r.days_late ? `${r.days_late} dni opóźnienia` : '',
  ]
    .filter(Boolean)
    .join(' · ')
const summary = (r: Row) =>
  [
    date(r.issue_date),
    money(r.gross_amount, r.currency),
    r.payment_status ? (PAY[r.payment_status] ?? r.payment_status) : '',
  ]
    .filter(Boolean)
    .join(' · ')

/** Faktura zakupowa ↔ inna faktura (np. nota odsetkowa do faktury za ratę leasingu, korekta, dopłata). */
export function PurchaseRelatedInvoice({ id }: { id: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [picking, setPicking] = useState(false)
  const [q, setQ] = useState('')
  const [options, setOptions] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const r = await fetch(`/api/ksef/inbox/${id}/related`, { cache: 'no-store' }).catch(() => null)
    const j = r && r.ok ? ((await r.json()) as Data) : null
    setData(j)
    setOptions(j?.options ?? [])
  }, [id])
  useEffect(() => {
    void load()
  }, [load])

  // Szukanie po numerze faktury albo dostawcy (pusta fraza = faktury tego samego dostawcy)
  useEffect(() => {
    if (!picking) return
    const t = setTimeout(async () => {
      const r = await fetch(`/api/ksef/inbox/${id}/related?q=${encodeURIComponent(q)}`, { cache: 'no-store' }).catch(
        () => null,
      )
      if (r?.ok) setOptions(((await r.json()) as Data).options ?? [])
    }, 300)
    return () => clearTimeout(t)
  }, [q, picking, id])

  const save = async (target: { add?: string; remove?: string }) => {
    setBusy(true)
    try {
      const r = await fetch(`/api/ksef/inbox/${id}/related`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(target.add ? { add: target.add } : { remove: target.remove }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zapisać.')
      toast.success(target.add ? 'Połączono z fakturą' : 'Odłączono od faktury')
      setPicking(false)
      setQ('')
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać.')
    } finally {
      setBusy(false)
    }
  }

  if (!data?.migrated) return null
  const rels = data.related ?? []
  const from = data.linked_from ?? []
  const taken = new Set(rels.map(r => r.id))

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Link2 className="h-4 w-4 text-muted-foreground" />
        <h3 className="font-semibold">Powiązana faktura</h3>
      </div>
      {rels.length > 0 ? (
        <div className="space-y-1 text-sm">
          <p className="text-muted-foreground">
            {rels.length === 1 ? 'Dotyczy faktury:' : `Dotyczy ${rels.length} faktur:`}
          </p>
          <ul className="space-y-1">
            {rels.map(r => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <Link href={`/ksef/${r.id}?from=invoices`} className="font-medium text-primary hover:underline">
                  {r.invoice_number}
                </Link>
                <span className="text-muted-foreground">{summary(r)}</span>
                {relInfo(r) && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                    {relInfo(r)}
                  </span>
                )}
                {r.source === 'auto' && (
                  <span className="text-xs text-muted-foreground">(rozpoznano z treści dokumentu)</span>
                )}
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save({ remove: r.id })}>
                  <Unlink className="mr-1 h-3.5 w-3.5" />
                  Odłącz
                </Button>
              </li>
            ))}
          </ul>
          {!picking && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setPicking(true)}>
              <Link2 className="mr-1 h-3.5 w-3.5" />
              Dodaj fakturę
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>
            Np. nota odsetkowa, korekta albo dopłata do innej faktury (albo kilku) – połącz je, żeby było widać razem.
          </span>
          {!picking && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setPicking(true)}>
              <Link2 className="mr-1 h-3.5 w-3.5" />
              Połącz z fakturą
            </Button>
          )}
        </div>
      )}
      {picking && (
        <div className="mt-3 space-y-2 rounded-lg border p-3">
          <div className="relative">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Szukaj po numerze faktury albo dostawcy"
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </div>
          {options.length === 0 ? (
            <p className="text-sm text-muted-foreground">Brak faktur do wyboru.</p>
          ) : (
            <ul className="max-h-60 space-y-1 overflow-y-auto">
              {options
                .filter(o => !taken.has(o.id))
                .map(o => (
                  <li key={o.id}>
                    <button
                      type="button"
                      disabled={busy}
                      className="flex w-full flex-wrap items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted disabled:opacity-50"
                      onClick={() => void save({ add: o.id })}
                    >
                      <span className="font-medium">{o.invoice_number}</span>
                      <span className="text-muted-foreground">{o.seller_name}</span>
                      <span className="text-muted-foreground">{summary(o)}</span>
                    </button>
                  </li>
                ))}
            </ul>
          )}
          <div className="flex items-center gap-2">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            <Button size="sm" variant="ghost" onClick={() => setPicking(false)}>
              Anuluj
            </Button>
          </div>
        </div>
      )}
      {from.length > 0 && (
        <div className="mt-3 text-sm">
          <p className="mb-1 text-muted-foreground">Dokumenty powiązane z tą fakturą (np. noty, korekty):</p>
          <ul className="space-y-1">
            {from.map(f => (
              <li key={f.id} className="flex flex-wrap items-center gap-2">
                <Link href={`/ksef/${f.id}?from=invoices`} className="font-medium text-primary hover:underline">
                  {f.invoice_number}
                </Link>
                <span className="text-muted-foreground">{summary(f)}</span>
                {relInfo(f) && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                    {relInfo(f)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
