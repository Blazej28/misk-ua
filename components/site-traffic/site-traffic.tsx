'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/lib/auth'
import { ctaTarget, hasRegisterForm, isTrackedPath } from '@/lib/site-traffic/core'

type Ev = Record<string, string | boolean | null>

function send(events: Ev[]) {
  try {
    const body = JSON.stringify({ events })
    if (navigator.sendBeacon?.('/api/public/ruch', new Blob([body], { type: 'application/json' }))) return
    void fetch('/api/public/ruch', {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
    }).catch(() => {})
  } catch {}
}

/**
 * Raport „Wejścia i rejestracje” (superadmin, /nimda/ruch): wejścia na strony publiczne, kliknięcia w
 * rejestrację / link polecający / demo i rozpoczęcie formularza rejestracji. Tylko dla niezalogowanych,
 * bez cookies i bez zapisu czegokolwiek w przeglądarce (lib/site-traffic).
 */
export function SiteTraffic() {
  const pathname = usePathname()
  const { isAuthenticated, isLoading } = useAuth()
  const first = useRef(true)
  const prevPath = useRef<string | null>(null)
  const started = useRef<string | null>(null)
  const active = !isLoading && !isAuthenticated && !!pathname && isTrackedPath(pathname)

  // Wejście na stronę (każda zmiana adresu)
  useEffect(() => {
    if (isLoading || !pathname) return
    if (!active) {
      prevPath.current = pathname
      return
    }
    const q = new URLSearchParams(window.location.search)
    const isFirst = first.current
    first.current = false
    const events: Ev[] = [
      {
        kind: 'wejscie',
        path: pathname,
        // Po pierwszym wejściu przechodzimy po stronie – źródło to nasza strona (raport bierze źródło z wejścia)
        ref: isFirst ? document.referrer || null : window.location.origin + '/',
        utm_source: q.get('utm_source'),
        utm_campaign: q.get('utm_campaign'),
        fbclid: q.has('fbclid'),
        gclid: q.has('gclid'),
        // Link polecający osoby (/p/KOD) prowadzi na stronę główną z ?pol=KOD – liczymy go jako polecenie
        pol: isFirst && q.has('pol'),
      },
    ]
    // Przejście z innej strony na rejestrację / demo przyciskiem (router.push) też liczy się jako kliknięcie
    const target = ctaTarget(pathname)
    if (target && prevPath.current && prevPath.current !== pathname)
      events.push({ kind: 'klik', path: prevPath.current, target, ref: window.location.origin + '/' })
    prevPath.current = pathname
    send(events)
  }, [pathname, isLoading, active])

  // Kliknięcia w linki do rejestracji, linku polecającego, demo i zakładania firmy
  useEffect(() => {
    if (!active) return
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a) return
      let url: URL
      try {
        url = new URL(a.href, window.location.href)
      } catch {
        return
      }
      const target = url.origin === window.location.origin ? ctaTarget(url.pathname) : null
      if (!target || url.pathname === window.location.pathname) return
      send([{ kind: 'klik', path: window.location.pathname, target, ref: window.location.origin + '/' }])
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [active])

  // Rozpoczęta rejestracja: pierwsze pole formularza na /register albo /start
  useEffect(() => {
    if (!active || !hasRegisterForm(pathname)) return
    const onFocus = (e: FocusEvent) => {
      const el = e.target as Element | null
      if (!el?.matches?.('input, select, textarea') || started.current === pathname) return
      started.current = pathname
      send([{ kind: 'start', path: pathname, ref: window.location.origin + '/' }])
    }
    document.addEventListener('focusin', onFocus)
    return () => document.removeEventListener('focusin', onFocus)
  }, [active, pathname])

  return null
}
