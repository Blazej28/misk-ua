import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { parseWithAi } from '@/lib/hr/attendance/ai'
import { parsePeriod } from '@/lib/hr/attendance/calendar'
import { monthBounds, obligedDays } from '@/lib/hr/payroll-engine'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Tekst wklejony lub podyktowany („Herus 80, Popov 48 od 15-go…”) → wiersze miesiąca. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const auth = await requireHrAccess(body?.company_id, { write: false })
  if (auth.error) return auth.error
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  const period = typeof body.period === 'string' ? body.period : ''
  if (!text) return jsonError(400, 'Wpisz listę osób i godzin')
  if (text.length > 8000) return jsonError(400, 'Tekst jest za długi')
  if (!parsePeriod(period)) return apiError(400, 'invalid_month')
  const supabase = createServiceRoleClient()
  const { data: workers } = await supabase
    .from('attendance_workers')
    .select('id, first_name, last_name, default_hours')
    .eq('company_id', body.company_id)
    .eq('active', true)
    .neq('contract_type', 'b2b') // podwykonawcy B2B nie trafiają na listy ani rachunki
  if (!workers?.length) return jsonError(400, 'Najpierw dodaj osoby do kartoteki')
  // „pełny etat” to wymiar czasu pracy: święto w sobotę też go obniża (np. grudzień 2026: 160 h)
  const mb = monthBounds(period)
  const result = await parseWithAi(text, workers, obligedDays(mb.from, mb.to) * 8)
  return NextResponse.json(result)
}
