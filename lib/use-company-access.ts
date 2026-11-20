'use client'

import { useEffect, useState } from 'react'
import type { Permission, ViewArea } from '@/lib/team'

export interface MyCompanyAccess {
  role: string | null
  isSuperAdmin: boolean
  permissions: Permission[]
  view: Record<ViewArea, boolean>
}

const cache = new Map<string, MyCompanyAccess>()

/**
 * Co zalogowana osoba może oglądać w danej firmie (do ukrywania menu i sekcji pulpitu).
 * Zwraca null, dopóki nie wiadomo. Serwer i tak sprawdza dostęp w każdej trasie API.
 */
export function useCompanyAccess(companyId: string | null | undefined): MyCompanyAccess | null {
  const [access, setAccess] = useState<MyCompanyAccess | null>(() => (companyId ? cache.get(companyId) ?? null : null))

  useEffect(() => {
    if (!companyId) {
      setAccess(null)
      return
    }
    setAccess(cache.get(companyId) ?? null)
    let cancelled = false
    fetch(`/api/user/company-access?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((d: MyCompanyAccess | null) => {
        if (!d || cancelled) return
        cache.set(companyId, d)
        setAccess(d)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [companyId])

  return access
}
