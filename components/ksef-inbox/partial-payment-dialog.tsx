'use client'

import { APP_LOCALE } from '@/lib/country'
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
import { parseAmount, partialPayment, remaining, type PartialResult } from '@/lib/ksef/partial-payment'

export interface PartialPaymentTarget {
  id: string
  invoice_number: string | null
  gross_amount: number
  currency: string | null
  paid_amount?: number | null
}

const fmt = (n: number, c: string | null) =>
  new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + ' ' + (c || 'UAH')

/** „Zapłacono częściowo…”: ile już zapłacono za fakturę. Pełna kwota = zapłacona, 0 = niezapłacona. */
export function PartialPaymentDialog({
  invoice,
  onOpenChange,
  onConfirm,
}: {
  invoice: PartialPaymentTarget | null
  onOpenChange: (open: boolean) => void
  onConfirm: (invoice: PartialPaymentTarget, result: PartialResult) => Promise<void>
}) {
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (invoice) setText(invoice.paid_amount ? String(invoice.paid_amount).replace('.', ',') : '')
  }, [invoice])

  const gross = Number(invoice?.gross_amount) || 0
  const amount = parseAmount(text)
  const result = amount === null ? null : partialPayment(amount, gross)

  return (
    <Dialog open={!!invoice} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Zapłacono częściowo</DialogTitle>
          <DialogDescription>
            Faktura {invoice?.invoice_number ?? ''} na {fmt(gross, invoice?.currency ?? null)}. Wpisz, ile już zapłacono
            – reszta zostanie jako kwota do zapłaty.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="partial-amount">Zapłacona kwota ({invoice?.currency || 'UAH'})</Label>
          <Input
            id="partial-amount"
            inputMode="decimal"
            autoFocus
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder="0,00"
          />
          <p className="text-xs text-muted-foreground">
            {amount === null
              ? 'Wpisz kwotę, np. 1500,00'
              : result?.payment_status === 'paid'
                ? 'To cała kwota – faktura będzie oznaczona jako zapłacona.'
                : result?.payment_status === 'unpaid'
                  ? 'Kwota 0 – faktura będzie oznaczona jako niezapłacona.'
                  : `Zostanie do zapłaty: ${fmt(remaining(gross, amount), invoice?.currency ?? null)}`}
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button
            disabled={!result || saving}
            onClick={async () => {
              if (!invoice || !result) return
              setSaving(true)
              try {
                await onConfirm(invoice, result)
                onOpenChange(false)
              } catch {
                // błąd pokazał już zapis (toast) – okno zostaje otwarte
              } finally {
                setSaving(false)
              }
            }}
          >
            {saving ? 'Zapisuję…' : 'Zapisz'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
