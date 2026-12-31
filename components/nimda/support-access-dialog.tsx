'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ShieldCheck } from 'lucide-react'
import { useApp } from '@/lib/context'
import { SUPPORT_ACCESS_CHOICES, SUPPORT_ACCESS_REASONS, type SupportAccessReason } from '@/lib/support-access'
import { markSupportAccess, supportAccessConfirmed } from '@/lib/support-access-session'
import { TestPanelButtons } from '@/components/nimda/test-panels'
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

/**
 * Superadmin wchodzi w firmę, której nie jest członkiem: najpierw podaje powód (regulamin § 10a).
 * Wpis trafia do dziennika firmy, który właściciel widzi w Dostępach firmy. Raz na firmę w karcie przeglądarki na 12 godzin; zamknięcie okna = powrót do panelu.
 */
export function SupportAccessDialog() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.superadmin_access ? activeCompany.id : null
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<SupportAccessReason>('support_request')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  useEffect(() => {
    if (!companyId || supportAccessConfirmed(companyId)) {
      setOpen(false)
      return
    }
    setReason('support_request')
    setNote('')
    setOpen(true)
  }, [companyId])

  // Wejście tylko po potwierdzeniu z powodem; bez tego zmiany w firmie blokuje serwer (lib/auth/company-access.ts)
  const save = async (r: SupportAccessReason) => {
    if (!companyId) return
    setBusy(true)
    const res = await fetch('/api/nimda/company-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, reason: r, note }),
    }).catch(() => null)
    setBusy(false)
    if (!res?.ok) return
    markSupportAccess(companyId)
    setOpen(false)
  }
  const leave = () => {
    setOpen(false)
    router.push('/nimda')
  }

  if (!companyId) return null
  return (
    <Dialog
      open={open}
      onOpenChange={o => {
        if (!o && !busy) leave()
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-amber-700 dark:text-amber-400" /> Wejście do firmy jako obsługa MiSK
          </DialogTitle>
          <DialogDescription>
            Nie jesteś członkiem firmy {activeCompany?.name}. Podaj powód wejścia – bez tego nie możesz niczego zmienić
            w tej firmie (potwierdzenie ważne 12 godzin). Wpis z Twoim imieniem, datą i powodem zobaczy właściciel firmy
            w „Dziennik dostępu obsługi MiSK” (regulamin § 10a).
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2" role="radiogroup" aria-label="Powód wejścia">
          {SUPPORT_ACCESS_CHOICES.map(r => (
            <label key={r} className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="radio"
                name="sa-reason"
                className="h-4 w-4 accent-primary"
                checked={reason === r}
                onChange={() => setReason(r)}
              />
              {SUPPORT_ACCESS_REASONS[r]}
            </label>
          ))}
        </div>
        <div className="space-y-1">
          <Label htmlFor="sa-note">Szczegóły (np. numer zgłoszenia, czego dotyczy)</Label>
          <Input id="sa-note" value={note} maxLength={300} onChange={e => setNote(e.target.value)} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 p-3">
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">
            Chcesz tylko zobaczyć, jak działa program? Otwórz testową firmę: wszystkie moduły, fikcyjne dane, bez powodu
            wejścia.
          </p>
          <TestPanelButtons panels={['firma']} />
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={leave}>
            Nie wchodzę – wróć do panelu
          </Button>
          <Button disabled={busy || reason === 'unspecified'} onClick={() => save(reason)}>
            Wejdź i zapisz w dzienniku
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
