'use client'

import { DEFAULT_VAT_RATE } from '@/lib/country'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { fmtMoney } from '@/components/historia-pojazdow/ui'
import { selectCls } from '@/components/zlecenia/ui'
import { dec } from '@/components/wypozyczalnia/ui'
import {
  LINE_KIND_LABEL,
  lineValue,
  MEDIA,
  mediaVat,
  meterUsage,
  monthTotals,
  type LineKind,
  type MonthLine,
  type Premises,
  type Tenancy,
} from '@/lib/premises-rental/core'
import { firmVat, LINE_VAT_RATES, type PriceMode, lineVatLabel } from '@/lib/service-orders/core'
import { useApp } from '@/lib/context'
import { num } from '@/lib/vehicle-history/core'

export function VatSelect({ value, onChange, id }: { value: string; onChange: (v: string) => void; id?: string }) {
  return (
    <select
      id={id}
      aria-label={id ? undefined : 'Stawka VAT'}
      className={selectCls}
      value={value}
      onChange={e => onChange(e.target.value)}
    >
      {LINE_VAT_RATES.map(v => (
        <option key={v} value={v}>
          {lineVatLabel(v)}
        </option>
      ))}
    </select>
  )
}

/* ---------- umowa ---------- */

export interface TenancyForm {
  premises_id: string
  tenant_name: string
  tenant_phone: string
  tenant_email: string
  tenant_nip: string
  tenant_address: string
  tenant_postal_code: string
  tenant_city: string
  date_from: string
  date_to: string
  rent: string
  price_mode: PriceMode
  vat_rate: string
  fees: { name: string; price: string; vat_rate: string }[]
  due_day: string
  deposit: string
  deposit_received_on: string
  deposit_returned: string
  deposit_returned_on: string
  notes: string
}
export const EMPTY_TENANCY: TenancyForm = {
  premises_id: '',
  tenant_name: '',
  tenant_phone: '',
  tenant_email: '',
  tenant_nip: '',
  tenant_address: '',
  tenant_postal_code: '',
  tenant_city: '',
  date_from: '',
  date_to: '',
  rent: '',
  price_mode: 'net',
  vat_rate: DEFAULT_VAT_RATE,
  fees: [],
  due_day: '10',
  deposit: '',
  deposit_received_on: '',
  deposit_returned: '',
  deposit_returned_on: '',
  notes: '',
}
export function tenancyForm(t: Tenancy): TenancyForm {
  return {
    ...(Object.fromEntries(
      Object.keys(EMPTY_TENANCY).map(k => [k, t[k as keyof Tenancy] ?? '']),
    ) as unknown as TenancyForm),
    rent: dec(t.rent),
    deposit: dec(t.deposit),
    deposit_returned: dec(t.deposit_returned),
    due_day: String(t.due_day),
    fees: t.fees.map(f => ({ ...f, price: dec(f.price) })),
  }
}

export function TenancyFields({
  value,
  onChange,
  premises,
}: {
  value: TenancyForm
  onChange: (v: TenancyForm) => void
  premises: Premises[]
}) {
  const set = (p: Partial<TenancyForm>) => onChange({ ...value, ...p })
  const input = (k: Exclude<keyof TenancyForm, 'fees' | 'price_mode'>, label: string, type?: string) => (
    <div className="space-y-1">
      <Label htmlFor={`nj-${k}`}>{label}</Label>
      <Input id={`nj-${k}`} type={type} value={value[k]} onChange={e => set({ [k]: e.target.value })} />
    </div>
  )
  const fee = (i: number, p: Partial<TenancyForm['fees'][number]>) =>
    set({ fees: value.fees.map((f, x) => (x === i ? { ...f, ...p } : f)) })
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor="nj-premises_id">Lokal</Label>
          <select
            id="nj-premises_id"
            className={selectCls}
            value={value.premises_id}
            onChange={e => set({ premises_id: e.target.value })}
          >
            <option value="">wybierz</option>
            {premises
              .filter(p => p.active || p.id === value.premises_id)
              .map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </div>
        {input('date_from', 'Najem od', 'date')}
        {input('date_to', 'Najem do (puste = bezterminowo)', 'date')}
        {input('due_day', 'Płatność do dnia miesiąca')}
        {input('rent', 'Czynsz za miesiąc')}
        <div className="space-y-1">
          <Label htmlFor="nj-price_mode">Kwoty</Label>
          <select
            id="nj-price_mode"
            className={selectCls}
            value={value.price_mode}
            onChange={e => set({ price_mode: e.target.value as PriceMode })}
          >
            <option value="net">netto</option>
            <option value="gross">brutto</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="nj-vat">Stawka VAT czynszu</Label>
          <VatSelect id="nj-vat" value={value.vat_rate} onChange={vat_rate => set({ vat_rate })} />
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Оренда нежитлового приміщення платником ПДВ оподатковується за ставкою 20%. Якщо ви не платник ПДВ, виберіть
        «без ПДВ».
      </p>

      <div className="space-y-2">
        <p className="text-sm font-medium">Stałe opłaty co miesiąc (np. eksploatacja, zaliczka na wodę)</p>
        {value.fees.map((f, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_9rem_6rem_auto]">
            <Input aria-label="Nazwa opłaty" value={f.name} onChange={e => fee(i, { name: e.target.value })} />
            <Input
              aria-label="Kwota opłaty"
              inputMode="decimal"
              value={f.price}
              onChange={e => fee(i, { price: e.target.value })}
            />
            <VatSelect value={f.vat_rate} onChange={vat_rate => fee(i, { vat_rate })} />
            <Button
              type="button"
              variant="ghost"
              aria-label={`Usuń opłatę ${f.name}`}
              onClick={() => set({ fees: value.fees.filter((_, x) => x !== i) })}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => set({ fees: [...value.fees, { name: '', price: '', vat_rate: value.vat_rate }] })}
        >
          <Plus className="mr-1.5 h-4 w-4" /> Dodaj stałą opłatę
        </Button>
      </div>

      <p className="text-sm font-medium">Najemca</p>
      <div className="grid gap-3 sm:grid-cols-4">
        {input('tenant_name', 'Imię i nazwisko albo firma')}
        {input('tenant_phone', 'Telefon')}
        {input('tenant_email', 'E-mail')}
        {input('tenant_nip', 'NIP (gdy faktura na firmę)')}
        {input('tenant_address', 'Ulica i numer')}
        {input('tenant_postal_code', 'Kod pocztowy')}
        {input('tenant_city', 'Miejscowość')}
      </div>
      <p className="text-sm font-medium">Kaucja</p>
      <div className="grid gap-3 sm:grid-cols-4">
        {input('deposit', 'Kwota kaucji')}
        {input('deposit_received_on', 'Wpłacona dnia', 'date')}
        {input('deposit_returned', 'Oddana kwota')}
        {input('deposit_returned_on', 'Oddana dnia', 'date')}
      </div>
      <div className="space-y-1">
        <Label htmlFor="nj-notes">Notatki</Label>
        <Textarea id="nj-notes" rows={2} value={value.notes} onChange={e => set({ notes: e.target.value })} />
      </div>
    </div>
  )
}

/* ---------- pozycje miesiąca ---------- */

export interface LineForm {
  kind: LineKind
  name: string
  unit: string
  qty: string
  price: string
  vat_rate: string
  metered: boolean
  meter_from: string
  meter_to: string
}
export const lineForms = (lines: MonthLine[]): LineForm[] =>
  lines.map(l => ({
    ...l,
    qty: dec(l.qty),
    price: dec(l.price),
    metered: l.meter_from !== null || l.meter_to !== null,
    meter_from: dec(l.meter_from),
    meter_to: dec(l.meter_to),
  }))
/** Formularz → pozycje: ilość z licznika liczy się sama, a bez odczytu „do” zostaje pusta. */
export const formLines = (lines: LineForm[]): MonthLine[] =>
  lines.map(({ metered, ...l }) => {
    const from = metered ? num(l.meter_from) : null
    const to = metered ? num(l.meter_to) : null
    return {
      ...l,
      meter_from: from,
      meter_to: to,
      qty: metered ? (meterUsage(from, to) ?? null) : num(l.qty),
      price: num(l.price) ?? 0,
    }
  })

export function MonthLines({
  value,
  onChange,
  mode,
}: {
  value: LineForm[]
  onChange: (v: LineForm[]) => void
  mode: PriceMode
}) {
  const { activeCompany } = useApp()
  const set = (i: number, p: Partial<LineForm>) => onChange(value.map((l, x) => (x === i ? { ...l, ...p } : l)))
  const parsed = formLines(value)
  const totals = monthTotals(parsed, mode)
  const cell = (i: number, k: 'qty' | 'price' | 'meter_from' | 'meter_to' | 'name', label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`nl-${k}-${i}`}>{label}</Label>
      <Input
        id={`nl-${k}-${i}`}
        inputMode={k === 'name' ? undefined : 'decimal'}
        value={value[i][k]}
        onChange={e => set(i, { [k]: e.target.value })}
      />
    </div>
  )
  function add(kind: LineKind, metered: boolean) {
    const m = MEDIA.find(x => x.kind === kind)!
    onChange([
      ...value,
      {
        kind,
        name: LINE_KIND_LABEL[kind],
        unit: metered ? m.unit : 'usł.',
        qty: metered ? '' : '1',
        price: '',
        vat_rate: firmVat(activeCompany?.vat_payer, mediaVat(kind, value)),
        metered,
        meter_from: '',
        meter_to: '',
      },
    ])
  }
  return (
    <div className="space-y-3">
      {value.map((l, i) => (
        <div
          key={i}
          className="grid items-end gap-2 rounded-md border p-2 sm:grid-cols-[1fr_6rem_6rem_7rem_5rem_7rem_auto]"
        >
          {cell(i, 'name', 'Pozycja')}
          {l.metered ? (
            <>
              {cell(i, 'meter_from', 'Licznik od')}
              {cell(i, 'meter_to', 'Licznik do')}
            </>
          ) : (
            <div className="sm:col-span-2">{cell(i, 'qty', 'Ilość')}</div>
          )}
          {cell(i, 'price', l.unit === 'mies.' || l.unit === 'usł.' ? 'Kwota' : `Cena za ${l.unit}`)}
          <VatSelect value={l.vat_rate} onChange={vat_rate => set(i, { vat_rate })} />
          <p className="pb-2 text-right text-sm tabular-nums">
            {parsed[i].qty === null ? 'brak odczytu' : fmtMoney(lineValue(parsed[i]))}
            {l.metered && parsed[i].qty !== null && (
              <span className="block text-xs text-muted-foreground">
                {dec(parsed[i].qty)} {l.unit}
              </span>
            )}
          </p>
          <Button
            type="button"
            variant="ghost"
            aria-label={`Usuń pozycję ${l.name}`}
            onClick={() => onChange(value.filter((_, x) => x !== i))}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Dodaj media"
          className="h-9 max-w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
          value=""
          onChange={e => {
            const [kind, how] = e.target.value.split(':')
            if (kind) add(kind as LineKind, how === 'licznik')
          }}
        >
          <option value="">Dodaj media</option>
          {MEDIA.filter(m => m.unit !== 'usł.').map(m => (
            <option key={m.kind} value={`${m.kind}:licznik`}>
              {LINE_KIND_LABEL[m.kind]} z licznika
            </option>
          ))}
          {MEDIA.map(m => (
            <option key={`${m.kind}-kwota`} value={`${m.kind}:kwota`}>
              {LINE_KIND_LABEL[m.kind]}: kwota
            </option>
          ))}
        </select>
        <p className="ml-auto text-sm">
          Razem: <strong>{fmtMoney(totals.gross)}</strong> brutto ({fmtMoney(totals.net)} netto)
        </p>
      </div>
    </div>
  )
}
