'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/http/client'
import { KPIR_CATEGORIES } from '@/lib/ksef/inbox-types'
import type { PurchaseReconciliation } from '@/lib/jpk/reconcile'
import type { VatRegister } from '@/lib/jpk/vat-register'

const pln = (v: number) => (v ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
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
      const r = await api<{ booked: number; cars?: number; skipped?: number }>('/api/ksef/inbox/book-bulk', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ids: pickedRows.map(x => x.id), kpir_category: category }),
      })
      toast.success(`Проведено рахунків: ${r.booked}. Вони вже в реєстрі ПДВ`)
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
          {rows.length ? (
            <AlertTriangle className="h-5 w-5 text-amber-700 dark:text-amber-400" />
          ) : (
            <CheckCircle2 className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
          )}
          Чи все потрапило в реєстр: {monthLabel}
        </CardTitle>
        <CardDescription>До реєстру потрапляють лише покупки, проведені як витрати.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2 text-sm sm:grid-cols-3">
          <div className="rounded-lg border p-3">
            <div className="text-muted-foreground">Продажі в реєстрі</div>
            <div className="text-lg font-semibold">
              {salesApp}
              {salesCash ? ` + ${salesCash} (каса)` : ''}
            </div>
          </div>
          <div className="rounded-lg border p-3">
            <div className="text-muted-foreground">Покупки в реєстрі</div>
            <div className="text-lg font-semibold">{register.purchases.length}</div>
          </div>
          <div
            className={`rounded-lg border p-3 ${rows.length ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/30' : ''}`}
          >
            <div className="text-muted-foreground">Покупки місяця поза реєстром</div>
            <div className="text-lg font-semibold">
              {rows.length} {rows.length ? `· ПДВ ${pln(reconcile?.unbookedVat ?? 0)} ₴` : ''}
            </div>
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="text-sm text-emerald-700 dark:text-emerald-400">
            Усі рахунки постачальників за цей місяць проведено, вони є в реєстрі.
          </p>
        ) : (
          <>
            <p className="text-sm">
              Ці рахунки постачальників належать до періоду {monthLabel}, але не проведені, тому{' '}
              <b>їх немає в реєстрі ПДВ</b>. Позначте ті, що є витратами компанії, виберіть категорію і натисніть
              «Провести позначені».
            </p>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8">
                      <input
                        type="checkbox"
                        aria-label="Позначити всі"
                        checked={pickedRows.length === rows.length}
                        onChange={e => setPicked(new Set(e.target.checked ? rows.map(r => r.id) : []))}
                      />
                    </TableHead>
                    <TableHead>Постачальник</TableHead>
                    <TableHead>Номер</TableHead>
                    <TableHead>Дата</TableHead>
                    <TableHead className="text-right">Без ПДВ</TableHead>
                    <TableHead className="text-right">ПДВ</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(r => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <input
                          type="checkbox"
                          aria-label={`Позначити ${r.invoice_number ?? ''}`}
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
                        {r.seller_nip && <div className="text-xs text-muted-foreground">Код {r.seller_nip}</div>}
                      </TableCell>
                      <TableCell>{r.invoice_number || '—'}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {r.issue_date?.split('-').reverse().join('.')}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.net)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pln(r.vat)}</TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {r.photo_pending && (
                          <Badge variant="outline" className="mr-1 border-amber-400 text-amber-700">
                            чернетка з фото
                          </Badge>
                        )}
                        {r.to_describe && (
                          <Badge variant="outline" className="mr-1 border-amber-400 text-amber-700">
                            потрібен опис
                          </Badge>
                        )}
                        <Link href={`/ksef/${r.id}`} className="text-xs font-medium text-primary hover:underline">
                          Відкрити
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Категорія витрат"
                className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                value={category}
                onChange={e => setCategory(e.target.value)}
              >
                {COST_CATEGORIES.map(c => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
              <Button onClick={book} disabled={busy || !pickedRows.length}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Провести позначені ({pickedRows.length})
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
