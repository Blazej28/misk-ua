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
import { KSEF_QUESTION_DEFAULT } from '@/lib/ksef/client-question-core'

export interface AskClientTarget {
  id: string
  invoice_number: string | null
  seller_name: string | null
}

/**
 * Faktury z KSeF → menu „⋯” przy fakturze zakupowej → „Nie znam tej faktury – zapytaj klienta”.
 * Pytanie trafia do klienta jako czerwona karta na Panelu klienta i wiadomość w Wiadomościach (+ e-mail),
 * a faktura dostaje status „Do wyjaśnienia”.
 */
export function AskClientDialog({
  invoice,
  onOpenChange,
  onSent,
}: {
  invoice: AskClientTarget | null
  onOpenChange: (open: boolean) => void
  onSent: () => void
}) {
  const [question, setQuestion] = useState(KSEF_QUESTION_DEFAULT)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (invoice) setQuestion(KSEF_QUESTION_DEFAULT)
  }, [invoice])

  const send = async () => {
    if (!invoice || !question.trim()) return
    setSaving(true)
    try {
      const r = await fetch(`/api/ksef/inbox/${invoice.id}/ask-client`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return toast.error(d.error ?? 'Nie udało się wysłać pytania')
      if (d.notice) toast.warning(d.notice)
      else toast.success('Pytanie wysłane do klienta')
      onOpenChange(false)
      onSent()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={!!invoice} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nie znam tej faktury – zapytaj klienta</DialogTitle>
          <DialogDescription>
            {invoice?.seller_name || 'Nieznany sprzedawca'} · {invoice?.invoice_number || 'bez numeru'}. Klient zobaczy
            czerwony komunikat na Panelu klienta i wiadomość w Wiadomościach. Faktura dostanie status „Do wyjaśnienia”.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="ask-client-q">Pytanie do klienta</Label>
          <Textarea id="ask-client-q" rows={4} value={question} onChange={e => setQuestion(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button disabled={saving || !question.trim()} onClick={send}>
            Wyślij pytanie
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
