'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { FileText, Printer, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SummaryView } from './summary-view'
import type { SummaryInput } from '@/lib/podsumowanie/core'

/** Rozliczenie miesiąca → „Podsumowanie dla klienta”: podgląd, druk / PDF i „Wyślij klientowi”. */
export function SummaryButton({ companyId, month }: { companyId: string; month: string }) {
  const [open, setOpen] = useState(false)
  const [s, setS] = useState<SummaryInput | null>(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!open) return
    setS(null)
    fetch(`/api/closing/summary?company_id=${encodeURIComponent(companyId)}&month=${month}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => setS(d?.summary ?? null))
      .catch(() => setS(null))
  }, [open, companyId, month])

  const send = async () => {
    setSending(true)
    try {
      const r = await fetch('/api/closing/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, month }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Nie udało się wysłać')
      toast.success('Podsumowanie wysłane klientowi (Wiadomości i e-mail)')
      setOpen(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <FileText className="mr-2 h-4 w-4" /> Podsumowanie dla klienta
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Podsumowanie miesiąca dla klienta</DialogTitle>
            <DialogDescription>
              Wynik, podatki i ZUS do zapłaty z terminami oraz otwarte pozycje z Listy braków. Klient dostaje je w
              Wiadomościach i e-mailem, z linkiem do wersji do druku.
            </DialogDescription>
          </DialogHeader>
          {s ? <SummaryView s={s} /> : <div className="text-sm text-muted-foreground">Wczytuję…</div>}
          <DialogFooter className="gap-2">
            <Button variant="outline" asChild>
              <a
                href={`/podsumowanie-miesiaca?month=${month}&company=${encodeURIComponent(companyId)}`}
                target="_blank"
                rel="noreferrer"
              >
                <Printer className="mr-2 h-4 w-4" /> Drukuj / PDF
              </a>
            </Button>
            <Button onClick={send} disabled={!s || sending}>
              <Send className="mr-2 h-4 w-4" /> {sending ? 'Wysyłam…' : 'Wyślij klientowi'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
