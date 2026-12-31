'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Etap 3 MiSKi-asystentki: „Okno na wierzchu” – czat MiSKi w osobnym małym oknie przeglądarki, które zostaje nad
 * innymi programami (Document Picture-in-Picture, Chrome i Edge na komputerze). Okno renderuje ten sam komponent
 * czatu przez portal, więc rozmowa, głos i akcje działają jak w okienku na stronie; „Otwórz ekran” zmienia kartę aplikacji.
 * Plik identyczny w PL, SK i UA.
 */

interface DocumentPip {
  requestWindow(opts?: {
    width?: number
    height?: number
    disallowReturnToOpener?: boolean
    preferInitialWindowPlacement?: boolean
  }): Promise<Window>
  window: Window | null
}

const pipApi = (): DocumentPip | null => {
  if (typeof window === 'undefined') return null
  const api = (window as unknown as { documentPictureInPicture?: DocumentPip }).documentPictureInPicture
  // w ramce (np. podgląd w innym serwisie) przeglądarka i tak odmówi
  return api && window.top === window.self ? api : null
}

export const pipSupported = () => !!pipApi() && !window.matchMedia('(max-width: 1023px)').matches

/** Kopiuje style strony (Tailwind, czcionki) i motyw (jasny / ciemny) do okna na wierzchu. */
function copyPageLook(target: Document) {
  const base = target.createElement('base')
  base.href = `${location.origin}/`
  target.head.appendChild(base)
  for (const node of Array.from(document.head.querySelectorAll('link[rel="stylesheet"], style'))) {
    target.head.appendChild(node.cloneNode(true))
  }
  // style dodane z JS (np. przez bibliotekę), których nie ma jako <style>
  for (const sheet of Array.from(document.styleSheets)) {
    if (sheet.ownerNode) continue
    try {
      const style = target.createElement('style')
      style.textContent = Array.from(sheet.cssRules)
        .map(r => r.cssText)
        .join('\n')
      target.head.appendChild(style)
    } catch {
      /* arkusz z innej domeny – pomijamy */
    }
  }
  const syncTheme = () => {
    target.documentElement.className = document.documentElement.className
    target.documentElement.setAttribute('style', document.documentElement.getAttribute('style') ?? '')
    target.documentElement.lang = document.documentElement.lang
  }
  syncTheme()
  const obs = new MutationObserver(syncTheme)
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'lang'] })
  target.body.className = 'h-full overflow-hidden bg-background text-foreground antialiased'
  target.documentElement.style.height = '100%'
  return () => obs.disconnect()
}

/**
 * Okno na wierzchu dla czatu MiSKi. `container` – element w tym oknie, do którego czat renderuje się portalem
 * (null = czat na stronie jak dotąd). `onClosed` – okno zamknięte krzyżykiem systemu albo przez `close()`.
 */
export function useMiskaPip(onClosed?: () => void) {
  const [supported, setSupported] = useState(false)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const win = useRef<Window | null>(null)
  const closedCb = useRef(onClosed)
  closedCb.current = onClosed

  useEffect(() => setSupported(pipSupported()), [])

  const open = useCallback(async (title: string): Promise<boolean> => {
    const api = pipApi()
    if (!api) return false
    if (win.current && !win.current.closed) {
      win.current.focus()
      return true
    }
    let w: Window
    try {
      w = await api.requestWindow({ width: 380, height: 620 })
    } catch {
      return false
    }
    const stopTheme = copyPageLook(w.document)
    w.document.title = title
    const root = w.document.createElement('div')
    root.className = 'h-full'
    w.document.body.appendChild(root)
    win.current = w
    setContainer(root)
    w.addEventListener(
      'pagehide',
      () => {
        stopTheme()
        win.current = null
        setContainer(null)
        closedCb.current?.()
      },
      { once: true },
    )
    return true
  }, [])

  const close = useCallback(() => {
    const w = win.current
    if (w && !w.closed) w.close()
  }, [])

  // zamknięcie albo przeładowanie strony aplikacji zamyka też okno na wierzchu
  useEffect(() => () => win.current?.close(), [])

  return { supported, container, active: !!container, open, close }
}
