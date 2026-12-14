'use client'

import { useEffect } from 'react'
import { handlesOwnKeys, innerScrollerCanTake, modalOpen, scrollDocument, scrollKeyAction } from '@/lib/keyboard-scroll'

/**
 * Strzałki / PageUp / PageDown / Home / End / spacja zawsze przewijają stronę, także w Safari po
 * kliknięciu w pasek zakładek, tabelę czy kartę z własnym przewijaniem. Szczegóły: lib/keyboard-scroll.ts.
 */
export function KeyboardScroll() {
  useEffect(() => {
    let lastPointer: Element | null = null
    const onPointerDown = (e: PointerEvent) => {
      lastPointer = e.target instanceof Element ? e.target : null
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return
      const action = scrollKeyAction(e)
      if (!action) return
      const target = e.target instanceof Element ? e.target : null
      if (handlesOwnKeys(target, e.key)) return
      if (modalOpen(document)) return
      const active = document.activeElement
      const start =
        active && active !== document.body && active !== document.documentElement
          ? active
          : lastPointer?.isConnected
            ? lastPointer
            : null
      // Kliknięty (nie fokusowany) przycisk nie reaguje na spację – sprawdzamy tylko pola/menu/listy
      if (start !== target && handlesOwnKeys(start, '')) return
      if (innerScrollerCanTake(start, action.dir)) return
      if (scrollDocument(window, action, e.repeat)) e.preventDefault()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])
  return null
}
