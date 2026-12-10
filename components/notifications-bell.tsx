'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Bell } from 'lucide-react'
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
import { useApp } from '@/lib/context'

interface Notification {
  id: string
  title: string
  body: string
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

  const load = useCallback(async () => {
    if (!cid) return
    try {
      const qs = new URLSearchParams({ company_id: cid, status: 'all' })
      if (currentUser?.id) qs.set('user_id', currentUser.id)
      const r = await fetch(`/api/notifications?${qs}`)
      if (!r.ok) return
      const j = await r.json()
      setItems((j.notifications ?? []).slice(0, 30))
      setUnread(j.unread_count ?? 0)
    } catch {
      // brak sieci — zostaw poprzedni stan
    }
  }, [cid, currentUser?.id])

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
        <Button variant="ghost" size="icon" className="relative rounded-xl text-muted-foreground hover:text-foreground" aria-label="Powiadomienia">
          <Bell className="h-[18px] w-[18px]" />
          {unread > 0 && (
            <Badge className="absolute -top-0.5 -right-0.5 h-[18px] min-w-[18px] rounded-full border-0 p-0 px-1 flex items-center justify-center text-[10px] font-bold bg-[linear-gradient(140deg,oklch(0.68_0.21_25),oklch(0.58_0.22_20))] text-white ring-2 ring-background shadow-[0_4px_10px_-2px_oklch(0.6_0.22_25/0.5)]">
              {unread > 99 ? '99+' : unread}
            </Badge>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 sm:w-96">
        <DropdownMenuLabel>Powiadomienia</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 && <div className="px-2 py-3 text-sm text-muted-foreground">Brak powiadomień.</div>}
        <div className="max-h-[60vh] overflow-y-auto">
          {items.map(n => (
            <DropdownMenuItem key={n.id} onSelect={e => open(e, n)} className="flex cursor-pointer flex-col items-start gap-1">
              <div className="flex w-full items-center gap-2">
                <span className="text-sm font-medium">{n.title}</span>
                {n.status === 'unread' && <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-primary" />}
              </div>
              <span className={`${expanded === n.id ? '' : 'line-clamp-3 '}whitespace-pre-line break-words text-xs text-muted-foreground`}>{n.body}</span>
              <span className="text-[10px] text-muted-foreground/70">{new Date(n.created_at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}</span>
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
