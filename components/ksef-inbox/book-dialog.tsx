'use client'

import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { KPIR_CATEGORIES, type BookingType } from '@/lib/ksef/inbox-types'

export function BookDialog({
  open,
  onOpenChange,
  defaultType,
  count,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  defaultType: Exclude<BookingType, 'none'>
  count: number
  onConfirm: (b: { type: 'cost' | 'revenue'; kpir_category: string; booking_date?: string }) => Promise<void>
}) {
  const [type, setType] = useState<'cost' | 'revenue'>(defaultType)
  const [category, setCategory] = useState('')
  const [date, setDate] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setType(defaultType)
      setCategory(defaultType === 'revenue' ? 'sales' : 'other_expenses')
      setDate('')
    }
  }, [open, defaultType])

  const options = KPIR_CATEGORIES.filter(c => c.type === type)
  const selected = KPIR_CATEGORIES.find(c => c.key === category)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Zaksięguj {count > 1 ? `${count} faktury` : 'fakturę'}</DialogTitle>
          <DialogDescription>Faktura z KSeF trafi do ewidencji jako koszt albo przychód.</DialogDescription>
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

          <div className="space-y-2">
            <Label htmlFor="booking-date">Data księgowania</Label>
            <Input id="booking-date" type="date" value={date} onChange={e => setDate(e.target.value)} />
            <p className="text-xs text-muted-foreground">Puste pole = wg reguły „Miesiąc kosztu” (data wystawienia albo otrzymania). Sprzedaż: data wystawienia.</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button
            disabled={!category || saving}
            onClick={async () => {
              setSaving(true)
              await onConfirm({ type, kpir_category: category, booking_date: date || undefined })
              setSaving(false)
              onOpenChange(false)
            }}
          >
            {saving ? 'Zapisuję…' : 'Zaksięguj'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
