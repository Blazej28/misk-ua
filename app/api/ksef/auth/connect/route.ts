import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { runConnectAction } from '@/lib/ksef/client-connect'

// Po zalogowaniu klienta: token firmy + test połączenia tym tokenem
export const maxDuration = 60

/**
 * POST /api/ksef/auth/connect – okno „Połącz z KSeF” dla zalogowanej osoby z uprawnieniem KSeF.
 * Body: { company_id, for?: 'me', action: 'start' | 'submit_signed' | 'submit_token' | 'submit_certificate' | 'status', ... }
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  // for: 'me' – „Mój token KSeF”: każda osoba w firmie tworzy token dla siebie (bez uprawnienia KSeF w MiSK)
  const forMe = body?.for === 'me'
  // for: 'manage' – „Uprawnienia w KSeF”: podgląd i odebranie uprawnień (właściciel / administrator)
  const manage = body?.for === 'manage'
  const g = await requireCompanyAccess(body?.company_id, {
    ...(forMe || manage ? {} : { permission: 'ksef' }),
    write: true,
  })
  if (g.error) return g.error
  if (manage && !(g.access.isSuperAdmin || g.access.role === 'company_owner' || g.access.role === 'company_admin')) {
    return NextResponse.json(
      { error: 'Uprawnienia w KSeF sprawdza i odbiera właściciel albo administrator firmy' },
      { status: 403 },
    )
  }
  const { data: company } = await createServiceRoleClient()
    .from('companies')
    .select('id, nip')
    .eq('id', body.company_id)
    .maybeSingle()
  const nip = String(company?.nip ?? '').replace(/\D/g, '')
  if (!company || nip.length !== 10) return NextResponse.json({ error: 'Firma nie ma poprawnego NIP' }, { status: 400 })
  const u = g.access.user
  const r = await runConnectAction(
    body,
    company.id,
    nip,
    { id: String(u.id), name: u.name ?? u.email ?? null },
    { forMe, manage },
  )
  return NextResponse.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } })
}
