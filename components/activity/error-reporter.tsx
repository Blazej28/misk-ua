'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/lib/context'
import { installErrorReporting, setErrorContext } from '@/lib/errors/report-client'

/** Zapisuje błędy, które widzi zalogowana osoba (czerwone komunikaty, błędy strony) – podgląd w /nimda/bledy. */
export function ErrorReporter() {
  const { currentUser } = useAuth()
  const { activeCompany } = useApp()
  const pathname = usePathname()
  const on = !!currentUser

  useEffect(() => {
    if (!on) return
    return installErrorReporting()
  }, [on])

  useEffect(() => {
    setErrorContext(pathname ?? '', activeCompany?.id ?? null)
  }, [pathname, activeCompany?.id])

  return null
}
