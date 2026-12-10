'use client'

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
interface Data {
  migrated: boolean
  related?: Row | null
  auto?: boolean
  linked_from?: Row[]
  options?: Row[]
}

const PAY: Record<string, string> = { paid: 'zapłacona', unpaid: 'do zapłaty', partial: 'zapłacona częściowo', transfer_ordered: 'przelew zlecony' }
const money = (v: number | null, c: string | null) =>
  v === null || v === undefined ? '' : `${Number(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${!c || c === 'PLN' ? 'zł' : c}`
const date = (d: string | null) => (d ? d.split('-').reverse().join('.') : '')
const summary = (r: Row) => [date(r.issue_date), money(r.gross_amount, r.currency), r.payment_status ? (PAY[r.payment_status] ?? r.payment_status) : ''].filter(Boolean).join(' · ')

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
      const r = await fetch(`/api/ksef/inbox/${id}/related?q=${encodeURIComponent(q)}`, { cache: 'no-store' }).catch(() => null)
      if (r?.ok) setOptions(((await r.json()) as Data).options ?? [])
    }, 300)
    return () => clearTimeout(t)
  }, [q, picking, id])

  const save = async (target: string | null) => {
    setBusy(true)
    try {
      const r = await fetch(`/api/ksef/inbox/${id}/related`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ related_invoice_id: target }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zapisać.')
      toast.success(target ? 'Połączono z fakturą' : 'Odłączono od faktury')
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
  const rel = data.related ?? null
  const from = data.linked_from ?? []

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Link2 className="h-4 w-4 text-muted-foreground" />
        <h3 className="font-semibold">Powiązana faktura</h3>
      </div>
      {rel ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Dotyczy faktury</span>
          <Link href={`/ksef/${rel.id}?from=invoices`} className="font-medium text-primary hover:underline">
            {rel.invoice_number}
          </Link>
          <span className="text-muted-foreground">{summary(rel)}</span>
          {data.auto && <span className="text-xs text-muted-foreground">(rozpoznano z treści dokumentu)</span>}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPicking(p => !p)}>
            Zmień
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(null)}>
            <Unlink className="mr-1 h-3.5 w-3.5" />
            Odłącz
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>Np. nota odsetkowa, korekta albo dopłata do innej faktury – połącz je, żeby było widać razem.</span>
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
            <Input className="pl-8" placeholder="Szukaj po numerze faktury albo dostawcy" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          {options.length === 0 ? (
            <p className="text-sm text-muted-foreground">Brak faktur do wyboru.</p>
          ) : (
            <ul className="max-h-60 space-y-1 overflow-y-auto">
              {options.map(o => (
                <li key={o.id}>
                  <button
                    type="button"
                    disabled={busy}
                    className="flex w-full flex-wrap items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted disabled:opacity-50"
                    onClick={() => void save(o.id)}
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
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
