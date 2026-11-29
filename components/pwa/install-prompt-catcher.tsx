'use client'

import { useEffect } from 'react'
import { captureInstallPrompt, markInstalled } from '@/lib/pwa-install'
import { registerServiceWorker } from '@/lib/push/client'

/** Łapie propozycję instalacji z Chrome/Edge, żeby przycisk „Zainstaluj” działał na każdej stronie. */
export function InstallPromptCatcher() {
  useEffect(() => {
    window.addEventListener('beforeinstallprompt', captureInstallPrompt)
    window.addEventListener('appinstalled', markInstalled)
    // service worker pomaga przeglądarce uznać stronę za aplikację i obsługuje powiadomienia
    registerServiceWorker()
    return () => {
      window.removeEventListener('beforeinstallprompt', captureInstallPrompt)
      window.removeEventListener('appinstalled', markInstalled)
    }
  }, [])
  return null
}
