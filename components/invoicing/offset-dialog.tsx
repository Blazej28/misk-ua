'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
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
import { PAID_TEXTS as T } from '@/lib/invoicing/paid-status-texts'
import { parseOffset, type OffsetInput } from '@/lib/invoicing/offset'

export interface OffsetTarget {
  number: string | null
  currency: string | null
  /** Ile zostało do rozliczenia */
  remaining: number
}

const LOCALE = T.locale
const DEFAULT_CURRENCY = T.currency
const fmt = (n: number, c: string | null) =>
  new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) +
  ' ' +
  (c || DEFAULT_CURRENCY)
const today = () => new Date().toLocaleDateString('sv-SE')

/**
 * „Rozliczona kompensatą / potrąceniem…” z menu znaczka płatności (sprzedaż i zakupy):
 * kwota (domyślnie całość), data i opcjonalnie faktura przeciwstawna / nota kompensacyjna.
 */
export function OffsetDialog({
  target,
  onOpenChange,
  onConfirm,
}: {
  target: OffsetTarget | null
  onOpenChange: (open: boolean) => void
  onConfirm: (input: OffsetInput) => Promise<void>
}) {
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today())
  const [doc, setDoc] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!target) return
    setAmount(target.remaining > 0 ? target.remaining.toFixed(2).replace('.', ',') : '')
    setDate(today())
    setDoc('')
  }, [target])

  const remaining = target?.remaining ?? 0
  const parsed = parseOffset({ amount, date, doc }, remaining)
  const error =
    parsed === 'amount'
      ? T.offsetBadAmount
      : parsed === 'too_much'
        ? T.offsetTooMuch
        : parsed === 'date'
          ? T.offsetBadDate
          : null
  const ok = typeof parsed === 'object'
  const left = ok ? Math.max(0, Math.round((remaining - parsed.amount) * 100) / 100) : remaining

  return (
    <Dialog open={!!target} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{T.offsetTitle}</DialogTitle>
          <DialogDescription>
            {T.offsetIntro(target?.number ?? '', fmt(remaining, target?.currency ?? null))}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="offset-amount">
              {T.offsetAmount} ({target?.currency || DEFAULT_CURRENCY})
            </Label>
            <Input
              id="offset-amount"
              inputMode="decimal"
              autoFocus
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder="0,00"
            />
            <p className={`text-xs ${error && amount ? 'text-destructive' : 'text-muted-foreground'}`}>
              {error && amount
                ? error
                : ok
                  ? left <= 0.005
                    ? T.offsetAll
                    : T.offsetLeft(fmt(left, target?.currency ?? null))
                  : ''}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="offset-date">{T.offsetDate}</Label>
            <Input id="offset-date" type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="offset-doc">{T.offsetDoc}</Label>
            <Input
              id="offset-doc"
              value={doc}
              maxLength={200}
              onChange={e => setDoc(e.target.value)}
              placeholder={T.offsetDocPlaceholder}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {T.cancel}
          </Button>
          <Button
            disabled={!ok || saving}
            onClick={async () => {
              if (!ok) return
              setSaving(true)
              try {
                await onConfirm(parsed)
                onOpenChange(false)
              } catch {
                // błąd pokazał już zapis (toast) – okno zostaje otwarte
              } finally {
                setSaving(false)
              }
            }}
          >
            {saving ? T.saving : T.offsetSave}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
