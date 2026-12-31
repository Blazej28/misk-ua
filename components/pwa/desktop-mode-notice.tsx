'use client'

import { useEffect, useState } from 'react'

const HIDE_KEY = 'desktop-mode-notice-hidden'

/**
 * Telefon z włączoną „Wersją na komputer” (Chrome na Androidzie) ignoruje dopasowanie do ekranu
 * i rysuje stronę na szerokości ok. 980 px: panel wygląda na ucięty z lewej i prawej, a dolne menu znika.
 * Strona nie może tego wyłączyć sama, więc pokazujemy krótką podpowiedź, jak to wyłączyć.
 * Liczy się jak szeroki jest widok względem ekranu telefonu, a nie nazwa przeglądarki.
 *
 * „Rozumiem” chowa podpowiedź na stałe na tym urządzeniu (localStorage). Wcześniej był to sessionStorage,
 * który ginie przy logowaniu w nowej karcie, z linku w mailu albo w zainstalowanej aplikacji,
 * więc podpowiedź wracała po każdym logowaniu.
 */
export function isForcedDesktopViewport(): boolean {
  if (typeof window === 'undefined') return false
  const touch = (navigator.maxTouchPoints ?? 0) > 0
  const phone = Math.min(window.screen.width, window.screen.height)
  if (!touch || !phone || phone >= 600) return false
  return document.documentElement.clientWidth > phone * 1.4
}

export function DesktopModeNotice() {
  const [scale, setScale] = useState<number | null>(null)

  useEffect(() => {
    try {
      if (localStorage.getItem(HIDE_KEY) === '1') return
    } catch {
      /* tryb prywatny */
    }
    const check = () => {
      if (!isForcedDesktopViewport()) return setScale(null)
      // Strona jest pomniejszona do szerokości telefonu: tyle razy powiększamy napis, żeby był czytelny
      const phone = Math.min(window.screen.width, window.screen.height)
      setScale(Math.min(3, document.documentElement.clientWidth / phone))
    }
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  if (!scale) return null

  const hide = () => {
    setScale(null)
    try {
      localStorage.setItem(HIDE_KEY, '1')
    } catch {
      /* tryb prywatny */
    }
  }

  return (
    <div
      role="alert"
      className="sticky top-0 z-[100] border-b border-amber-500/50 bg-amber-50 text-amber-950 shadow-md print:hidden"
      style={{ fontSize: `${14 * scale}px`, lineHeight: 1.35, padding: `${10 * scale}px ${14 * scale}px` }}
    >
      <p style={{ fontWeight: 600 }}>Telefon pokazuje „Wersję na komputer”, dlatego panel jest za szeroki.</p>
      <p style={{ marginTop: `${4 * scale}px` }}>
        Wyłącz ją: menu ⋮ przeglądarki → odznacz „Wersja na komputer”. Jeśli tam jej nie ma: Chrome → Ustawienia →
        Ustawienia witryn → Wersja na komputer → wyłącz. Panel sam dopasuje się do ekranu.
      </p>
      <button
        type="button"
        onClick={hide}
        className="rounded-md bg-amber-900 font-semibold text-white"
        style={{ marginTop: `${8 * scale}px`, padding: `${6 * scale}px ${12 * scale}px` }}
      >
        Rozumiem
      </button>
    </div>
  )
}
