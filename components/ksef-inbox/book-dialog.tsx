'use client'

import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { KPIR_CATEGORIES, type BookingType, type InboxInvoice } from '@/lib/ksef/inbox-types'
import { monthLabelPl, ruleBookingDate } from '@/lib/ksef/booking-month'

type BookInvoice = Pick<InboxInvoice, 'id' | 'subject_type' | 'issue_date' | 'acquisition_date' | 'invoice_number'>

const fakturyWord = (n: number) => (n === 1 ? 'faktura' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'faktury' : 'faktur')
const plDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`

export function BookDialog({
  open,
  onOpenChange,
  defaultType,
  invoices,
  rule,
  skipped = 0,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  defaultType: Exclude<BookingType, 'none'>
  /** Faktury do zaksięgowania (do podglądu, do którego miesiąca trafią) */
  invoices: BookInvoice[]
  /** Reguła „Miesiąc kosztu” firmy */
  rule: string | null | undefined
  /** Zaznaczone, ale już zaksięgowane – pomijamy je */
  skipped?: number
  onConfirm: (b: { type: 'cost' | 'revenue'; kpir_category: string; booking_date?: string }) => Promise<void>
}) {
  const [type, setType] = useState<'cost' | 'revenue'>(defaultType)
  const [category, setCategory] = useState('')
  const [date, setDate] = useState('')
  const [saving, setSaving] = useState(false)
  const [ownDate, setOwnDate] = useState(false)
  const count = invoices.length

  useEffect(() => {
    if (open) {
      setType(defaultType)
      setCategory(defaultType === 'revenue' ? 'sales' : 'other_expenses')
      setDate('')
      setOwnDate(false)
    }
  }, [open, defaultType])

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{count > 1 ? `Zaksięguj zaznaczone (${count})` : 'Zaksięguj fakturę'}</DialogTitle>
          <DialogDescription>
            {count > 1 ? 'Faktury z KSeF trafią' : 'Faktura z KSeF trafi'} do ewidencji jako koszt albo przychód.
            {skipped > 0 && ` Pominiemy ${skipped} już ${skipped === 1 ? 'zaksięgowaną' : 'zaksięgowane'} (miesiąc zmienisz przez „Przenieś do miesiąca”).`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(['cost', 'revenue'] as const).map(t => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setType(t)
                  setCategory(t === 'revenue' ? 'sales' : 'other_expenses')
                }}
                className={`rounded-md border px-3 py-2 text-sm transition ${
                  type === t ? 'border-primary bg-primary/5 font-medium' : 'text-muted-foreground hover:border-primary/40 hover:bg-hover hover:text-foreground'
                }`}
              >
                {t === 'cost' ? 'Koszt' : 'Przychód'}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <Label>Kategoria KPiR</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger>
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
            {selected?.vatDeduction && (
              <p className="text-xs text-muted-foreground">Odliczenie VAT: {selected.vatDeduction}%</p>
            )}
          </div>

          <div className="space-y-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
            {typed ? (
              <p>
                Trafi do: <span className="font-semibold">{monthLabelPl(typed)}</span>
                {count > 1 && ` (wszystkie ${count})`}
              </p>
            ) : single ? (
              <p>
                Trafi do: <span className="font-semibold">{monthLabelPl(ruleDates[0])}</span>
                {ruleDates[0] && <span className="text-muted-foreground"> · {ruleWhy} {plDate(ruleDates[0])}</span>}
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
                Uwaga: {movedByDate === 1 && count === 1 ? 'faktura' : `${movedByDate} ${fakturyWord(movedByDate)}`} z innego miesiąca{' '}
                {movedByDate === 1 ? 'trafi' : 'trafią'} do miesiąca: {monthLabelPl(typed)}. Zostaw datę pustą, żeby księgować wg reguły.
              </p>
            )}
            {!typed && (
              <p className="text-xs text-muted-foreground">
                Bez wpisywania daty: sprzedaż wg daty wystawienia, zakupy wg reguły „Miesiąc kosztu” ({rule === 'receipt' ? 'data otrzymania' : 'data wystawienia'}).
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

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button
            disabled={!category || saving || count === 0}
            onClick={async () => {
              setSaving(true)
              await onConfirm({ type, kpir_category: category, booking_date: typed || undefined })
              setSaving(false)
              onOpenChange(false)
            }}
          >
            {saving ? 'Zapisuję…' : count > 1 ? `Zaksięguj ${count} ${fakturyWord(count)}` : 'Zaksięguj'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
