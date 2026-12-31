'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { handleKsefUnavailable } from '@/lib/ksef/unavailable-client'

const EVERY_MS = 15 * 60 * 1000

/**
 * Pobiera w tle z KSeF nowe faktury (sprzedaż i zakupy) wybranej firmy — od ostatnio pobranej —
 * po wejściu do aplikacji i przy każdym wejściu w Panel klienta. Najwyżej co 15 minut na firmę:
 * pilnuje tego przeglądarka (bez zbędnych zapytań) i serwer (także dla innych urządzeń i osób).
 * Gdy przyjdą nowe faktury, pokazuje krótki komunikat i odświeża otwarte listy (zdarzenie „ksef-synced”).
 */
export function KsefDailySync() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const pathname = usePathname()
  const onPanel = pathname === '/client'

  useEffect(() => {
    if (!companyId) return
    const key = `ksef-auto-sync:${companyId}`
    try {
      const last = Number(localStorage.getItem(key)) || 0
      if (Date.now() - last < EVERY_MS) return
      localStorage.setItem(key, String(Date.now()))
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
    // onPanel: każde wejście w Panel klienta sprawdza ponownie (z limitem 15 minut)
  }, [companyId, onPanel])

  return null
}
