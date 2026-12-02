'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/components/invoicing/api'
import { KPIR_CATEGORIES } from '@/lib/ksef/inbox-types'
import type { PurchaseReconciliation } from '@/lib/jpk/reconcile'
import type { VatRegister } from '@/lib/jpk/vat-register'

const pln = (v: number) => (v ?? 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const COST_CATEGORIES = KPIR_CATEGORIES.filter(c => c.type === 'cost')

/**
 * Rejestry VAT i JPK → „Porównanie z JPK”: ile faktur sprzedaży i zakupów jest w JPK, a które zakupy
 * z tego miesiąca w nim nie są (niezaksięgowane). „Zaksięguj zaznaczone” księguje je jako koszt naraz.
 */
export function JpkReconcileCard({
  companyId,
  register,
  reconcile,
  monthLabel,
  onBooked,
}: {
  companyId: string
  register: VatRegister
  reconcile: PurchaseReconciliation | null
  monthLabel: string
  onBooked: () => void
}) {
  const rows = reconcile?.unbooked ?? []
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [category, setCategory] = useState('other_expenses')
  const [busy, setBusy] = useState(false)
  // Domyślnie zaznaczone wszystko poza szkicami ze zdjęć i fakturami czekającymi na opis
  useEffect(() => {
    setPicked(new Set(rows.filter(r => !r.photo_pending && !r.to_describe).map(r => r.id)))
  }, [reconcile]) // eslint-disable-line react-hooks/exhaustive-deps

  const salesApp = register.sales.filter(r => r.source !== 'kasa').length
  const salesCash = register.sales.length - salesApp
  const pickedRows = useMemo(() => rows.filter(r => picked.has(r.id)), [rows, picked])

  const book = async () => {
    if (!pickedRows.length) return
    setBusy(true)
    try {
      const r = await api<{ booked: number; cars?: number }>('/api/ksef/inbox/book-bulk', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ids: pickedRows.map(x => x.id), kpir_category: category }),
      })
      toast.success(`Zaksięgowano ${r.booked} ${r.booked === 1 ? 'fakturę' : 'faktur'} – są już w JPK${r.cars ? ` (${r.cars} za paliwo / auto z odliczeniem VAT wg rodzaju auta)` : ''}`)
      onBooked()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className={rows.length ? 'border-amber-400/60' : 'border-emerald-500/40'}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          {rows.length ? <AlertTriangle className="h-5 w-5 text-amber-600" /> : <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
          Porównanie z JPK – {monthLabel}
        </CardTitle>
        <CardDescription>Czy wszystkie faktury z tego miesiąca są w JPK. Do JPK trafiają tylko zakupy zaksięgowane jako koszt.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2 text-sm sm:grid-cols-3">
          <div className="rounded-lg border p-3">
            <div className="text-muted-foreground">Sprzedaż w JPK</div>
            <div className="text-lg font-semibold">{salesApp} {salesApp === 1 ? 'faktura' : 'faktur'}{salesCash ? ` + ${salesCash} z kasy` : ''}</div>
          </div>
          <div className="rounded-lg border p-3">
            <div className="text-muted-foreground">Zakupy w JPK</div>
            <div className="text-lg font-semibold">{register.purchases.length} {register.purchases.length === 1 ? 'faktura' : 'faktur'}</div>
          </div>
          <div className={`rounded-lg border p-3 ${rows.length ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/30' : ''}`}>
            <div className="text-muted-foreground">Zakupy z miesiąca poza JPK</div>
            <div className="text-lg font-semibold">
              {rows.length} {rows.length ? `· VAT ${pln(reconcile?.unbookedVat ?? 0)} zł` : ''}
            </div>
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="text-sm text-emerald-700 dark:text-emerald-400">Wszystkie faktury zakupowe z tego miesiąca są zaksięgowane i są w JPK.</p>
        ) : (
          <>
            <p className="text-sm">
              Te faktury zakupowe należą do {monthLabel}, ale nie są zaksięgowane, więc <b>nie ma ich w JPK</b> (zakładka „Zakupy” poniżej).
              Zaznacz te, które są kosztem firmy, wybierz kategorię i kliknij „Zaksięguj zaznaczone”. Faktury, które nie są kosztem, odrzuć w „Faktury z KSeF”.
            </p>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8">
                      <input
                        type="checkbox"
                        aria-label="Zaznacz wszystkie"
                        checked={pickedRows.length === rows.length}
                        onChange={e => setPicked(new Set(e.target.checked ? rows.map(r => r.id) : []))}
                      />
                    </TableHead>
                    <TableHead>Dostawca</TableHead>
                    <TableHead>Numer</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead className="text-right">Netto</TableHead>
                    <TableHead className="text-right">VAT</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(r => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <input
                          type="checkbox"
                          aria-label={`Zaznacz ${r.invoice_number ?? ''}`}
                          checked={picked.has(r.id)}
                          onChange={e =>
                            setPicked(prev => {
                              const n = new Set(prev)
                              if (e.target.checked) n.add(r.id)
                              else n.delete(r.id)
                              return n
                            })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{r.seller_name || '—'}</div>
                        {r.seller_nip && <div className="text-xs text-muted-foreground">NIP {r.seller_nip}</div>}
                      </TableCell>
                      <TableCell>{r.invoice_number || '—'}</TableCell>
                      <TableCell className="whitespace-nowrap">{r.issue_date?.split('-').reverse().join('.')}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.net)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.vat)}</TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {r.vehicle && (
                          <Badge
                            variant="outline"
                            className={`mr-1 ${r.vehicle.noVehicle ? 'border-amber-400 text-amber-700' : 'border-sky-400 text-sky-700'}`}
                            title="Przy kategorii ogólnej program księguje to z odliczeniem VAT wg rodzaju auta"
                          >
                            {r.vehicle.noVehicle ? 'paliwo bez auta' : `auto ${r.vehicle.registration}`} · {r.vehicle.category === 'car_business' ? '100%' : '50%'} VAT
                          </Badge>
                        )}
                        {r.photo_pending && <Badge variant="outline" className="mr-1 border-amber-400 text-amber-700">szkic ze zdjęcia</Badge>}
                        {r.to_describe && <Badge variant="outline" className="mr-1 border-amber-400 text-amber-700">do opisu</Badge>}
                        <Link href={`/ksef/${r.id}`} className="text-xs font-medium text-primary hover:underline">Otwórz</Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Kategoria kosztu"
                className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                value={category}
                onChange={e => setCategory(e.target.value)}
              >
                {COST_CATEGORIES.map(c => (
                  <option key={c.key} value={c.key}>{c.label}</option>
                ))}
              </select>
              <Button onClick={book} disabled={busy || !pickedRows.length}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Zaksięguj zaznaczone ({pickedRows.length})
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
