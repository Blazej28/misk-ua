'use client'

import { Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { fmtMoney } from '@/components/historia-pojazdow/ui'
import { selectCls } from '@/components/zlecenia/ui'
import {
  billedDays,
  DAY_COUNT_LABEL,
  freeQty,
  rentalTotals,
  STATUS_LABEL,
  type Booking,
  type DayCount,
  type Equipment,
  type Rental,
  type RentalLine,
  type RentalStatus,
} from '@/lib/equipment-rental/core'
import { firmVat, LINE_VAT_RATES, type PriceMode, lineVatLabel } from '@/lib/service-orders/core'
import { useApp } from '@/lib/context'
import { num, todayLocal } from '@/lib/vehicle-history/core'

export interface LineForm {
  item_id: string | null
  name: string
  qty: string
  price: string
  per: 'day' | 'once'
  vat_rate: string
}
/** Pola wypożyczenia (te same nazwy co w /api/wypozyczalnia). */
export interface RentalForm {
  date_from: string
  date_to: string
  day_count: DayCount
  days: string
  price_mode: PriceMode
  deposit: string
  lines: LineForm[]
  customer_name: string
  customer_phone: string
  customer_email: string
  customer_nip: string
  customer_address: string
  customer_postal_code: string
  customer_city: string
}
export const EMPTY_RENTAL: RentalForm = {
  date_from: '',
  date_to: '',
  day_count: 'each',
  days: '',
  price_mode: 'net',
  deposit: '',
  lines: [],
  customer_name: '',
  customer_phone: '',
  customer_email: '',
  customer_nip: '',
  customer_address: '',
  customer_postal_code: '',
  customer_city: '',
}
export const dec = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))

export function toForm(r: Rental): RentalForm {
  return {
    ...(Object.fromEntries(
      Object.keys(EMPTY_RENTAL).map(k => [k, r[k as keyof Rental] ?? '']),
    ) as unknown as RentalForm),
    days: dec(r.days),
    deposit: dec(r.deposit),
    lines: r.lines.map(l => ({ ...l, qty: dec(l.qty), price: dec(l.price) })),
  }
}

/** Pozycje formularza jako liczby (puste i błędne = 0), do podglądu kwoty. */
const lineValues = (lines: LineForm[]): RentalLine[] =>
  lines.map(l => ({ ...l, qty: num(l.qty) ?? 0, price: num(l.price) ?? 0 }))

const TONE: Record<RentalStatus, string> = {
  reserved: 'bg-sky-100 text-sky-900',
  out: 'bg-amber-100 text-amber-900',
  returned: 'bg-emerald-100 text-emerald-900',
  cancelled: 'bg-muted text-muted-foreground line-through',
}
export function RentalBadge({ status }: { status: RentalStatus }) {
  return (
    <Badge variant="secondary" className={TONE[status]}>
      {STATUS_LABEL[status]}
    </Badge>
  )
}

export function RentalFields({
  value,
  onChange,
  equipment,
  rentals,
  issuedOn = null,
}: {
  value: RentalForm
  onChange: (v: RentalForm) => void
  equipment: Equipment[]
  /** Pozostałe wypożyczenia: pokazują, ile sztuk jest wolnych (bez nich nie pokazujemy) */
  rentals?: Booking[]
  issuedOn?: string | null
}) {
  const { activeCompany } = useApp()
  const set = (p: Partial<RentalForm>) => onChange({ ...value, ...p })
  const input = (
    k: Exclude<keyof RentalForm, 'lines' | 'day_count' | 'price_mode'>,
    label: string,
    extra?: { type?: string; placeholder?: string },
  ) => (
    <div className="space-y-1">
      <Label htmlFor={`wy-${k}`}>{label}</Label>
      <Input
        id={`wy-${k}`}
        type={extra?.type}
        placeholder={extra?.placeholder}
        value={value[k]}
        onChange={e => set({ [k]: e.target.value })}
      />
    </div>
  )
  const line = (i: number, p: Partial<LineForm>) =>
    set({ lines: value.lines.map((l, x) => (x === i ? { ...l, ...p } : l)) })
  const dated = !!value.date_from && value.date_to >= value.date_from
  const free = (e: Equipment) =>
    rentals && dated ? freeQty(e, rentals, value.date_from, value.date_to, todayLocal()).free : null
  const period = { ...value, issued_on: issuedOn, returned_on: null, days: num(value.days) }
  const totals = dated ? rentalTotals({ ...period, lines: lineValues(value.lines) }) : null

  function addItem(id: string) {
    const e = equipment.find(x => x.id === id)
    if (!e) return
    // Kaucja z karty sprzętu dolicza się do kaucji wypożyczenia
    const deposit = (num(value.deposit) ?? 0) + (e.deposit ?? 0)
    set({
      deposit: deposit ? dec(deposit) : value.deposit,
      lines: [
        ...value.lines,
        { item_id: e.id, name: e.name, qty: '1', price: dec(e.daily_rate), per: 'day', vat_rate: e.vat_rate },
      ],
    })
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {input('date_from', 'Od dnia', { type: 'date' })}
        {input('date_to', 'Zwrot do dnia', { type: 'date' })}
        <div className="space-y-1">
          <Label htmlFor="wy-day_count">Jak liczyć dni</Label>
          <select
            id="wy-day_count"
            className={selectCls}
            value={value.day_count}
            onChange={e => set({ day_count: e.target.value as DayCount })}
          >
            {(['each', 'night'] as const).map(k => (
              <option key={k} value={k}>
                {DAY_COUNT_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm font-medium">Sprzęt i opłaty</p>
          <select
            aria-label="Ceny netto czy brutto"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
            value={value.price_mode}
            onChange={e => set({ price_mode: e.target.value as PriceMode })}
          >
            <option value="net">Ceny netto</option>
            <option value="gross">Ceny brutto</option>
          </select>
        </div>
        {value.lines.map((l, i) => (
          <div
            key={i}
            className="grid items-end gap-2 rounded-md border p-2 sm:grid-cols-[1fr_5rem_7rem_9rem_5rem_auto]"
          >
            <div className="space-y-1">
              <Label htmlFor={`wy-l-name-${i}`}>Nazwa</Label>
              <Input
                id={`wy-l-name-${i}`}
                value={l.name}
                readOnly={!!l.item_id}
                onChange={e => line(i, { name: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`wy-l-qty-${i}`}>Sztuk</Label>
              <Input
                id={`wy-l-qty-${i}`}
                inputMode="decimal"
                value={l.qty}
                onChange={e => line(i, { qty: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`wy-l-price-${i}`}>Cena</Label>
              <Input
                id={`wy-l-price-${i}`}
                inputMode="decimal"
                value={l.price}
                onChange={e => line(i, { price: e.target.value })}
              />
            </div>
            <select
              aria-label="Za dzień czy jednorazowo"
              className={selectCls}
              value={l.per}
              onChange={e => line(i, { per: e.target.value as LineForm['per'] })}
            >
              <option value="day">za dzień</option>
              <option value="once">jednorazowo</option>
            </select>
            <select
              aria-label="Stawka VAT"
              className={selectCls}
              value={l.vat_rate}
              onChange={e => line(i, { vat_rate: e.target.value })}
            >
              {LINE_VAT_RATES.map(v => (
                <option key={v} value={v}>
                  {lineVatLabel(v)}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="ghost"
              aria-label={`Usuń ${l.name}`}
              onClick={() => set({ lines: value.lines.filter((_, x) => x !== i) })}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Dodaj sprzęt"
            className="h-9 max-w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
            value=""
            onChange={e => addItem(e.target.value)}
          >
            <option value="">Dodaj sprzęt z listy</option>
            {equipment
              .filter(e => e.active)
              .map(e => {
                const f = free(e)
                return (
                  <option key={e.id} value={e.id} disabled={f !== null && f <= 0}>
                    {[e.name, e.code].filter(Boolean).join(', ')}
                    {f !== null && ` (wolne: ${Math.max(0, f)} z ${e.qty})`}
                  </option>
                )
              })}
          </select>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              set({
                lines: [
                  ...value.lines,
                  {
                    item_id: null,
                    name: '',
                    qty: '1',
                    price: '',
                    per: 'once',
                    vat_rate: firmVat(activeCompany?.vat_payer),
                  },
                ],
              })
            }
          >
            <Plus className="mr-1.5 h-4 w-4" /> Dodaj opłatę
          </Button>
        </div>
      </div>

      <div className="grid items-end gap-3 sm:grid-cols-3">
        {input('days', 'Dni do rozliczenia', {
          placeholder: dated ? `${billedDays({ ...period, days: null })} (z dat)` : 'z dat',
        })}
        {input('deposit', 'Kaucja')}
        {totals && value.lines.length > 0 && (
          <p className="pb-2 text-sm">
            Razem: <strong>{fmtMoney(totals.gross)}</strong> brutto ({fmtMoney(totals.net)} netto)
          </p>
        )}
      </div>

      <p className="text-sm font-medium">Klient</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {input('customer_name', 'Imię i nazwisko albo firma')}
        {input('customer_phone', 'Telefon')}
        {input('customer_email', 'E-mail')}
        {input('customer_nip', 'NIP (gdy faktura na firmę)')}
        {input('customer_address', 'Ulica i numer')}
        {input('customer_postal_code', 'Kod pocztowy')}
        {input('customer_city', 'Miejscowość')}
      </div>
    </div>
  )
}
