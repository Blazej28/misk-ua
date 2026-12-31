'use client'

import { useCallback } from 'react'
import { useAuth } from '@/lib/auth'
import type { FeatureFlag } from './core'

/**
 * Stan flagi w przeglądarce (przychodzi z sesją, więc ekran nie miga przy otwieraniu).
 * set() zapisuje wybór osoby i odświeża sesję; rzuca błąd, gdy zapis się nie udał.
 */
export function useFeature(flag: FeatureFlag) {
  const { currentUser, refreshUser } = useAuth()
  const state = currentUser?.features?.[flag]
  const set = useCallback(
    async (enabled: boolean) => {
      const res = await fetch('/api/user/features', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flag, enabled }),
      })
      if (!res.ok) {
        const json = await res.json().catch(() => ({}))
        throw new Error(json.error || 'Nie udało się zapisać wyboru')
      }
      await refreshUser()
    },
    [flag, refreshUser],
  )
  return { on: state?.on ?? false, canSwitch: state?.canSwitch ?? false, set }
}
