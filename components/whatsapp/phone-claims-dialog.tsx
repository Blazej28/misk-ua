'use client'

import { useEffect, useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { PHONE_T } from '@/lib/auth/auth-texts'

interface PhoneClaimView {
  id: string
  phone: string
  claimantName: string
  createdAt: string
}

const LATER_KEY = 'misk_phone_claim_later'

function laterIds(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(LATER_KEY) || '[]')
  } catch {
    return []
  }
}

/**
 * Okno po zalogowaniu: inne konto chce używać numeru WhatsApp tej osoby.
 * „To ja” przenosi numer na tamto konto, „To nie ja” odrzuca prośbę. Do decyzji numer zostaje przy tym koncie.
 */
export function PhoneClaimsDialog() {
  const [claims, setClaims] = useState<PhoneClaimView[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    fetch('/api/me/phone-claims', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { claims: [] }))
      .then(d => {
        if (!alive) return
        const later = new Set(laterIds())
        setClaims(((d.claims ?? []) as PhoneClaimView[]).filter(c => !later.has(c.id)))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const claim = claims[0]
  if (!claim) return null
  const next = () => setClaims(cs => cs.slice(1))

  const decide = async (decision: 'approve' | 'reject') => {
    setBusy(true)
    try {
      const r = await fetch(`/api/me/phone-claims/${encodeURIComponent(claim.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || PHONE_T.claimGone)
      toast.success(decision === 'approve' ? PHONE_T.claimApprovedToast : PHONE_T.claimRejectedToast)
      next()
    } catch (e) {
      toast.error((e as Error).message)
      next()
    } finally {
      setBusy(false)
    }
  }

  const later = () => {
    try {
      sessionStorage.setItem(LATER_KEY, JSON.stringify([...new Set([...laterIds(), claim.id])]))
    } catch {
      /* prywatne okno: zapytamy przy następnym wejściu */
    }
    next()
  }

  const when = new Date(claim.createdAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })

  return (
    <Dialog open onOpenChange={o => !o && later()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-amber-700 dark:text-amber-400" />
            {PHONE_T.claimDialogTitle}
          </DialogTitle>
          <DialogDescription>{PHONE_T.claimDialogText(claim.phone, claim.claimantName, when)}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-2 flex-col sm:flex-row">
          <Button variant="ghost" onClick={later} disabled={busy}>
            {PHONE_T.claimLater}
          </Button>
          <Button variant="outline" onClick={() => decide('approve')} disabled={busy}>
            {PHONE_T.claimApprove}
          </Button>
          <Button onClick={() => decide('reject')} disabled={busy}>
            {PHONE_T.claimReject}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
