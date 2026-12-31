'use client'

import { useEffect } from 'react'
import { useAuth } from '@/lib/auth'
import { sameFlags } from '@/lib/feature-flags/core'

const EVERY_MS = 60_000

/**
 * Powrót do otwartej karty: sprawdza, czy przełączniki widoków się nie zmieniły (awaryjne wyłączenie przez
 * superadmina, wybór układu na innym urządzeniu). Najwyżej raz na minutę i tylko przy powrocie do karty.
 */
export function FeatureSync() {
  const { currentUser, refreshUser } = useAuth()
  const features = currentUser?.features
  useEffect(() => {
    let last = Date.now()
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < EVERY_MS) return
      last = Date.now()
      try {
        const r = await fetch('/api/user/features', { cache: 'no-store' })
        if (r.ok && !sameFlags((await r.json()).features, features)) await refreshUser()
      } catch {
        /* offline: sprawdzimy przy następnym powrocie */
      }
    }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [features, refreshUser])
  return null
}
