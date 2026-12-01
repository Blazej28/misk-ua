'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { InboxInvoice } from '@/lib/ksef/inbox-types'

/** Przeniesienie zaksięgowanej faktury do innego miesiąca księgowego (KPiR i rejestr VAT). */
export function MoveMonthDialog({
  invoice,
  onOpenChange,
  onConfirm,
}: {
  invoice: InboxInvoice | null
  onOpenChange: (open: boolean) => void
  onConfirm: (month: string) => Promise<void>
}) {
  const [month, setMonth] = useState('')
  const [saving, setSaving] = useState(false)
  const current = (invoice?.booking_date ?? invoice?.issue_date ?? '').slice(0, 7)

  useEffect(() => {
    if (invoice) setMonth(current)
  }, [invoice, current])

  return (
    <Dialog open={!!invoice} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Przenieś do innego miesiąca</DialogTitle>
          <DialogDescription>
            Faktura {invoice?.invoice_number} będzie liczona w KPiR i rejestrze VAT w wybranym miesiącu. Jeśli któryś z
            miesięcy jest zamknięty, zmiana pojawi się w „Zmianach po zamknięciu”.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="move-month">Miesiąc księgowy</Label>
          <Input id="move-month" type="month" value={month} onChange={e => setMonth(e.target.value)} />
          <p className="text-xs text-muted-foreground">
            Data wystawienia: {invoice?.issue_date ?? '—'}
            {invoice?.acquisition_date ? ` · otrzymana w KSeF: ${String(invoice.acquisition_date).slice(0, 10)}` : ''}
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button
            disabled={!/^\d{4}-\d{2}$/.test(month) || month === current || saving}
            onClick={async () => {
              setSaving(true)
              await onConfirm(month)
              setSaving(false)
              onOpenChange(false)
            }}
          >
            {saving ? 'Zapisuję…' : 'Przenieś'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
