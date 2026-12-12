import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { logCompanyEvent, requireSuperAdmin } from '@/lib/company-lifecycle'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * Panel superadmina: podmioty usunięte przez właścicieli.
 *
 * GET  → lista usuniętych firm (kto, kiedy, do kiedy trzymamy dane) + historia decyzji
 * POST { action: 'restore', companyId }
 *      { action: 'set-retention', companyId, retainUntil }   // data ISO (YYYY-MM-DD)
 *      { action: 'purge', companyId, confirmNip }            // trwałe usunięcie, wymaga wpisania NIP
 */

export async function GET() {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const supabase = createServiceRoleClient()

  const { data: companies, error } = await supabase
    .from('companies')
    .select('id, name, nip, city, deleted_at, deleted_by, deleted_reason, retain_until')
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })
  if (error) return NextResponse.json({ success: false, error: safeErrorText(error?.message) }, { status: 500 })

  const ids = (companies ?? []).map(c => c.id)
  const userIds = [...new Set((companies ?? []).map(c => c.deleted_by).filter(Boolean))] as string[]

  const [usersRes, membersRes, salesRes, ksefRes, eventsRes] = await Promise.all([
    userIds.length
      ? supabase.from('users').select('id, name, email').in('id', userIds)
      : Promise.resolve({ data: [] as { id: string; name: string; email: string }[] }),
    ids.length
      ? supabase.from('company_users').select('company_id').in('company_id', ids)
      : Promise.resolve({ data: [] as { company_id: string }[] }),
    ids.length
      ? supabase.from('sales_invoices').select('company_id').in('company_id', ids)
      : Promise.resolve({ data: [] as { company_id: string }[] }),
    ids.length
      ? supabase.from('ksef_imported_invoices').select('company_id').in('company_id', ids)
      : Promise.resolve({ data: [] as { company_id: string }[] }),
    supabase
      .from('company_admin_events')
      .select('id, company_id, company_name, company_nip, action, actor_name, details, created_at')
      .in('action', ['deleted', 'restored', 'retention_set', 'purged'])
      .order('created_at', { ascending: false })
      .limit(100),
  ])

  const count = (rows: { company_id: string }[] | null | undefined) => {
    const m = new Map<string, number>()
    for (const r of rows ?? []) m.set(r.company_id, (m.get(r.company_id) ?? 0) + 1)
    return m
  }
  const members = count(membersRes.data)
  const sales = count(salesRes.data)
  const ksef = count(ksefRes.data)
  const usersById = new Map((usersRes.data ?? []).map(u => [u.id, u]))

  // Rola osoby, która usunęła firmę (z historii; zapisywana przy usuwaniu)
  const removerRole = new Map<string, string>()
  for (const e of [...(eventsRes.data ?? [])].reverse()) {
    const r = (e.details as { actor_role?: string } | null)?.actor_role
    if (e.action === 'deleted' && r) removerRole.set(e.company_id, r)
  }

  return NextResponse.json({
    success: true,
    companies: (companies ?? []).map(c => ({
      ...c,
      deleted_by_user: c.deleted_by ? usersById.get(c.deleted_by) ?? null : null,
      deleted_by_role: removerRole.get(c.id) ?? null,
      members: members.get(c.id) ?? 0,
      sales_invoices: sales.get(c.id) ?? 0,
      ksef_invoices: ksef.get(c.id) ?? 0,
    })),
    events: eventsRes.data ?? [],
  })
}

export async function POST(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const admin = { id: guard.user.id, name: guard.user.name }

  let body: { action?: string; companyId?: string; retainUntil?: string; confirmNip?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ success: false, error: 'Nieprawidłowe żądanie' }, { status: 400 })
  }
  const { action, companyId } = body
  if (!companyId) return NextResponse.json({ success: false, error: 'Brak companyId' }, { status: 400 })

  const supabase = createServiceRoleClient()
  const { data: company } = await supabase
    .from('companies')
    .select('id, name, nip, deleted_at, retain_until')
    .eq('id', companyId)
    .maybeSingle()
  if (!company) return NextResponse.json({ success: false, error: 'Firma nie znaleziona' }, { status: 404 })
  if (!company.deleted_at) {
    return NextResponse.json({ success: false, error: 'Ta firma nie jest usunięta' }, { status: 409 })
  }

  switch (action) {
    case 'restore': {
      const { error } = await supabase
        .from('companies')
        .update({
          deleted_at: null,
          deleted_by: null,
          deleted_reason: null,
          retain_until: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', companyId)
      if (error) return NextResponse.json({ success: false, error: safeErrorText(error?.message) }, { status: 500 })
      await logCompanyEvent({ company, action: 'restored', actor: admin })
      return NextResponse.json({ success: true })
    }

    case 'set-retention': {
      const d = body.retainUntil ? new Date(body.retainUntil) : null
      if (!d || Number.isNaN(d.getTime())) {
        return NextResponse.json({ success: false, error: 'Podaj poprawną datę' }, { status: 400 })
      }
      // koniec wskazanego dnia
      d.setUTCHours(23, 59, 59, 0)
      const { error } = await supabase
        .from('companies')
        .update({ retain_until: d.toISOString(), updated_at: new Date().toISOString() })
        .eq('id', companyId)
      if (error) return NextResponse.json({ success: false, error: safeErrorText(error?.message) }, { status: 500 })
      await logCompanyEvent({
        company,
        action: 'retention_set',
        actor: admin,
        details: { from: company.retain_until, to: d.toISOString() },
      })
      return NextResponse.json({ success: true })
    }

    case 'purge': {
      const typed = (body.confirmNip ?? '').replace(/\D/g, '')
      const expected = (company.nip ?? '').replace(/\D/g, '')
      const confirmed = expected ? typed === expected : (body.confirmNip ?? '').trim() === company.name
      if (!confirmed) {
        return NextResponse.json(
          { success: false, error: expected ? 'Wpisany NIP nie zgadza się z NIP firmy' : 'Wpisz dokładną nazwę firmy' },
          { status: 400 },
        )
      }
      // Wpis do historii przed usunięciem (historia nie ma klucza obcego, więc zostaje)
      await logCompanyEvent({
        company,
        action: 'purged',
        actor: admin,
        details: { deleted_at: company.deleted_at, retain_until: company.retain_until },
      })
      // Powiązane tabele mają ON DELETE CASCADE
      const { error } = await supabase.from('companies').delete().eq('id', companyId)
      if (error) return NextResponse.json({ success: false, error: safeErrorText(error?.message) }, { status: 500 })
      return NextResponse.json({ success: true })
    }

    default:
      return NextResponse.json({ success: false, error: 'Nieznana akcja' }, { status: 400 })
  }
}
