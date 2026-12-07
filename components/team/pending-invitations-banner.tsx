'use client'

import { useCallback, useEffect, useState } from 'react'
import { Building2, Check, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { writeActiveCompanyId } from '@/lib/active-company'
import { writeViewMode } from '@/lib/view-mode'
import { INVITE_BANNER_TEXTS as T } from '@/lib/invite-banner-texts'

interface PendingInvite {
  id: string
  companyId: string
  company: string
  role: string
  from: string | null
}

/**
 * Baner na górze panelu: „Masz zaproszenie do firmy …” z przyciskiem „Dodaj firmę”.
 * Osoba z kontem nie musi klikać linku z maila: po „Dodaj firmę” panel przeładowuje się od razu na tę firmę
 * (księgowa w Trybie księgowej, inne role w Panelu klienta).
 */
export function PendingInvitationsBanner() {
  const [items, setItems] = useState<PendingInvite[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/team/my-invitations', { cache: 'no-store' })
      const j = await res.json()
      if (j.success) setItems(j.invitations ?? [])
    } catch {
      /* bez banera */
    }
  }, [])

  useEffect(() => {
    load()
    // Nowe zaproszenie pokazuje się też bez odświeżania strony (co 2 minuty i po powrocie do karty)
    const t = setInterval(load, 120000)
    const onFocus = () => load()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', onFocus)
    }
  }, [load])

  const decide = async (inv: PendingInvite, action: 'accept' | 'decline') => {
    setBusy(inv.id)
    try {
      const res = await fetch('/api/team/my-invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: inv.id, action }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.success) throw new Error(j.error || T.notFound)
      if (action === 'decline') {
        toast.success(T.declined)
        setItems(prev => prev.filter(i => i.id !== inv.id))
        setBusy(null)
        return
      }
      toast.success(T.accepted(inv.company))
      if (j.userId && j.companyId) writeActiveCompanyId(j.userId, j.companyId)
      const accountant = j.role === 'accountant'
      writeViewMode(accountant ? 'accountant' : 'client', j.userId)
      // Pełne przeładowanie: sesja dostaje nową firmę (i Tryb księgowej), a panel otwiera ją od razu
      window.location.assign(accountant ? '/' : '/client')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : T.notFound)
      setBusy(null)
      load()
    }
  }

  if (items.length === 0) return null
  return (
    <div className="mb-4 space-y-2 print:hidden">
      {items.map(inv => (
        <div
          key={inv.id}
          role="status"
          className="flex flex-col gap-3 rounded-lg border border-primary/40 bg-primary/5 p-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-start gap-3">
            <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="min-w-0">
              <div className="font-medium">{T.title(inv.company)}</div>
              <div className="text-xs text-muted-foreground">{T.details(T.roles[inv.role] ?? inv.role, inv.from)}</div>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button size="sm" disabled={!!busy} onClick={() => decide(inv, 'accept')}>
              {busy === inv.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}
              {T.accept}
            </Button>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => decide(inv, 'decline')}>
              <X className="mr-1 h-4 w-4" /> {T.decline}
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}
