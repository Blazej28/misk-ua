'use client'

import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { KPIR_CATEGORIES, type BookingType, type InboxInvoice } from '@/lib/ksef/inbox-types'
import { monthLabelPl, ruleBookingDate } from '@/lib/ksef/booking-month'
import { hintForInvoices, type BookingHint } from '@/lib/ksef/booking-hints'
import { APP_LOCALE, CURRENCY_SYMBOL, HOME_CURRENCY } from '@/lib/country'
import type { CarPart } from '@/lib/vehicles/car-split'
import { CarPartsList, CarSplitEditor, dropEmpty, splitReady, startSplit } from './car-split-editor'
import { FUEL_NOTE_TEXT, fuelKindsText, fuelReason, vehicleName, type FuelResponse } from './fuel-notes'
import { fuelNotes, type FuelCategory } from '@/lib/vehicles/fuel-month'
import { defaultBookingAccount, VAT_DEDUCTION_OPTIONS, type BookingAccount } from '@/lib/gl/booking-accounts'

/** Konta do wyboru przy pełnej księgowości (GET /api/ksef/inbox/booking-accounts) */
interface BookingAccounts {
  pelna: boolean
  chart: 'company' | 'default' | 'none'
  cost: BookingAccount[]
  revenue: BookingAccount[]
}

export interface BookChoice {
  type: 'cost' | 'revenue'
  /** Kategoria KPiR (KPiR i ryczałt); przy pełnej księgowości wylicza ją serwer z konta */
  kpir_category?: string
  booking_date?: string
  /** Konto z planu kont (pełna księgowość) */
  gl_account?: string
  /** Odliczenie VAT przy koncie; brak = automatycznie (auta i paliwo wg rodzaju auta, pozostałe 100%) */
  vat_deduction?: '100' | '50' | '0'
  /** Podział zakupu na auta i resztę (lib/vehicles/car-split.ts) */
  car_split?: CarPart[]
}

const AUTO_VAT = 'auto'

type BookInvoice = Pick<InboxInvoice, 'id' | 'subject_type' | 'issue_date' | 'acquisition_date' | 'invoice_number'> &
  Partial<
    Pick<
      InboxInvoice,
      | 'seller_nip'
      | 'seller_name'
      | 'buyer_nip'
      | 'buyer_name'
      | 'net_amount'
      | 'vat_amount'
      | 'gross_amount'
      | 'currency'
    >
  >

type PreviewLine = { name: string | null; quantity: number | null; unit: string | null; net_amount: number | null }

const money = (n: number | null | undefined, cur?: string | null) =>
  n == null
    ? '—'
    : `${Number(n).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur && cur !== HOME_CURRENCY ? cur : CURRENCY_SYMBOL}`

/** Podgląd faktury obok formularza: kontrahent, kwoty i pozycje (zakup – z XML z KSeF). */
function BookPreview({ inv }: { inv: BookInvoice }) {
  const [lines, setLines] = useState<PreviewLine[] | null>(null)
  const purchase = inv.subject_type !== 'Subject1'
  useEffect(() => {
    setLines(null)
    if (!purchase) return
    let cancelled = false
    fetch(`/api/ksef/inbox/${encodeURIComponent(inv.id)}/lines`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => !cancelled && setLines(Array.isArray(d?.lines) ? d.lines : []))
      .catch(() => !cancelled && setLines([]))
    return () => {
      cancelled = true
    }
  }, [inv.id, purchase])
  const who = purchase ? inv.seller_name : inv.buyer_name
  const nip = purchase ? inv.seller_nip : inv.buyer_nip
  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-3 text-sm" data-book-preview>
      <div>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{purchase ? 'Sprzedawca' : 'Nabywca'}</p>
        <p className="font-semibold leading-snug">{who || '—'}</p>
        {nip && <p className="text-xs text-muted-foreground">NIP {nip}</p>}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <span className="text-muted-foreground">Numer</span>
        <span className="truncate font-medium" title={inv.invoice_number}>
          {inv.invoice_number}
        </span>
        <span className="text-muted-foreground">Data wystawienia</span>
        <span>{inv.issue_date ? plDate(inv.issue_date) : '—'}</span>
        <span className="text-muted-foreground">Netto</span>
        <span className="tabular-nums">{money(inv.net_amount, inv.currency)}</span>
        <span className="text-muted-foreground">VAT</span>
        <span className="tabular-nums">{money(inv.vat_amount, inv.currency)}</span>
        <span className="text-muted-foreground">Brutto</span>
        <span className="font-semibold tabular-nums">{money(inv.gross_amount, inv.currency)}</span>
      </div>
      {purchase && (
        <div>
          <p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Pozycje</p>
          {lines === null ? (
            <p className="text-xs text-muted-foreground">Wczytuję pozycje…</p>
          ) : lines.length === 0 ? (
            <p className="text-xs text-muted-foreground">Brak pozycji do pokazania.</p>
          ) : (
            <ul className="max-h-40 space-y-0.5 overflow-y-auto text-xs">
              {lines.slice(0, 12).map((l, i) => (
                <li key={i} className="flex gap-2">
                  <span className="min-w-0 flex-1 truncate" title={l.name ?? ''}>
                    {l.name || '—'}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {money(l.net_amount, inv.currency)}
                  </span>
                </li>
              ))}
              {lines.length > 12 && <li className="text-muted-foreground">i jeszcze {lines.length - 12}…</li>}
            </ul>
          )}
        </div>
      )}
      <a
        href={`/ksef/${inv.id}`}
        target="_blank"
        rel="noreferrer"
        className="inline-block text-xs text-primary hover:underline"
      >
        Otwórz pełny podgląd faktury ↗
      </a>
    </div>
  )
}

const fakturyWord = (n: number) =>
  n === 1 ? 'faktura' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'faktury' : 'faktur'
const plDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`

export function BookDialog({
  open,
  onOpenChange,
  defaultType,
  invoices,
  rule,
  skipped = 0,
  onConfirm,
  onConfirmNext,
  remaining = 0,
  companyId,
}: {
  /** „Zaksięguj i następna”: zapisuje i od razu otwiera kolejną niezaksięgowaną fakturę z listy */
  onConfirmNext?: (b: BookChoice) => Promise<void>
  /** ile niezaksięgowanych faktur zostaje na liście po tej */
  remaining?: number
  /** Firma – do sprawdzenia formy ewidencji (KPiR albo księgi rachunkowe) i planu kont */
  companyId?: string | null
  open: boolean
  onOpenChange: (v: boolean) => void
  defaultType: Exclude<BookingType, 'none'>
  /** Faktury do zaksięgowania (do podglądu, do którego miesiąca trafią) */
  invoices: BookInvoice[]
  /** Reguła „Miesiąc kosztu” firmy */
  rule: string | null | undefined
  /** Zaznaczone, ale już zaksięgowane – pomijamy je */
  skipped?: number
  onConfirm: (b: BookChoice) => Promise<void>
}) {
  const [type, setType] = useState<'cost' | 'revenue'>(defaultType)
  const [category, setCategory] = useState('')
  const [date, setDate] = useState('')
  const [saving, setSaving] = useState(false)
  const [ownDate, setOwnDate] = useState(false)
  const [books, setBooks] = useState<BookingAccounts | null>(null)
  const [account, setAccount] = useState('')
  const [vatDed, setVatDed] = useState<string>(AUTO_VAT)
  const count = invoices.length
  const pelna = !!books?.pelna
  // Pamięć dostawcy (KPiR i ryczałt): kategoria z ostatniej zaksięgowanej faktury od tego NIP-u
  const [hint, setHint] = useState<{ kpir_category: string; known: number; total: number; mixed?: true } | null>(null)
  const [categoryTouched, setCategoryTouched] = useState(false)
  // Faktura za paliwo: rodzaj, auto i odliczenie VAT 50% / 100% (jedna faktura zakupu)
  const [fuel, setFuel] = useState<FuelResponse | null>(null)
  const [split, setSplit] = useState<CarPart[] | null>(null)
  const [editSplit, setEditSplit] = useState(false)

  useEffect(() => {
    if (open) {
      setType(defaultType)
      setCategory(defaultType === 'revenue' ? 'sales' : 'other_expenses')
      setDate('')
      setOwnDate(false)
      setVatDed(AUTO_VAT)
      setHint(null)
      setCategoryTouched(false)
    }
  }, [open, defaultType])

  const sellerKey = invoices.map(i => i.seller_nip ?? '').join(',')
  // „Zaksięguj i następna”: okno zostaje otwarte, więc przy kolejnej fakturze zaczynamy od nowa
  const idsKey = invoices.map(i => i.id).join(',')
  useEffect(() => {
    if (!open) return
    setCategory(defaultType === 'revenue' ? 'sales' : 'other_expenses')
    setDate('')
    setOwnDate(false)
    setHint(null)
    setCategoryTouched(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey])
  useEffect(() => {
    if (!open || !companyId || defaultType !== 'cost') return
    const nips = [...new Set(sellerKey.split(',').filter(Boolean))]
    if (!nips.length) return
    let cancelled = false
    fetch(
      `/api/ksef/inbox/booking-hints?company_id=${encodeURIComponent(companyId)}&nips=${encodeURIComponent(nips.join(','))}`,
    )
      .then(r => (r.ok ? r.json() : null))
      .then((d: { hints?: Record<string, BookingHint> } | null) => {
        if (cancelled || !d?.hints) return
        const h = hintForInvoices(sellerKey.split(','), d.hints)
        if (!h || !KPIR_CATEGORIES.some(c => c.key === h.kpir_category && c.type === 'cost')) return
        setHint(h)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [open, companyId, defaultType, sellerKey])

  const fuelId = open && defaultType === 'cost' && count === 1 ? invoices[0].id : null
  useEffect(() => {
    setFuel(null)
    setSplit(null)
    setEditSplit(false)
    if (!fuelId || !companyId) return
    let cancelled = false
    fetch(`/api/ksef/inbox/fuel?company_id=${encodeURIComponent(companyId)}&id=${encodeURIComponent(fuelId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then((d: FuelResponse | null) => {
        if (cancelled) return
        setFuel(d?.invoices?.length ? d : null)
        setSplit(d?.invoices?.[0] ? (d.invoices[0].split ?? d.invoices[0].proposal?.parts ?? null) : null)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [fuelId, companyId])
  const fuelInv = fuel?.invoices[0] ?? null
  const fuelCar = fuel?.vehicles.find(v => v.id === fuelInv?.vehicle_id) ?? null
  // Znane auto jest ważniejsze niż historia dostawcy; bez auta historia, ale tylko jednolita (np. zawsze 100%).
  // Raz 50%, raz 100% u tego samego dostawcy to różne auta, więc ostrożnie 50%
  const historyCar =
    hint && !hint.mixed && ['car_mixed', 'car_business', 'no_vat_deduction'].includes(hint.kpir_category)
  const fuelCategory: FuelCategory | null = !fuelInv
    ? null
    : !fuelCar && historyCar
      ? (hint.kpir_category as FuelCategory)
      : fuelInv.suggested
  const suggested = fuelCategory ?? hint?.kpir_category ?? null

  // Podpowiedź ustawia kategorię, dopóki księgowa sama jej nie zmieni
  useEffect(() => {
    if (suggested && !categoryTouched && type === 'cost') setCategory(suggested)
  }, [suggested, categoryTouched, type])

  // Pełna księgowość (spółka z o.o., JDG na księgach): konto z planu kont zamiast kategorii KPiR
  useEffect(() => {
    if (!open || !companyId) return
    let cancelled = false
    fetch(`/api/ksef/inbox/booking-accounts?company_id=${encodeURIComponent(companyId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then((d: BookingAccounts | null) => {
        if (cancelled) return
        setBooks(d)
        if (d?.pelna) setAccount(defaultBookingAccount(defaultType === 'revenue' ? d.revenue : d.cost, defaultType))
      })
      .catch(() => !cancelled && setBooks(null))
    return () => {
      cancelled = true
    }
  }, [open, companyId, defaultType])

  const accountOptions = pelna ? (type === 'revenue' ? books!.revenue : books!.cost) : []

  const options = KPIR_CATEGORIES.filter(c => c.type === type)
  const selected = KPIR_CATEGORIES.find(c => c.key === category)

  // Do którego miesiąca trafi każda faktura (puste pole daty = reguła; wpisana data = ta data dla wszystkich)
  const ruleDates = invoices.map(i => ruleBookingDate(i, rule))
  const byMonth = new Map<string, number>()
  for (const d of ruleDates) {
    const m = d ? d.slice(0, 7) : ''
    byMonth.set(m, (byMonth.get(m) ?? 0) + 1)
  }
  const ruleMonths = [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b))
  const typed = ownDate && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
  const movedByDate = typed ? ruleDates.filter(d => d && d.slice(0, 7) !== typed.slice(0, 7)).length : 0
  const single = count === 1 ? invoices[0] : null
  const ruleWhy = single
    ? single.subject_type === 'Subject1'
      ? 'data wystawienia'
      : rule === 'receipt'
        ? 'data otrzymania w KSeF'
        : 'data wystawienia'
    : null

  const cars = type === 'cost' && fuelInv ? split : null
  const canSave =
    !(pelna ? !account : !category && !cars) &&
    !saving &&
    count > 0 &&
    (!cars || !fuelInv || splitReady(fuelInv, dropEmpty(cars)))
  const choice = (): BookChoice =>
    pelna
      ? {
          type,
          gl_account: account,
          booking_date: typed || undefined,
          ...(cars ? { car_split: dropEmpty(cars) } : {}),
          ...(type === 'cost' && !cars && vatDed !== AUTO_VAT ? { vat_deduction: vatDed as '100' | '50' | '0' } : {}),
        }
      : cars
        ? { type, car_split: dropEmpty(cars), booking_date: typed || undefined }
        : { type, kpir_category: category, booking_date: typed || undefined }
  const submit = async (next: boolean) => {
    if (!canSave) return
    setSaving(true)
    try {
      if (next && onConfirmNext) await onConfirmNext(choice())
      else {
        await onConfirm(choice())
        onOpenChange(false)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={`max-h-[95vh] overflow-y-auto ${single ? 'sm:max-w-3xl' : 'sm:max-w-md'}`}
        onKeyDown={e => {
          // Enter zapisuje (przy kolejnych fakturach – „Zaksięguj i następna”); nie w polu wyboru ani w przycisku
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          const t = e.target as HTMLElement
          if (t.closest('button, [role="combobox"], [role="option"], [role="listbox"], textarea')) return
          e.preventDefault()
          void submit(!!(single && onConfirmNext && remaining > 0))
        }}
      >
        <DialogHeader>
          <DialogTitle>{count > 1 ? `Zaksięguj zaznaczone (${count})` : 'Zaksięguj fakturę'}</DialogTitle>
          <DialogDescription>
            {count > 1 ? 'Faktury z KSeF trafią' : 'Faktura z KSeF trafi'}{' '}
            {pelna ? 'do ksiąg rachunkowych na wybrane konto.' : 'do ewidencji jako koszt albo przychód.'}
            {skipped > 0 &&
              ` Pominiemy ${skipped} już ${skipped === 1 ? 'zaksięgowaną' : 'zaksięgowane'} (miesiąc zmienisz przez „Przenieś do miesiąca”).`}
          </DialogDescription>
        </DialogHeader>

        <div className={single ? 'grid gap-5 md:grid-cols-2' : ''}>
          {single && <BookPreview inv={single} />}
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {(['cost', 'revenue'] as const).map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setType(t)
                    setCategory(t === 'revenue' ? 'sales' : 'other_expenses')
                    if (books?.pelna) setAccount(defaultBookingAccount(t === 'revenue' ? books.revenue : books.cost, t))
                  }}
                  className={`rounded-md border px-3 py-2 text-sm transition ${
                    type === t
                      ? 'border-primary bg-primary/5 font-medium'
                      : 'text-muted-foreground hover:border-primary/40 hover:bg-hover hover:text-foreground'
                  }`}
                >
                  {t === 'cost' ? 'Koszt' : 'Przychód'}
                </button>
              ))}
            </div>

            {fuelInv && fuelCategory && type === 'cost' && (
              <div
                className="space-y-1 rounded-md border border-sky-400/50 bg-sky-500/5 px-3 py-2 text-sm"
                data-fuel-hint
              >
                <p className="font-medium">
                  {fuelKindsText(fuelInv)}
                  {fuelCar && !cars && <span className="font-normal"> · {vehicleName(fuelCar)}</span>}
                </p>
                {cars ? (
                  <p className="text-xs">
                    Faktura zapisze się z podziałem. Kategorię i odliczenie VAT program bierze z części.
                  </p>
                ) : (
                  <p className="text-xs">
                    {!fuelCar && historyCar && !pelna
                      ? 'Nie znamy auta. Odliczenie VAT jak przy ostatniej fakturze od tego dostawcy.'
                      : fuelReason(fuelCar, fuelInv.suggested)}
                  </p>
                )}
                {fuelNotes(fuelInv, fuelCar, fuelInv.suggested, cars, fuel?.vehicles)
                  .filter(n => n !== 'booked_other' && n !== 'no_vehicle')
                  .map(n => (
                    <p key={n} className="text-xs text-amber-700 dark:text-amber-300">
                      {FUEL_NOTE_TEXT[n]}
                    </p>
                  ))}
                {split ? (
                  <>
                    {editSplit ? (
                      <CarSplitEditor
                        inv={fuelInv}
                        vehicles={fuel?.vehicles ?? []}
                        pit={!!fuel?.pit}
                        parts={split}
                        onChange={setSplit}
                      />
                    ) : (
                      <CarPartsList id={fuelInv.id} parts={split} />
                    )}
                    <Button type="button" variant="outline" size="sm" onClick={() => setEditSplit(e => !e)}>
                      {editSplit ? 'Gotowe' : 'Zmień podział'}
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setSplit(null)}>
                      Nie dziel
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSplit(startSplit(fuelInv, fuel?.vehicles ?? [], !!fuel?.pit))
                      setEditSplit(true)
                    }}
                  >
                    Podziel na auta
                  </Button>
                )}
              </div>
            )}

            {pelna ? (
              <div className="space-y-2">
                <Label>
                  {type === 'cost' ? 'Konto kosztów (koszty według rodzaju, zespół 4)' : 'Konto przychodów'}
                </Label>
                <Select value={account} onValueChange={setAccount}>
                  <SelectTrigger
                    aria-label={
                      type === 'cost' ? 'Konto kosztów (koszty według rodzaju, zespół 4)' : 'Konto przychodów'
                    }
                  >
                    <SelectValue placeholder="Wybierz konto" />
                  </SelectTrigger>
                  <SelectContent>
                    {accountOptions.map(a => (
                      <SelectItem key={a.number} value={a.number}>
                        <span className="tabular-nums">{a.number}</span> {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {type === 'cost' && !cars && (
                  <Select value={vatDed} onValueChange={setVatDed}>
                    <SelectTrigger aria-label="Odliczenie VAT">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={AUTO_VAT}>
                        VAT: automatycznie (auto i paliwo wg rodzaju auta, reszta 100%)
                      </SelectItem>
                      {VAT_DEDUCTION_OPTIONS.map(o => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <p className="text-xs text-muted-foreground">
                  Firma prowadzi księgi rachunkowe, więc zamiast kategorii KPiR wybierasz konto
                  {books?.chart === 'default'
                    ? ' ze wzorcowego planu kont (firma nie ma jeszcze własnego)'
                    : ' z planu kont firmy'}
                  . Dekret (Wn konto, Wn 221 VAT, Ma 202) powstanie w Pełna księgowość → „Dekretuj dokumenty z …”.
                </p>
              </div>
            ) : cars ? null : (
              <div className="space-y-2">
                <Label>Kategoria KPiR</Label>
                <Select
                  value={category}
                  onValueChange={v => {
                    setCategory(v)
                    setCategoryTouched(true)
                  }}
                >
                  <SelectTrigger aria-label="Kategoria KPiR">
                    <SelectValue placeholder="Wybierz kategorię" />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map(c => (
                      <SelectItem key={c.key} value={c.key}>
                        {c.label} {c.column !== '—' && <span className="text-muted-foreground">· kol. {c.column}</span>}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {hint &&
                  type === 'cost' &&
                  category === hint.kpir_category &&
                  (!fuelInv || (!fuelCar && historyCar)) && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                      {count > 1
                        ? `Podpowiedź z historii: tak księgowano ostatnio zakupy od ${hint.known === 1 ? 'tego dostawcy' : 'tych dostawców'}${hint.known < hint.total ? ` (${hint.known} z ${hint.total} faktur ma historię)` : ''}.`
                        : 'Podpowiedź z historii: tak księgowano ostatnio zakupy od tego dostawcy.'}
                    </p>
                  )}
                {fuelInv && type === 'cost' && ['other_expenses', 'purchase_side_costs'].includes(category) && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Przy paliwie program i tak zapisze kategorię auta z odliczeniem{' '}
                    {fuelInv.suggested === 'car_business' ? '100%' : '50%'} VAT. Inne odliczenie wybierz kategorią
                    „Pojazd…” albo „Koszt bez odliczenia VAT”.
                  </p>
                )}
                {selected?.vatDeduction && (
                  <p className="text-xs text-muted-foreground">Odliczenie VAT: {selected.vatDeduction}%</p>
                )}
              </div>
            )}

            <div className="space-y-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
              {typed ? (
                <p>
                  Trafi do: <span className="font-semibold">{monthLabelPl(typed)}</span>
                  {count > 1 && ` (wszystkie ${count})`}
                </p>
              ) : single ? (
                <p>
                  Trafi do: <span className="font-semibold">{monthLabelPl(ruleDates[0])}</span>
                  {ruleDates[0] && (
                    <span className="text-muted-foreground">
                      {' '}
                      · {ruleWhy} {plDate(ruleDates[0])}
                    </span>
                  )}
                </p>
              ) : (
                <div className="space-y-1">
                  <p>Każda faktura trafi do swojego miesiąca:</p>
                  <ul className="space-y-0.5">
                    {ruleMonths.map(([m, n]) => (
                      <li key={m}>
                        <span className="font-semibold">{m ? monthLabelPl(m) : 'bez daty'}</span> – {n} {fakturyWord(n)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {typed && movedByDate > 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  Uwaga: {movedByDate === 1 && count === 1 ? 'faktura' : `${movedByDate} ${fakturyWord(movedByDate)}`} z
                  innego miesiąca {movedByDate === 1 ? 'trafi' : 'trafią'} do miesiąca: {monthLabelPl(typed)}. Zostaw
                  datę pustą, żeby księgować wg reguły.
                </p>
              )}
              {!typed && (
                <p className="text-xs text-muted-foreground">
                  Bez wpisywania daty: sprzedaż wg daty wystawienia, zakupy wg reguły „Miesiąc kosztu” (
                  {rule === 'receipt' ? 'data otrzymania' : 'data wystawienia'}).
                </p>
              )}
            </div>

            {ownDate ? (
              <div className="space-y-2">
                <Label htmlFor="booking-date">Data księgowania{count > 1 ? ' (ta sama dla wszystkich)' : ''}</Label>
                <div className="flex gap-2">
                  <Input id="booking-date" type="date" value={date} onChange={e => setDate(e.target.value)} />
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setOwnDate(false)
                      setDate('')
                    }}
                  >
                    Wg reguły
                  </Button>
                </div>
              </div>
            ) : (
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => setOwnDate(true)}>
                {count > 1 ? 'Ustaw jedną datę księgowania dla wszystkich' : 'Ustaw inną datę księgowania'}
              </button>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          {single && onConfirmNext && remaining > 0 && (
            <Button variant="secondary" disabled={!canSave} onClick={() => submit(true)} title="Enter">
              {saving ? 'Zapisuję…' : `Zaksięguj i następna (zostało ${remaining})`}
            </Button>
          )}
          <Button
            disabled={!canSave}
            onClick={() => submit(false)}
            title={single && onConfirmNext && remaining > 0 ? undefined : 'Enter'}
          >
            {saving ? 'Zapisuję…' : count > 1 ? `Zaksięguj ${count} ${fakturyWord(count)}` : 'Zaksięguj'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
