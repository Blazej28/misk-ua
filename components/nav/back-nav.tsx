'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import {
  entryKey,
  isBackLink,
  loadedAgain,
  previousAppEntry,
  restoreScroll,
  savedScroll,
  saveScroll,
  trackNavigation,
} from '@/lib/nav-back'

/**
 * Jedno miejsce dla wszystkich strzałek „Wstecz” w aplikacji (lib/nav-back.ts):
 * kliknięcie strzałki cofa do strony, z której użytkownik przyszedł (z filtrami, zakładką
 * i przewinięciem), a adres z linku działa tylko, gdy w tej karcie nie ma skąd wrócić.
 */
export function BackNav() {
  const pathname = usePathname()
  const popped = useRef(0)
  const stopRestore = useRef<(() => void) | null>(null)

  // Strzałki „Wstecz” – przechwycone przed obsługą linku
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || !isBackLink(a)) return
      let url: URL
      try {
        url = new URL(a.href, window.location.href)
      } catch {
        return
      }
      if (url.origin !== window.location.origin) return
      const prev = previousAppEntry()
      if (!prev) return
      e.preventDefault()
      e.stopPropagation()
      if (prev.steps > 1) window.history.go(-prev.steps)
      else window.history.back()
    }
    window.addEventListener('click', onClick, true)
    return () => window.removeEventListener('click', onClick, true)
  }, [])

  // Przewinięcie: zapis przy przewijaniu, przywrócenie po cofnięciu (strzałką albo przyciskiem przeglądarki)
  useEffect(() => {
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        saveScroll()
      })
    }
    const onPop = () => {
      popped.current = Date.now()
      stopRestore.current?.()
      // Odczyt od razu: za chwilę nowa strona przewinie się na górę
      const y = savedScroll(entryKey())
      stopRestore.current = y && y > 0 ? restoreScroll(y) : null
    }
    // „Wstecz” z innej witryny / pliku albo odświeżenie: strona wczytuje się od nowa, bez zdarzenia popstate,
    // a przeglądarka przewija, zanim lista się doczyta (zostawała góra strony)
    if (loadedAgain() && !window.location.hash) {
      const y = savedScroll(entryKey())
      if (y && y > 0) stopRestore.current = restoreScroll(y)
      // pierwszy zapis ścieżki niżej nie może przerwać przywracania
      popped.current = Date.now()
    }
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    window.addEventListener('popstate', onPop)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('scroll', onScroll, { capture: true })
      window.removeEventListener('popstate', onPop)
    }
  }, [])

  // Zapis odwiedzonej strony (zapas dla przeglądarek bez Navigation API). Przejście na nową
  // stronę (nie cofnięcie) kończy pilnowanie przewinięcia.
  useEffect(() => {
    const wasPop = Date.now() - popped.current < 2000
    popped.current = 0
    trackNavigation(wasPop)
    if (!wasPop) {
      stopRestore.current?.()
      stopRestore.current = null
    }
  }, [pathname])

  return null
}

/**
 * Napis na strzałce „Wstecz”: gdy strzałka cofnie na inną stronę niż ta z `href`
 * (np. do protokołu zamiast listy faktur), zwraca „Wstecz” zamiast nazwy listy.
 */
export function useBackLabel(href: string, label: string) {
  const pathname = usePathname()
  const [goesElsewhere, setGoesElsewhere] = useState(false)
  useEffect(() => {
    const prev = previousAppEntry()
    setGoesElsewhere(!!prev && prev.url.split('?')[0] !== href.split('?')[0])
  }, [pathname, href])
  return goesElsewhere ? 'Wstecz' : label
}
