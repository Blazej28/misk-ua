'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Loader2, ReceiptText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { InfoTip } from '@/components/personal/info-tip'
import { FuelMonthDialog, defaultFuelMonth } from '@/components/ksef-inbox/fuel-month-dialog'
import { nf, type FuelResponse } from '@/components/ksef-inbox/fuel-notes'
import { CAR_COST_KINDS, CAR_COST_LABEL } from '@/lib/vehicles/car-propose'
import { carSettlement } from '@/lib/vehicles/fuel-month'

/**
 * Pojazdy → „Rozliczenie aut w miesiącu”: koszty aut zaksięgowane w miesiącu z podziałem na auta i grupę,
 * VAT do odliczenia i koszt podatkowy; „Rozlicz faktury” otwiera okno „Paliwo i koszty aut”.
 */
export function CarSettlementCard({ companyId, onChanged }: { companyId: string; onChanged: () => void }) {
  const [month, setMonth] = useState(() => defaultFuelMonth())
  const [data, setData] = useState<FuelResponse | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'hidden' | 'error'>('loading')
  const [open, setOpen] = useState(false)

  const load = useCallback(async () => {
    if (!/^\d{4}-\d{2}$/.test(month)) return
    setState('loading')
    const res = await fetch(`/api/ksef/inbox/fuel?company_id=${encodeURIComponent(companyId)}&month=${month}`, {
      cache: 'no-store',
    }).catch(() => null)
    // Osoba bez dostępu do faktur kosztowych widzi w Pojazdach wszystko oprócz rozliczenia
    if (res?.status === 403) return setState('hidden')
    if (!res?.ok) return setState('error')
    setData((await res.json()) as FuelResponse)
    setState('ready')
  }, [companyId, month])
  useEffect(() => {
    void load()
  }, [load])

  const rows = useMemo(() => (data ? carSettlement(data.invoices, data.vehicles, data.vat_payer) : []), [data])
  const waiting = data?.invoices.filter(i => !i.booked).length ?? 0
  if (state === 'hidden') return null
  const total = (k: 'net' | 'vat' | 'deducted' | 'cost') => rows.reduce((s, r) => s + r[k], 0)

  return (
    <Card data-car-settlement>
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-center justify-between gap-3 text-base">
          <span className="flex items-center gap-2">
            <ReceiptText className="h-5 w-5" /> Rozliczenie aut w miesiącu
            <InfoTip icon="help" label="Jak to się liczy?">
              Auto osobowe także prywatnie: 50% VAT i 75% kosztu. Auto z VAT-26 i kilometrówką albo ciężarowe: 100%.
              Leasing: limit wartości auta zamiast 75%. Faktury liczą się po zaksięgowaniu.
            </InfoTip>
          </span>
          <span className="flex items-end gap-2">
            <Label htmlFor="car-settlement-month" className="sr-only">
              Miesiąc rozliczenia aut
            </Label>
            <Input
              id="car-settlement-month"
              type="month"
              className="h-9 w-44"
              value={month}
              onChange={e => setMonth(e.target.value)}
            />
            <Button size="sm" className="h-9" onClick={() => setOpen(true)}>
              Rozlicz faktury{waiting ? ` (${waiting})` : ''}
            </Button>
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {state === 'loading' ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : state === 'error' ? (
          <p className="text-sm text-destructive">Nie udało się pobrać rozliczenia aut.</p>
        ) : (
          <>
            {waiting > 0 && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                Czeka na zaksięgowanie: {waiting}. Kliknij „Rozlicz faktury”, a program podpowie auto i odliczenie VAT.
              </p>
            )}
            {rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">W tym miesiącu nie ma zaksięgowanych kosztów aut.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Auto</TableHead>
                    <TableHead>Koszty netto</TableHead>
                    <TableHead className="text-right">Netto</TableHead>
                    <TableHead className="text-right">VAT</TableHead>
                    <TableHead className="text-right">VAT do odliczenia</TableHead>
                    <TableHead className="text-right">Koszt podatkowy</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(r => (
                    <TableRow key={r.vehicle_id ?? 'grupa'} data-car-settlement-row={r.label || 'grupa'}>
                      <TableCell className="align-top">
                        <p className="font-medium">{r.label || 'Pozostałe auta (grupa)'}</p>
                        {r.noTrips && (
                          <p className="flex max-w-56 gap-1 whitespace-normal text-xs text-amber-700 dark:text-amber-300">
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                            100% VAT, a w kilometrówce nie ma przejazdów z tego miesiąca.
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-normal align-top text-xs text-muted-foreground">
                        {CAR_COST_KINDS.filter(k => r.by[k]).map(k => (
                          <span key={k} className="block">
                            {CAR_COST_LABEL[k]}: {nf(r.by[k] ?? 0)} грн
                          </span>
                        ))}
                      </TableCell>
                      <TableCell className="text-right align-top tabular-nums">{nf(r.net)}</TableCell>
                      <TableCell className="text-right align-top tabular-nums">{nf(r.vat)}</TableCell>
                      <TableCell className="text-right align-top tabular-nums">
                        {nf(r.deducted)}
                        {r.shares.length > 0 && (
                          <span className="block text-xs text-muted-foreground">
                            {r.shares.map(s => `${s * 100}%`).join(' i ')}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right align-top tabular-nums">{nf(r.cost)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                {rows.length > 1 && (
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={2}>Razem</TableCell>
                      {(['net', 'vat', 'deducted', 'cost'] as const).map(k => (
                        <TableCell key={k} className="text-right tabular-nums">
                          {nf(total(k))}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            )}
          </>
        )}
      </CardContent>
      <FuelMonthDialog
        open={open}
        onOpenChange={setOpen}
        companyId={companyId}
        initialMonth={month}
        onBooked={() => {
          void load()
          onChanged()
        }}
      />
    </Card>
  )
}
