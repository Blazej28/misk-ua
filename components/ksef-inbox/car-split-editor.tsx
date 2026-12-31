'use client'

import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  CAR_PART_KIND_LABEL,
  CAR_PART_KINDS,
  partCostShare,
  partShareText,
  splitDifference,
  type CarPart,
  type CarPartCategory,
  type CarPartKind,
} from '@/lib/vehicles/car-split'
import { GROUP_LABEL, OTHER_LABEL, partDefaults } from '@/lib/vehicles/car-propose'
import { formatRegistration } from '@/lib/vehicles/core'
import type { FuelInvoice, FuelVehicle } from '@/lib/vehicles/fuel-month'
import { round2 } from '@/lib/utils'
import { nf, vehicleName } from './fuel-notes'

const VAT_OPTIONS: { value: CarPartCategory; label: string }[] = [
  { value: 'car_mixed', label: '50% VAT – auto także prywatnie' },
  { value: 'car_business', label: '100% VAT – tylko firmowo' },
  { value: 'no_vat_deduction', label: '0% – bez odliczenia VAT' },
  { value: 'other_expenses', label: '100% VAT – zwykły koszt firmy' },
  { value: 'goods', label: '100% VAT – towar lub materiały' },
  { value: 'not_tax_cost', label: '100% VAT – nie jest kosztem' },
]

const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs'

type Props = {
  inv: FuelInvoice
  vehicles: FuelVehicle[]
  pit: boolean
  parts: CarPart[]
  onChange: (parts: CarPart[]) => void
}

/** Początkowy podział ręczny: wskazane auto (albo pierwsze z listy) bez kwoty, cała faktura w grupie. */
export function startSplit(inv: FuelInvoice, vehicles: FuelVehicle[], pit: boolean): CarPart[] {
  if (inv.split) return inv.split
  if (inv.proposal) return inv.proposal.parts
  const v = vehicles.find(x => x.id === inv.vehicle_id) ?? vehicles[0]
  const group: CarPart = {
    vehicle_id: null,
    label: GROUP_LABEL,
    kind: 'use',
    ...partDefaults(null, 'use', inv.issue_date),
    net: inv.doc_net,
    vat: inv.doc_vat,
  }
  return v ? [emptyPart(v, inv, pit), group] : [group]
}

const emptyPart = (v: FuelVehicle, inv: FuelInvoice, pit: boolean): CarPart => ({
  vehicle_id: v.id,
  label: formatRegistration(v.registration),
  kind: 'use',
  ...partDefaults(v, 'use', inv.issue_date, { pit }),
  net: 0,
  vat: 0,
})

const isGroup = (p: CarPart) => !p.vehicle_id && p.kind !== 'other'

/** Czy podział można zapisać: sumy zgodne z fakturą i żadna część nie jest pusta. */
export const splitReady = (inv: FuelInvoice, parts: CarPart[]): boolean => {
  const d = splitDifference(parts, inv.doc_net, inv.doc_vat)
  return parts.length > 0 && !d.net && !d.vat && parts.every(p => p.net !== 0 || p.vat !== 0)
}

/** Usuwa puste części (np. grupę, na którą nic nie zostało). */
export const dropEmpty = (parts: CarPart[]): CarPart[] => parts.filter(p => p.net !== 0 || p.vat !== 0)

/** Podział do przeczytania: auto albo grupa, odliczenie, część w kosztach i kwoty. */
export function CarPartsList({ id, parts }: { id: string; parts: CarPart[] }) {
  return (
    <ul className="space-y-1 rounded-md bg-muted/40 px-3 py-2 text-sm" data-car-parts={id}>
      {parts.map((p, i) => (
        <li key={i} className="flex flex-wrap justify-between gap-x-3">
          <span>
            <span className="font-medium">{p.label || GROUP_LABEL}</span>{' '}
            <span className="text-xs text-muted-foreground">{partShareText(p)}</span>
          </span>
          <span className="tabular-nums">
            {nf(p.net)} + VAT {nf(p.vat)}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Podział jednej faktury: auto po numerze rejestracyjnym z własnym odliczeniem VAT, reszta w grupie. */
export function CarSplitEditor({ inv, vehicles, pit, parts, onChange }: Props) {
  const diff = splitDifference(parts, inv.doc_net, inv.doc_vat)
  const unit = inv.currency === 'UAH' ? 'грн' : inv.currency
  const nr = inv.invoice_number ?? ''

  // Kwota wpisana przy aucie zmniejsza resztę w grupie, więc nie trzeba liczyć jej ręcznie
  const update = (i: number, change: Partial<CarPart>) => {
    const next = parts.map((p, k) => (k === i ? { ...p, ...change } : p))
    const g = next.findIndex((p, k) => k !== i && isGroup(p))
    if (g >= 0 && ('net' in change || 'vat' in change)) {
      const d = splitDifference(next, inv.doc_net, inv.doc_vat)
      next[g] = { ...next[g], net: round2(next[g].net + d.net), vat: round2(next[g].vat + d.vat) }
    }
    onChange(next)
  }
  const defaults = (p: CarPart, id: string | null, kind: CarPartKind) =>
    partDefaults(
      vehicles.find(v => v.id === id),
      kind,
      inv.issue_date,
      { pit, lease: inv.lease_ratio === null ? null : { ratio: inv.lease_ratio, value: null } },
    )
  const pickCar = (i: number, value: string) => {
    const p = parts[i]
    const v = vehicles.find(x => x.id === value)
    const kind: CarPartKind = value === 'other' ? 'other' : p.kind === 'other' ? 'use' : p.kind
    update(i, {
      vehicle_id: v?.id ?? null,
      label: v ? formatRegistration(v.registration) : value === 'other' ? OTHER_LABEL : GROUP_LABEL,
      kind,
      ...defaults(p, v?.id ?? null, kind),
    })
  }
  const setNet = (i: number, net: number) =>
    update(i, { net, vat: inv.doc_net ? round2((inv.doc_vat * net) / inv.doc_net) : 0 })
  const addCar = () => {
    const v = vehicles.find(x => !parts.some(p => p.vehicle_id === x.id)) ?? vehicles[0]
    if (!v) return
    const at = parts.findIndex(p => !p.vehicle_id)
    const next = [...parts]
    next.splice(at < 0 ? parts.length : at, 0, emptyPart(v, inv, pit))
    onChange(next)
  }
  const remove = (i: number) => {
    const gone = parts[i]
    const next = parts.filter((_, k) => k !== i)
    const g = next.findIndex(isGroup)
    if (g >= 0) next[g] = { ...next[g], net: round2(next[g].net + gone.net), vat: round2(next[g].vat + gone.vat) }
    onChange(next)
  }
  const restToGroup = () => {
    const g = parts.findIndex(isGroup)
    onChange(
      g >= 0
        ? parts.map((p, k) => (k === g ? { ...p, net: round2(p.net + diff.net), vat: round2(p.vat + diff.vat) } : p))
        : [
            ...parts,
            {
              vehicle_id: null,
              label: GROUP_LABEL,
              kind: 'use',
              ...partDefaults(null, 'use', inv.issue_date),
              net: diff.net,
              vat: diff.vat,
            },
          ],
    )
  }

  return (
    <div className="space-y-2" data-car-split={inv.id}>
      {parts.map((p, i) => (
        <div key={i} className="space-y-2 rounded-md border bg-muted/30 p-2" data-car-part>
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              aria-label={`Auto w części ${i + 1} faktury ${nr}`}
              className={selectClass}
              value={p.vehicle_id ?? (p.kind === 'other' ? 'other' : '')}
              onChange={e => pickCar(i, e.target.value)}
            >
              <option value="">
                {!p.vehicle_id && p.kind !== 'other' && p.label !== GROUP_LABEL
                  ? `${p.label} (nie ma w Pojazdach)`
                  : 'Pozostałe auta (grupa)'}
              </option>
              {vehicles.map(v => (
                <option key={v.id} value={v.id}>
                  {vehicleName(v)}
                </option>
              ))}
              <option value="other">{OTHER_LABEL}</option>
            </select>
            <select
              aria-label={`Odliczenie VAT w części ${i + 1} faktury ${nr}`}
              className={selectClass}
              value={p.category}
              onChange={e => update(i, { category: e.target.value as CarPartCategory })}
            >
              {VAT_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Amount
              label="Netto"
              value={p.net}
              onChange={x => setNet(i, x)}
              aria={`Netto części ${i + 1} faktury ${nr}`}
            />
            <Amount
              label="VAT"
              value={p.vat}
              onChange={x => update(i, { vat: x })}
              aria={`VAT części ${i + 1} faktury ${nr}`}
            />
            {p.kind !== 'other' && (
              <label className="min-w-40 flex-1 space-y-1 text-xs text-muted-foreground">
                <span>Rodzaj kosztu</span>
                <select
                  aria-label={`Rodzaj kosztu w części ${i + 1} faktury ${nr}`}
                  className={`${selectClass} text-foreground`}
                  value={p.kind}
                  onChange={e => {
                    const kind = e.target.value as CarPartKind
                    update(i, { kind, cost_share: defaults(p, p.vehicle_id, kind).cost_share })
                  }}
                >
                  {CAR_PART_KINDS.filter(k => k !== 'other').map(k => (
                    <option key={k} value={k}>
                      {CAR_PART_KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Amount
              label="W kosztach %"
              narrow
              value={round2(partCostShare(p) * 100)}
              onChange={x => update(i, { cost_share: Math.min(1, Math.max(0, x / 100)) })}
              aria={`Część w kosztach w części ${i + 1} faktury ${nr}`}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={() => remove(i)}
              disabled={parts.length === 1}
              aria-label={`Usuń część ${i + 1}`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={addCar} disabled={!vehicles.length}>
          <Plus className="mr-1 h-4 w-4" /> Dodaj auto
        </Button>
        {diff.net || diff.vat ? (
          <>
            <span className="text-xs text-amber-700 dark:text-amber-300">
              Do rozdzielenia: {nf(diff.net)} {unit} netto, VAT {nf(diff.vat)} {unit}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={restToGroup}>
              Resztę do grupy
            </Button>
          </>
        ) : (
          <span className="text-xs text-emerald-700 dark:text-emerald-400">Suma części zgadza się z fakturą.</span>
        )}
      </div>
    </div>
  )
}

function Amount({
  label,
  value,
  onChange,
  aria,
  narrow,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  aria: string
  narrow?: boolean
}) {
  return (
    <label className={`space-y-1 text-xs text-muted-foreground ${narrow ? 'w-24' : 'w-28'}`}>
      <span>{label}</span>
      <Input
        // Nowa wartość z zewnątrz (reszta grupy) odświeża pole; w trakcie pisania pole zostaje swoje
        key={value}
        aria-label={aria}
        inputMode="decimal"
        className="h-9 text-right tabular-nums text-foreground"
        defaultValue={String(value).replace('.', ',')}
        onBlur={e => {
          const x = Number(e.target.value.replace(/\s/g, '').replace(',', '.'))
          if (!Number.isFinite(x)) e.target.value = String(value).replace('.', ',')
          else if (round2(x) !== value) onChange(round2(x))
        }}
        onKeyDown={e => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          e.stopPropagation()
          e.currentTarget.blur()
        }}
      />
    </label>
  )
}
