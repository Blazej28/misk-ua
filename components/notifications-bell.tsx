'use client'

import { useLoadTicket } from '@/lib/use-current-load'
import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { BanknoteIcon, Bell } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { isUnreadTaxDue, taxDueFirst } from '@/lib/tax/due-notice'
import { cn } from '@/lib/utils'
import { useApp } from '@/lib/context'
import { OPEN_INVITATION_EVENT, usePendingInvitations } from '@/components/team/pending-invitations-dialog'

interface Notification {
  id: string
  title: string
  body: string
  type?: string | null
  status: string
  created_at: string
  metadata?: { link?: string } | null
}

/** Odnośnik z powiadomienia — tylko ścieżki wewnątrz aplikacji. */
const safeLink = (l: unknown) => (typeof l === 'string' && l.startsWith('/') && !l.startsWith('//') ? l : null)

/** Dzwonek w nagłówku: prawdziwe powiadomienia aktywnej firmy (m.in. operacje z wyciągu bez pokrycia w fakturach). */
export function NotificationsBell() {
  const { activeCompany, currentUser } = useApp()
  const router = useRouter()
  const [items, setItems] = useState<Notification[]>([])
  const [unread, setUnread] = useState(0)
  const [expanded, setExpanded] = useState<string | null>(null)
  const cid = activeCompany?.id
  // Zaproszenia do innych firm (np. księgowa dostała dostęp do kolejnej firmy klienta)
  const { items: invites } = usePendingInvitations()

  const ticket = useLoadTicket(cid ?? '')
  const load = useCallback(async () => {
    if (!cid) return
    const isCurrent = ticket(cid)
    try {
      const qs = new URLSearchParams({ company_id: cid, status: 'all' })
      if (currentUser?.id) qs.set('user_id', currentUser.id)
      const r = await fetch(`/api/notifications?${qs}`)
      if (!r.ok) return
      const j = await r.json()
      if (!isCurrent()) return
      setItems(taxDueFirst<Notification>(j.notifications ?? []).slice(0, 30))
      setUnread(j.unread_count ?? 0)
    } catch {
      // brak sieci — zostaw poprzedni stan
    }
  }, [cid, currentUser?.id, ticket])

  useEffect(() => {
    setItems([])
    setUnread(0)
    load()
    // karta w tle: bez odpytywania (po powrocie na kartę „focus” odświeża od razu)
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, 60000)
    const onFocus = () => load()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', onFocus)
    }
  }, [load])

  const markRead = (ids: string[]) => {
    if (!ids.length) return
    setItems(list => list.map(x => (ids.includes(x.id) ? { ...x, status: 'read' } : x)))
    setUnread(u => Math.max(0, u - ids.length))
    fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notification_ids: ids, status: 'read' }),
    }).catch(() => {})
  }

  // Powiadomienie z odnośnikiem przenosi na właściwą stronę; bez odnośnika rozwija pełną treść w dzwonku
  const open = (e: Event, n: Notification) => {
    if (n.status === 'unread') markRead([n.id])
    const link = safeLink(n.metadata?.link)
    if (link) {
      router.push(link)
      return
    }
    e.preventDefault()
    setExpanded(x => (x === n.id ? null : n.id))
  }

  const markAllRead = (e: Event) => {
    e.preventDefault()
    markRead(items.filter(n => n.status === 'unread').map(n => n.id))
  }

  return (
    <DropdownMenu onOpenChange={o => o && load()}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative size-10 rounded-xl text-foreground hover:bg-primary/10 hover:text-primary"
          aria-label="Powiadomienia"
          data-tour="notifications"
        >
          {/* Bez powiadomień zwykły dzwonek (16 px), przy nowych większy, w kolorze i kołysze się.
              Klasa size-* jest potrzebna: przycisk wymusza 16 px dla ikon bez niej (components/ui/button.tsx). */}
          {unread + invites.length > 0 ? (
            <Bell className="size-6 misk-bell-ring text-primary" strokeWidth={2.25} />
          ) : (
            <Bell className="size-4" />
          )}
          {unread + invites.length > 0 && (
            <Badge className="absolute -top-0.5 -right-0.5 h-[18px] min-w-[18px] rounded-full border-0 p-0 px-1 flex items-center justify-center text-[10px] font-bold bg-[linear-gradient(140deg,oklch(0.68_0.21_25),oklch(0.58_0.22_20))] text-white ring-2 ring-background shadow-[0_4px_10px_-2px_oklch(0.6_0.22_25/0.5)]">
              {unread + invites.length > 99 ? '99+' : unread + invites.length}
            </Badge>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 sm:w-96">
        <DropdownMenuLabel>Powiadomienia</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {invites.map(inv => (
          <DropdownMenuItem
            key={`inv-${inv.id}`}
            onSelect={() => window.dispatchEvent(new CustomEvent(OPEN_INVITATION_EVENT, { detail: inv.id }))}
            className="flex cursor-pointer flex-col items-start gap-1 bg-primary/5"
          >
            <div className="flex w-full items-center gap-2">
              <span className="text-sm font-medium">Masz dostęp do firmy {inv.companyName}</span>
              <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-primary" />
            </div>
            <span className="text-xs text-muted-foreground">
              {inv.invitedBy ? `${inv.invitedBy} nadał(a) Ci dostęp` : 'Nowy dostęp'} jako: {inv.roleLabel}. Kliknij,
              aby zaakceptować i otworzyć firmę.
            </span>
          </DropdownMenuItem>
        ))}
        {items.length === 0 && invites.length === 0 && (
          <div className="px-2 py-3 text-sm text-muted-foreground">Brak powiadomień.</div>
        )}
        <div className="max-h-[60vh] overflow-y-auto">
          {items.map(n => (
            <DropdownMenuItem
              key={n.id}
              onSelect={e => open(e, n)}
              className={cn(
                'flex cursor-pointer flex-col items-start gap-1',
                // Podatek do zapłaty wyróżniony i zawsze na górze listy
                isUnreadTaxDue(n) &&
                  'border border-orange-300 bg-orange-50 dark:border-orange-500/40 dark:bg-orange-500/10',
              )}
            >
              <div className="flex w-full items-center gap-2">
                {isUnreadTaxDue(n) && (
                  <BanknoteIcon className="size-4 shrink-0 text-orange-700 dark:text-orange-300" aria-hidden />
                )}
                <span className="text-sm font-medium">{n.title}</span>
                {n.status === 'unread' && <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-primary" />}
              </div>
              <span
                className={`${expanded === n.id ? '' : 'line-clamp-3 '}whitespace-pre-line break-words text-xs text-muted-foreground`}
              >
                {n.body}
              </span>
              <span className="text-[10px] text-muted-foreground">
                {new Date(n.created_at).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })}
              </span>
            </DropdownMenuItem>
          ))}
        </div>
        {items.some(n => n.status === 'unread') && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={markAllRead} className="cursor-pointer justify-center text-center text-primary">
              Oznacz wszystkie jako przeczytane
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
