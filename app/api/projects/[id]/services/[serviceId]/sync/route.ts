import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { loadService, syncService } from '@/lib/it-projects/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** Odstęp między ręcznymi pobraniami: Amazon liczy za zapytanie, a inne portale mają limity. */
const MIN_GAP_MS = 60_000

/** POST …/sync — „Pobierz teraz”: koszty z portalu zapisanym kluczem. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string; serviceId: string }> }) {
  const { id, serviceId } = await params
  const s = await loadService(id, serviceId)
  if (!s) return apiError(404, 'not_found')
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  if (s.last_sync_at && Date.now() - Date.parse(s.last_sync_at) < MIN_GAP_MS)
    return NextResponse.json({ error: 'Koszty były pobierane przed chwilą. Spróbuj za minutę.' }, { status: 429 })
  const r = await syncService(s)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 })
  return NextResponse.json(r)
}
