'use client'

import { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { useApp } from '@/lib/context'
import { SUPPORT_ACCESS_CHOICES, SUPPORT_ACCESS_REASONS, type SupportAccessReason } from '@/lib/support-access'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const key = (companyId: string) => `sk_sa_access_${companyId}`

function alreadyLogged(companyId: string): boolean {
  try {
    return !!sessionStorage.getItem(key(companyId))
  } catch {
    return false
  }
}

function markLogged(companyId: string) {
  try {
    sessionStorage.setItem(key(companyId), '1')
  } catch {
    /* prywatne okno: zapytamy przy następnym wejściu */
  }
}

/**
 * Superadmin wchodzi w firmę, której nie jest członkiem: najpierw podaje powód (regulamin § 10a).
 * Wpis trafia do dziennika firmy, który właściciel widzi w Dostępach firmy. Raz na firmę w karcie przeglądarki.
 */
export function SupportAccessDialog() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.superadmin_access ? activeCompany.id : null
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<SupportAccessReason>('support_request')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!companyId || alreadyLogged(companyId)) {
      setOpen(false)
      return
    }
    setReason('support_request')
    setNote('')
    setOpen(true)
  }, [companyId])

  const save = async (r: SupportAccessReason) => {
    if (!companyId) return
    setBusy(true)
    markLogged(companyId)
    await fetch('/api/nimda/company-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, reason: r, note: r === 'unspecified' ? '' : note }),
    }).catch(() => undefined)
    setBusy(false)
    setOpen(false)
  }

  if (!companyId) return null
  return (
    <Dialog open={open} onOpenChange={o => { if (!o && !busy) save('unspecified') }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-amber-600" /> Wejście do firmy jako obsługa MiSK
          </DialogTitle>
          <DialogDescription>
            Nie jesteś członkiem firmy {activeCompany?.name}. Podaj powód wejścia. Wpis z Twoim imieniem, datą i powodem zobaczy właściciel
            firmy w „Dziennik dostępu obsługi MiSK” (regulamin § 10a).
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
        <DialogFooter>
          <Button disabled={busy} onClick={() => save(reason)}>Wejdź i zapisz w dzienniku</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
