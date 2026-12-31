'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Mail } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useApp } from '@/lib/context'
import {
  newSince,
  refreshUnreadMessages,
  titleWithCount,
  useUnreadMessages,
  type UnreadCounts,
} from '@/lib/messages/unread-store'
import { autoEnablePush, setIconBadge, syncPush } from '@/lib/push/client'
import { playNotificationSound } from '@/lib/notification-sound'

/**
 * Ikona Wiadomości w nagłówku (widoczna też na telefonie): czerwona kropka z liczbą nieprzeczytanych
 * i dokumentów do podpisu, dymek „Nowa wiadomość”, licznik w tytule karty przeglądarki
 * i na ikonie zainstalowanej aplikacji (pasek zadań Windows, ekran główny telefonu).
 */
export function MessagesIndicator() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id ?? null
  const counts = useUnreadMessages(cid)
  const pathname = usePathname()
  const router = useRouter()
  const prev = useRef<{ cid: string | null; counts: UnreadCounts | null }>({ cid: null, counts: null })
  const total = counts ? counts.unread + counts.to_sign : 0

  // dymek tylko przy przyroście (nie po pierwszym wczytaniu ani po zmianie firmy) i nie na stronie Wiadomości
  useEffect(() => {
    if (!counts) return
    const before = prev.current.cid === cid ? prev.current.counts : null
    prev.current = { cid, counts }
    if (pathname?.startsWith('/messages')) return
    const added = newSince(before, counts)
    const open = { label: 'Otwórz', onClick: () => router.push('/messages') }
    if (added.messages > 0 || added.toSign > 0) playNotificationSound()
    if (added.messages > 0) {
      toast.info(added.messages === 1 ? 'Nowa wiadomość' : `Nowe wiadomości: ${added.messages}`, {
        description: 'Masz nieprzeczytane wiadomości w komunikatorze.',
        action: open,
      })
    } else if (added.toSign > 0) {
      toast.info('Nowy dokument do podpisu', {
        description: 'Ktoś poprosił Cię o podpis w Wiadomościach.',
        action: open,
      })
    }
  }, [counts, cid, pathname, router])

  // licznik w tytule karty (Next podmienia tytuł przy zmianie strony, więc ustawiamy go też po nawigacji)
  useEffect(() => {
    const apply = () => {
      const next = titleWithCount(document.title, total)
      if (next !== document.title) document.title = next
    }
    apply()
    const t = setTimeout(apply, 300)
    return () => clearTimeout(t)
  }, [total, pathname])

  // licznik na ikonie aplikacji – jak w WhatsApp
  useEffect(() => {
    if (counts) setIconBadge(total)
  }, [counts, total])

  // service worker (powiadomienia push); push przy otwartym oknie odświeża licznik od razu
  useEffect(() => {
    syncPush().catch(() => {})
    // domyślnie włączone dla wszystkich; wyłączyć można w Ustawieniach › Powiadomienia
    const stopAuto = autoEnablePush()
    if (!('serviceWorker' in navigator)) return stopAuto
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'miska-push') refreshUnreadMessages()
    }
    navigator.serviceWorker.addEventListener('message', onMsg)
    return () => {
      stopAuto()
      navigator.serviceWorker.removeEventListener('message', onMsg)
    }
  }, [])

  const label = total > 0 ? `Wiadomości: ${total} nowe` : 'Wiadomości'
  return (
    <Button
      asChild
      variant="ghost"
      size="icon"
      className="relative rounded-xl text-muted-foreground hover:text-foreground"
      title={label}
    >
      <Link href="/messages" aria-label={label}>
        <Mail className="h-[18px] w-[18px]" />
        {total > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white ring-2 ring-background">
            {total > 99 ? '99+' : total}
          </span>
        )}
      </Link>
    </Button>
  )
}
