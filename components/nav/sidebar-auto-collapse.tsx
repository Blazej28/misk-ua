'use client'

import { useEffect } from 'react'
import { useSidebar } from '@/components/ui/sidebar'

/** Poniżej tej szerokości okna menu boczne zwija się samo, żeby panel mieścił się bez przewijania w bok. */
const NARROW = '(max-width: 1279px)'

/**
 * Laptopy ze skalowaniem Windows 125–150% i starsze monitory mają ok. 1000–1250 px szerokości widoku:
 * otwarte menu (16rem) zabiera wtedy ćwierć ekranu. Zwijamy je przy wejściu i gdy okno się zwęzi,
 * rozwijamy, gdy znów jest szeroko. Przycisk w nagłówku dalej działa ręcznie.
 */
export function SidebarAutoCollapse() {
  const { setOpen } = useSidebar()
  useEffect(() => {
    const mq = window.matchMedia(NARROW)
    if (mq.matches) setOpen(false)
    const onChange = (e: MediaQueryListEvent) => setOpen(!e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}
