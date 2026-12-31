'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Fuel, Loader2, Split } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '@/lib/http/client'
import { FUEL_KIND_LABEL } from '@/lib/vehicles/fuel-kind'
import {
  categoryForVehicle,
  FUEL_CATEGORY_SHARE,
  fuelNotes,
  fuelPreselected,
  fuelTotals,
  type FuelCategory,
  splitDeducted,
  type FuelInvoice,
} from '@/lib/vehicles/fuel-month'
import type { CarPart } from '@/lib/vehicles/car-split'
import { CarPartsList, CarSplitEditor, dropEmpty, splitReady, startSplit } from './car-split-editor'
import { FUEL_CATEGORY_OPTIONS, FUEL_NOTE_TEXT, fuelKindsText, nf, vehicleName, type FuelResponse } from './fuel-notes'

type Choice = {
  vehicle: string
  category: FuelCategory
  picked: boolean
  /** Podział na auta zamiast jednego odliczenia */
  split: CarPart[] | null
  editing: boolean
}

/** Do 25. dnia miesiąca księguje się zwykle poprzedni miesiąc (termin JPK i VAT). */
export function defaultFuelMonth(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() - (now.getDate() <= 25 ? 1 : 0), 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs'

/**
 * Faktury z KSeF i Pojazdy → „Paliwo i koszty aut”: faktury za paliwo, serwis, opony, parking i leasing z jednego miesiąca.
 * Przy każdej auto i odliczenie VAT 50% / 100% albo podział jednej faktury na auta i resztę grupy;
 * „Zaksięguj zaznaczone” zapisuje je z tym wyborem.
 */
export function FuelMonthDialog({
  open,
  onOpenChange,
  companyId,
  onBooked,
  initialMonth,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  companyId: string
  onBooked: () => void
  initialMonth?: string
}) {
  const [month, setMonth] = useState(initialMonth ?? defaultFuelMonth())
  useEffect(() => {
    if (open && initialMonth) setMonth(initialMonth)
  }, [open, initialMonth])
  const [data, setData] = useState<FuelResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [choices, setChoices] = useState<Record<string, Choice>>({})
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!open || !/^\d{4}-\d{2}$/.test(month)) return
    let cancelled = false
    setData(null)
    setError(null)
    api<FuelResponse>(`/api/ksef/inbox/fuel?company_id=${encodeURIComponent(companyId)}&month=${month}`, {
      cache: 'no-store',
    })
      .then(d => {
        if (cancelled) return
        setData(d)
        setChoices(
          Object.fromEntries(
            d.invoices.map(i => [
              i.id,
              {
                vehicle: i.vehicle_id ?? '',
                category: i.suggested,
                picked: fuelPreselected(
                  i,
                  d.vehicles.find(v => v.id === i.vehicle_id),
                  d.vehicles,
                ),
                split: i.booked ? i.split : (i.proposal?.parts ?? null),
                editing: false,
              },
            ]),
          ),
        )
      })
      .catch(e => !cancelled && setError((e as Error).message))
    return () => {
      cancelled = true
    }
  }, [open, month, companyId, version])

  const invoices = useMemo(() => data?.invoices ?? [], [data])
  const totals = useMemo(() => fuelTotals(invoices), [invoices])
  const picked = invoices.filter(i => choices[i.id]?.picked)
  const deduct = invoices.reduce((s, i) => {
    const c = choices[i.id]
    return (
      s + (c?.split ? splitDeducted(c.split, i.net, i.vat) : i.vat * FUEL_CATEGORY_SHARE[c?.category ?? i.suggested])
    )
  }, 0)
  const notReady = picked.filter(i => {
    const s = choices[i.id].split
    return s && !splitReady(i, dropEmpty(s))
  })
  const vat = invoices.reduce((s, i) => s + i.vat, 0)
  const change = (id: string, c: Partial<Choice>) => setChoices(p => ({ ...p, [id]: { ...p[id], ...c } }))

  const save = async () => {
    setBusy(true)
    const failed: string[] = []
    let ok = 0
    for (const inv of picked) {
      const c = choices[inv.id]
      const share = FUEL_CATEGORY_SHARE[c.category]
      try {
        await api(`/api/ksef/inbox/${inv.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...(c.split ? {} : { vehicle_id: c.vehicle || null }),
            booking: {
              type: 'cost',
              ...(c.split ? { car_split: dropEmpty(c.split) } : { kpir_category: c.category }),
              // Poprawka zaksięgowanej: miesiąc i konto z planu kont zostają
              ...(inv.booked && inv.booking_date ? { booking_date: inv.booking_date } : {}),
              ...(inv.booked && inv.gl_account
                ? { gl_account: inv.gl_account, ...(c.split ? {} : { vat_deduction: String(share * 100) }) }
                : {}),
            },
          }),
        })
        ok++
      } catch (e) {
        failed.push(`${inv.invoice_number ?? '—'}: ${(e as Error).message}`)
      }
    }
    setBusy(false)
    if (ok) toast.success(`Zaksięgowano faktury: ${ok}`)
    if (failed.length) toast.error(`Nie udało się zapisać: ${failed.length}. ${failed[0]}`)
    setVersion(v => v + 1)
    onBooked()
  }

  const row = (inv: FuelInvoice) => {
    const c = choices[inv.id]
    if (!c) return null
    const v = data?.vehicles.find(x => x.id === c.vehicle)
    const notes = fuelNotes(inv, v, c.category, c.split, data?.vehicles)
    const nr = inv.invoice_number ?? ''
    return (
      <li key={inv.id} className="space-y-2 rounded-lg border p-3" data-fuel-row={inv.id}>
        <div className="flex items-start gap-3">
          <Checkbox
            className="mt-1"
            checked={c.picked}
            onCheckedChange={x => change(inv.id, { picked: !!x })}
            aria-label={`Zaznacz ${nr}`}
          />
          <div className="min-w-0 flex-1">
            <p className="font-medium">{fuelKindsText(inv)}</p>
            <p className="text-xs text-muted-foreground">
              {inv.seller_name || '—'} ·{' '}
              <a href={`/ksef/${inv.id}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                {nr || 'otwórz fakturę'}
              </a>{' '}
              · {inv.issue_date?.split('-').reverse().join('.')}
            </p>
          </div>
          <div className="shrink-0 text-right text-sm tabular-nums">
            <p>{nf(inv.net)} грн netto</p>
            <p className="text-xs text-muted-foreground">VAT {nf(inv.vat)} грн</p>
            {inv.booked && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">
                {inv.split ? 'Zaksięgowana z podziałem na auta' : `Zaksięgowana, VAT ${(inv.booked_share ?? 1) * 100}%`}
              </p>
            )}
          </div>
        </div>
        {c.split ? (
          c.editing ? (
            <CarSplitEditor
              inv={inv}
              vehicles={data?.vehicles ?? []}
              pit={!!data?.pit}
              parts={c.split}
              onChange={split => change(inv.id, { split })}
            />
          ) : (
            <CarPartsList id={inv.id} parts={c.split} />
          )
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              aria-label={`Auto do ${nr}`}
              className={selectClass}
              value={c.vehicle}
              onChange={e =>
                change(inv.id, {
                  vehicle: e.target.value,
                  category: categoryForVehicle(
                    data?.vehicles.find(x => x.id === e.target.value),
                    inv.issue_date,
                  ),
                })
              }
            >
              <option value="">Bez auta</option>
              {data?.vehicles.map(x => (
                <option key={x.id} value={x.id}>
                  {vehicleName(x)}
                </option>
              ))}
            </select>
            <select
              aria-label={`Odliczenie VAT do ${nr}`}
              className={selectClass}
              value={c.category}
              onChange={e => change(inv.id, { category: e.target.value as FuelCategory })}
            >
              {FUEL_CATEGORY_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {c.split ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={() => change(inv.id, { editing: !c.editing })}>
                {c.editing ? 'Gotowe' : 'Zmień podział'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => change(inv.id, { split: null, editing: false })}
              >
                Nie dziel
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                change(inv.id, { split: startSplit(inv, data?.vehicles ?? [], !!data?.pit), editing: true })
              }
            >
              <Split className="mr-1 h-4 w-4" /> Podziel na auta
            </Button>
          )}
        </div>
        {notes.length > 0 && (
          <ul className="space-y-0.5 text-xs text-amber-700 dark:text-amber-300">
            {notes.map(n => (
              <li key={n} className="flex gap-1.5">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{FUEL_NOTE_TEXT[n]}</span>
              </li>
            ))}
          </ul>
        )}
      </li>
    )
  }

  return (
    <Dialog open={open} onOpenChange={v => !busy && onOpenChange(v)}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Fuel className="h-5 w-5" /> Paliwo i koszty aut
          </DialogTitle>
          <DialogDescription>
            Faktury za paliwo, serwis, opony, parking i leasing. Wybierz auto, a program podpowie odliczenie VAT 50%
            albo 100%. Jedną fakturę za kilka aut podzielisz przyciskiem „Podziel na auta”.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="fuel-month">Miesiąc</Label>
            <Input
              id="fuel-month"
              type="month"
              className="w-44"
              value={month}
              disabled={busy}
              onChange={e => setMonth(e.target.value)}
            />
          </div>
          {totals.length > 0 && (
            <ul className="flex flex-wrap gap-2 text-sm" data-fuel-totals>
              {totals.map(t => (
                <li key={t.kind} className="rounded-md border px-3 py-1.5">
                  <span className="font-medium">{FUEL_KIND_LABEL[t.kind]}</span>{' '}
                  <span className="tabular-nums text-muted-foreground">
                    {t.liters ? `${nf(t.liters)} l · ` : ''}
                    {nf(t.net)} грн netto
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
          {data && !data.vat_payer && (
            <p className="rounded-md border border-amber-400/60 px-3 py-2 text-sm">
              Firma jest zwolniona z VAT, więc nic nie odlicza. Wybór decyduje tylko o koszcie: auto także prywatnie
              75%, auto tylko firmowe 100%.
            </p>
          )}
          {error ? (
            <p className="text-sm text-destructive">{error}</p>
          ) : !data ? (
            <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Ładowanie…
            </p>
          ) : invoices.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              W tym miesiącu nie ma faktur za paliwo ani innych kosztów aut.
            </p>
          ) : (
            <ul className="space-y-2">{invoices.map(row)}</ul>
          )}
        </div>
        <DialogFooter className="items-center gap-2 sm:justify-between sm:gap-2">
          <p className="text-sm tabular-nums text-muted-foreground">
            {data?.vat_payer && invoices.length > 0 && `VAT do odliczenia: ${nf(deduct)} грн z ${nf(vat)} грн`}
            {notReady.length > 0 && (
              <span className="block text-amber-700 dark:text-amber-300">
                Popraw podział: suma części musi być równa kwocie faktury ({notReady[0].invoice_number ?? '—'}).
              </span>
            )}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
              Zamknij
            </Button>
            <Button disabled={busy || !picked.length || notReady.length > 0} onClick={save}>
              {busy ? 'Zapisuję…' : `Zaksięguj zaznaczone (${picked.length})`}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
