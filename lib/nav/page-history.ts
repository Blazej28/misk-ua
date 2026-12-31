'use client'

import { useEffect } from 'react'
import { PAGE_HISTORY_KEY, backTarget, nextHistory, readHistory } from './page-history-core'

type RouterLike = { back: () => void; push: (href: string) => void }

const load = () => (typeof window === 'undefined' ? [] : readHistory(sessionStorage.getItem(PAGE_HISTORY_KEY)))

/** Zapisuje każdą odwiedzoną stronę programu (wywołaj raz, w menu bocznym). */
export function usePageHistory(pathname: string, search: string) {
  useEffect(() => {
    const url = search ? `${pathname}?${search}` : pathname
    try {
      sessionStorage.setItem(PAGE_HISTORY_KEY, JSON.stringify(nextHistory(load(), url)))
    } catch {
      // tryb prywatny / pełna pamięć – cofanie zadziała jak przejście na stronę główną
    }
  }, [pathname, search])
}

/** Cofnij o jedną stronę w programie; bez historii – strona główna panelu (`home`). Wspólne dla logo i MiSKi („wróć”). */
export function goBackInApp(router: RouterLike, home: string) {
  const t = backTarget(load(), home)
  if (t === 'back') router.back()
  else router.push(t)
}
