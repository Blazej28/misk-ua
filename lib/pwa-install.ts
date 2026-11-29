'use client'

import { useEffect, useState } from 'react'

/**
 * Instalacja programu jako aplikacji (PWA).
 * Chrome i Edge wysyłają zdarzenie `beforeinstallprompt` zaraz po wejściu na stronę,
 * często zanim użytkownik otworzy Integracje. Dlatego łapiemy je globalnie
 * (komponent InstallPromptCatcher w głównym layoucie) i trzymamy tutaj.
 */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>
}

let deferred: BeforeInstallPromptEvent | null = null
let installedNow = false
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

export function captureInstallPrompt(e: Event) {
  e.preventDefault()
  deferred = e as BeforeInstallPromptEvent
  notify()
}

export function markInstalled() {
  deferred = null
  installedNow = true
  notify()
}

/** Okno zainstalowanej aplikacji (także minimal-ui, którego używamy na komputerze). */
export function isInstalledWindow(): boolean {
  if (typeof window === 'undefined') return false
  if ((window.navigator as Navigator & { standalone?: boolean }).standalone === true) return true
  return ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(
    (m) => window.matchMedia?.(`(display-mode: ${m})`).matches,
  )
}

export type Platform = 'ios' | 'android' | 'desktop'

export function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'desktop'
  const ua = navigator.userAgent
  // iPadOS udaje Maca – rozpoznajemy go po ekranie dotykowym
  const iPadOS = /Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1
  if (/iPhone|iPad|iPod/.test(ua) || iPadOS) return 'ios'
  if (/Android/.test(ua)) return 'android'
  return 'desktop'
}

/** Na iPhonie instalować da się tylko z Safari (w iOS 16.4+ także z innych przeglądarek przez Udostępnij). */
export function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  return detectPlatform() === 'ios' && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua)
}

export function useInstallPrompt() {
  const [, setTick] = useState(0)
  const [installed, setInstalled] = useState(false)
  useEffect(() => {
    const update = () => {
      setInstalled(installedNow || isInstalledWindow())
      setTick((t) => t + 1)
    }
    update()
    listeners.add(update)
    const mq = window.matchMedia?.('(display-mode: standalone)')
    mq?.addEventListener?.('change', update)
    return () => {
      listeners.delete(update)
      mq?.removeEventListener?.('change', update)
    }
  }, [])

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const e = deferred
    if (!e) return 'unavailable'
    await e.prompt()
    const { outcome } = await e.userChoice
    deferred = null
    if (outcome === 'accepted') markInstalled()
    else notify()
    return outcome
  }

  return { canPrompt: !!deferred, installed, install }
}
