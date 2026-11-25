'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/lib/context'
import { setActivityPage, startActivityTracking } from '@/lib/activity/tracker'

/** Zlicza wejścia i czas na panelach. Superadmin nie jest liczony (niewidoczny dla klientów). */
export function ActivityTracker() {
  const { currentUser } = useAuth()
  const { activeCompany } = useApp()
  const pathname = usePathname()
  const skip = !currentUser || currentUser.role === 'super_admin'

  useEffect(() => {
    if (skip) return
    return startActivityTracking()
  }, [skip])

  useEffect(() => {
    if (skip || !pathname) return
    setActivityPage(pathname, activeCompany?.id ?? null)
  }, [skip, pathname, activeCompany?.id])

  return null
}
