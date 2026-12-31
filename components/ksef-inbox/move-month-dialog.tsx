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
import type { InboxInvoice } from '@/lib/ksef/inbox-types'
import { monthLabelPl } from '@/lib/ksef/booking-month'

const monthOf = (i: InboxInvoice) => (i.booking_date ?? i.issue_date ?? '').slice(0, 7)

/** Przeniesienie zaksięgowanych faktur (jednej albo kilku zaznaczonych) do innego miesiąca księgowego (KPiR i rejestr VAT). */
export function MoveMonthDialog({
  invoices,
  onOpenChange,
  onConfirm,
}: {
  invoices: InboxInvoice[] | null
  onOpenChange: (open: boolean) => void
  onConfirm: (month: string) => Promise<void>
}) {
  const [month, setMonth] = useState('')
  const [saving, setSaving] = useState(false)
  const list = invoices ?? []
  const months = [...new Set(list.map(monthOf))].sort()
  const current = months.length === 1 ? months[0] : ''
  const single = list.length === 1 ? list[0] : null

  useEffect(() => {
    if (invoices) setMonth(current)
  }, [invoices, current])

  const allThere = !!month && months.length === 1 && months[0] === month

  return (
    <Dialog open={!!invoices} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {single ? 'Przenieś do innego miesiąca' : `Przenieś zaznaczone do miesiąca (${list.length})`}
          </DialogTitle>
          <DialogDescription>
            {single
              ? `Faktura ${single.invoice_number} będzie liczona`
              : `Zaznaczone faktury (${list.length}) będą liczone`}{' '}
            w KPiR i rejestrze VAT w wybranym miesiącu. Zamkniętego miesiąca nie zmienimy – najpierw otwórz go w
            „Zamknięciu miesiąca”.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="move-month">Miesiąc księgowy</Label>
          <Input id="move-month" type="month" value={month} onChange={e => setMonth(e.target.value)} />
          {single ? (
            <p className="text-xs text-muted-foreground">
              Teraz w: {monthLabelPl(current)} · data wystawienia: {single.issue_date ?? '—'}
              {single.acquisition_date ? ` · otrzymana w KSeF: ${String(single.acquisition_date).slice(0, 10)}` : ''}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Teraz w: {months.map(m => monthLabelPl(m)).join(', ') || '—'}
            </p>
          )}
          {/^\d{4}-\d{2}$/.test(month) && !allThere && (
            <p className="text-sm">
              Trafi do: <span className="font-semibold">{monthLabelPl(month)}</span>
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button
            disabled={!/^\d{4}-\d{2}$/.test(month) || allThere || saving}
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
