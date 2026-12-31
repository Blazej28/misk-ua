'use client'

import { useCallback, useEffect, useState } from 'react'
import { Building2, MailCheck } from 'lucide-react'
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

export interface PendingInvitation {
  id: string
  companyId: string
  companyName: string
  role: string
  roleLabel: string
  invitedBy: string | null
  createdAt: string
}

/** Zdarzenie z dzwonka: „pokaż okno zaproszenia” (np. po kliknięciu „Masz dostęp do firmy …”). */
export const OPEN_INVITATION_EVENT = 'misk:open-invitation'
const LATER_KEY = 'misk_invite_later'

function laterIds(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(LATER_KEY) || '[]')
  } catch {
    return []
  }
}
function markLater(id: string) {
  try {
    sessionStorage.setItem(LATER_KEY, JSON.stringify([...new Set([...laterIds(), id])]))
  } catch {
    /* prywatne okno: zapytamy ponownie przy następnym wejściu */
  }
}

/**
 * Oczekujące zaproszenia zalogowanej osoby (wspólne dla okna i dzwonka).
 * Wydajność: okno i dzwonek dzielą jedno odpytywanie serwera (wcześniej każde pytało osobno, 2× na wejście
 * i 2× co 2 min). Gdy karta jest w tle, nie pytamy – po powrocie na kartę lista odświeża się od razu.
 */
let inviteItems: PendingInvitation[] = []
let inviteInflight: Promise<void> | null = null
let inviteUsers = 0
let inviteTimer: ReturnType<typeof setInterval> | null = null
const inviteListeners = new Set<(items: PendingInvitation[]) => void>()

function loadInvitations(): Promise<void> {
  if (inviteInflight) return inviteInflight
  inviteInflight = (async () => {
    try {
      const r = await fetch('/api/me/invitations', { cache: 'no-store' })
      if (!r.ok) return
      const j = await r.json()
      inviteItems = j.invitations ?? []
      inviteListeners.forEach(l => l(inviteItems))
    } catch {
      /* brak sieci */
    } finally {
      inviteInflight = null
    }
  })()
  return inviteInflight
}
const loadInvitationsVoid = () => void loadInvitations()
const loadInvitationsIfVisible = () => {
  if (document.visibilityState === 'visible') void loadInvitations()
}

export function usePendingInvitations() {
  const [items, setItems] = useState<PendingInvitation[]>(inviteItems)
  const load = useCallback(() => loadInvitations(), [])
  useEffect(() => {
    inviteListeners.add(setItems)
    if (inviteUsers++ === 0) {
      void loadInvitations()
      inviteTimer = setInterval(loadInvitationsIfVisible, 120000)
      window.addEventListener('focus', loadInvitationsVoid)
      window.addEventListener('misk:invitations-changed', loadInvitationsVoid)
    } else {
      setItems(inviteItems)
    }
    return () => {
      inviteListeners.delete(setItems)
      if (--inviteUsers === 0) {
        if (inviteTimer) clearInterval(inviteTimer)
        inviteTimer = null
        window.removeEventListener('focus', loadInvitationsVoid)
        window.removeEventListener('misk:invitations-changed', loadInvitationsVoid)
      }
    }
  }, [])
  return { items, reload: load }
}

/**
 * Okno „Masz dostęp do firmy X”: gdy właściciel nada dostęp (Ustawienia → Dostępy firmy → zaproszenie),
 * zaproszona osoba widzi je po zalogowaniu. Do firmy dołącza się tylko linkiem z e-maila (potwierdza adres):
 * „Wyślij link” wysyła go ponownie na zaproszony adres.
 */
export function PendingInvitationsDialog() {
  const { items, reload } = usePendingInvitations()
  const [current, setCurrent] = useState<PendingInvitation | null>(null)
  const [sent, setSent] = useState<{ inv: PendingInvitation; email: string } | null>(null)
  const [busy, setBusy] = useState(false)

  // Pierwsze zaproszenie, którego ta osoba nie odłożyła „Później” w tej karcie
  useEffect(() => {
    if (current || sent) return
    const later = laterIds()
    const next = items.find(i => !later.includes(i.id))
    if (next) setCurrent(next)
  }, [items, current, sent])

  // Kliknięcie w dzwonku otwiera okno nawet po „Później”
  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      const inv = items.find(i => i.id === id)
      if (inv) {
        setSent(null)
        setCurrent(inv)
      }
    }
    window.addEventListener(OPEN_INVITATION_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_INVITATION_EVENT, onOpen)
  }, [items])

  const sendLink = async () => {
    if (!current) return
    setBusy(true)
    try {
      const r = await fetch(`/api/me/invitations/${encodeURIComponent(current.id)}`, { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.success) throw new Error(j.error || 'Nie udało się wysłać linku')
      markLater(current.id)
      setSent({ inv: current, email: j.email || '' })
      setCurrent(null)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się wysłać linku')
      reload()
    } finally {
      setBusy(false)
    }
  }

  const later = () => {
    if (current) markLater(current.id)
    setCurrent(null)
  }

  if (sent) {
    return (
      <Dialog open onOpenChange={o => !o && setSent(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MailCheck className="h-5 w-5 text-emerald-700 dark:text-emerald-400" /> Sprawdź e-mail
            </DialogTitle>
            <DialogDescription>
              Wysłaliśmy link na adres <b>{sent.email}</b>. Otwórz go, a firma <b>{sent.inv.companyName}</b> pojawi się
              na Twojej liście firm. Link potwierdza, że ten adres należy do Ciebie.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setSent(null)}>OK</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  if (!current) return null
  return (
    <Dialog
      open
      onOpenChange={o => {
        if (!o && !busy) later()
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-primary" /> Masz dostęp do firmy {current.companyName}
          </DialogTitle>
          <DialogDescription>
            {current.invitedBy ? `${current.invitedBy} nadał(a) Ci` : 'Masz teraz'} dostęp do firmy{' '}
            <b>{current.companyName}</b> jako: {current.roleLabel}. Żeby dołączyć, otwórz link z e-maila z zaproszeniem.
            Nie masz go? Kliknij „Wyślij link”.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={later} disabled={busy}>
            Później
          </Button>
          <Button onClick={sendLink} disabled={busy}>
            {busy ? 'Wysyłam…' : 'Wyślij link'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
