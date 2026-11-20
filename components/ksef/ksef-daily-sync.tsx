'use client'

import { useEffect } from 'react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'

const day = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })

/**
 * Raz dziennie po zalogowaniu pobiera z KSeF nowe faktury (sprzedaż i zakupy)
 * dla wybranej firmy — od ostatnio pobranej. Serwer pilnuje, by nie robić tego
 * częściej niż raz dziennie (także z innych urządzeń).
 */
export function KsefDailySync() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id

  useEffect(() => {
    if (!companyId) return
    const key = `ksef-daily-sync:${companyId}`
    try {
      if (localStorage.getItem(key) === day()) return
      localStorage.setItem(key, day())
    } catch {}
    fetch('/api/ksef/inbox/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: companyId, mode: 'recent', auto: true }),
    })
      .then(r => r.json())
      .then(json => {
        if (json?.created > 0) {
          toast.success(`Pobrano z KSeF ${json.created} nowych faktur`)
          window.dispatchEvent(new CustomEvent('ksef-synced'))
        }
      })
      .catch(() => {})
  }, [companyId])

  return null
}
