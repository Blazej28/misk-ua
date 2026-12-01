import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { runConnectAction } from '@/lib/ksef/client-connect'

// Po zalogowaniu klienta: nadanie uprawnień + test połączenia naszym certyfikatem
export const maxDuration = 60

/**
 * POST /api/ksef/auth/connect – okno „Połącz z KSeF” dla zalogowanej osoby z uprawnieniem KSeF.
 * Body: { company_id, action: 'start' | 'submit_signed' | 'submit_token' | 'submit_certificate' | 'status', ... }
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const g = await requireCompanyAccess(body?.company_id, { permission: 'ksef' })
  if (g.error) return g.error
  const { data: company } = await createServiceRoleClient()
    .from('companies')
    .select('id, nip')
    .eq('id', body.company_id)
    .maybeSingle()
  const nip = String(company?.nip ?? '').replace(/\D/g, '')
  if (!company || nip.length !== 10) return NextResponse.json({ error: 'Firma nie ma poprawnego NIP' }, { status: 400 })
  const r = await runConnectAction(body, company.id, nip)
  return NextResponse.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } })
}
