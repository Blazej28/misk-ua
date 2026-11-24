import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'

export const dynamic = 'force-dynamic'

const MANUAL = ['to_sign', 'signed', 'scanned', null] as const

/**
 * PATCH { worker_id, status } → ręczna zmiana stanu podpisu umowy:
 * 'to_sign' (do podpisu), 'signed' (podpisana przez obie strony, czeka na skan), 'scanned', null (nie śledź).
 */
export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const workerId = typeof body.worker_id === 'string' ? body.worker_id : null
  if (!workerId) return jsonError(400, 'Brak osoby')
  const status = (body.status ?? null) as (typeof MANUAL)[number]
  if (!MANUAL.includes(status)) return jsonError(400, 'Nieznany stan podpisu')
  const supabase = createServiceRoleClient()
  const { data: w } = await supabase.from('attendance_workers').select('id, company_id').eq('id', workerId).maybeSingle()
  if (!w) return jsonError(404, 'Nie znaleziono osoby')
  const auth = await requireHrAccess(w.company_id as string)
  if (auth.error) return auth.error
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('attendance_workers')
    .update({
      contract_sign_status: status,
      contract_sign_since: status ? now : null,
      contract_sign_reminder_sent_at: null,
      updated_at: now,
    })
    .eq('id', workerId)
    .eq('company_id', w.company_id)
  if (error) return jsonError(500, 'Nie udało się zapisać stanu podpisu')
  return NextResponse.json({ success: true })
}
