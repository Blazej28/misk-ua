'use client'

import { toast } from 'sonner'
import { reportUserError } from '@/lib/errors/report-client'

/** Po ilu minutach ekran sam ponawia pobieranie, gdy KSeF nie odpowiadał (kolejne próby). */
const RETRY_AFTER_MS = [2 * 60_000, 5 * 60_000]
const pending = new Set<string>()

/**
 * KSeF (serwery MF) nie odpowiedział: żółty komunikat zamiast czerwonego błędu, zapis do dziennika błędów
 * użytkowników (/nimda/bledy) i ciche ponowienie pobierania po 2 i 5 minutach (od ostatnio pobranej faktury).
 * Gdy się uda, pokazuje wynik i odświeża otwarte listy (zdarzenie „ksef-synced”).
 */
export function handleKsefUnavailable(companyId: string, message?: string, opts: { quiet?: boolean } = {}) {
  reportUserError(message || 'KSeF chwilowo nie odpowiada', 'toast', { rodzaj: 'KSeF nie odpowiada' })
  if (!opts.quiet) {
    toast.warning('KSeF chwilowo nie odpowiada', {
      description:
        'To przerwa po stronie serwerów Ministerstwa Finansów. Spróbujemy ponownie za kilka minut – nic nie trzeba robić. Połączenie z bankiem działa niezależnie.',
      duration: 12000,
    })
  }
  if (pending.has(companyId)) return
  pending.add(companyId)
  void retry(companyId, 0, opts.quiet === true)
}

async function retry(companyId: string, attempt: number, quiet: boolean) {
  await new Promise(r => setTimeout(r, RETRY_AFTER_MS[attempt]))
  let json: { status?: string; created?: number; unavailable?: boolean } = {}
  try {
    const res = await fetch('/api/ksef/inbox/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: companyId, mode: 'recent' }),
    })
    json = await res.json().catch(() => ({}))
  } catch {
    json = { unavailable: true }
  }
  if (json.unavailable && attempt + 1 < RETRY_AFTER_MS.length) return retry(companyId, attempt + 1, quiet)
  pending.delete(companyId)
  if (json.status === 'ok' || json.status === 'partial') {
    if (json.created) {
      toast.success(`KSeF znów działa – pobrano ${json.created} nowych faktur`)
      window.dispatchEvent(new CustomEvent('ksef-synced'))
    } else if (!quiet) toast.success('KSeF znów działa – brak nowych faktur')
  } else if (json.unavailable && !quiet) {
    toast.warning('KSeF nadal nie odpowiada', {
      description:
        'Faktury pobiorą się same przy następnym wejściu do aplikacji albo rano. Możesz też spróbować później przyciskiem „Pobierz z KSeF”.',
      duration: 12000,
    })
  }
}
