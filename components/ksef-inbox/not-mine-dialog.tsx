'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { NOT_MINE_REASONS, type NotMineReason } from '@/lib/ksef/not-mine-core'

export interface NotMineTarget {
  id: string
  invoice_number: string | null
  seller_name: string | null
}

export async function postNotMine(id: string, body: Record<string, unknown>) {
  const r = await fetch(`/api/ksef/inbox/${id}/not-mine`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error ?? 'Nie udało się zapisać')
  return d as { invoice: Record<string, unknown>; waiting?: boolean }
}

/** „To nie moja faktura”: powód i krótki opis → faktura wypada z kosztów, VAT i płatności, księgowa potwierdza. */
export function NotMineDialog({
  invoice,
  initialReason = null,
  onOpenChange,
  onDone,
}: {
  invoice: NotMineTarget | null
  initialReason?: NotMineReason | null
  onOpenChange: (open: boolean) => void
  onDone: (invoice: Record<string, unknown>) => void
}) {
  const [reason, setReason] = useState<NotMineReason | null>(initialReason)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!invoice) return
    setReason(initialReason)
    setNote('')
    // Tylko przy otwarciu: odświeżenie strony pod spodem nie może skasować wpisanego opisu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice?.id, initialReason])

  const send = async () => {
    if (!invoice || !reason) return
    setSaving(true)
    try {
      const d = await postNotMine(invoice.id, { action: 'report', reason, note })
      toast.success(
        d.invoice.review_status === 'to_clarify'
          ? 'Zgłoszone. Faktura jest już zaksięgowana albo zapłacona z konta firmy, więc zdejmie ją księgowa po potwierdzeniu.'
          : d.waiting
            ? 'Zgłoszone. Faktura jest poza kosztami i płatnościami, księgowa dostała powiadomienie.'
            : 'Zgłoszone. Faktura jest poza kosztami i płatnościami.',
      )
      onOpenChange(false)
      onDone(d.invoice)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={!!invoice} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>To nie moja faktura</DialogTitle>
          <DialogDescription>
            {invoice?.seller_name || 'Nieznany sprzedawca'} · {invoice?.invoice_number || 'bez numeru'}
          </DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium">Co się stało?</legend>
          {NOT_MINE_REASONS.map(r => (
            <label
              key={r.value}
              className="flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
            >
              <input
                type="radio"
                name="not-mine-reason"
                className="mt-1"
                checked={reason === r.value}
                onChange={() => setReason(r.value)}
              />
              <span>
                <span className="font-medium">{r.label}</span>
                <span className="block text-xs text-muted-foreground">{r.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="space-y-2">
          <Label htmlFor="not-mine-note">Opis dla księgowej (nieobowiązkowo)</Label>
          <Textarea
            id="not-mine-note"
            rows={2}
            maxLength={1000}
            placeholder="np. bilet na prywatny wyjazd, zapłacony z mojego konta"
            value={note}
            onChange={e => setNote(e.target.value)}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          W KSeF faktura zostaje: nabywca nie może jej tam odrzucić ani usunąć. Poprawić ją może tylko sprzedawca
          korektą do zera. Po zgłoszeniu dostaniesz gotowe pismo do sprzedawcy.
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button disabled={saving || !reason} onClick={send}>
            {saving ? 'Zapisuję…' : 'Zgłoś'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
