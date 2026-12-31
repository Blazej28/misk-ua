import { apiError } from '@/lib/http/api-errors'
import { queueCompanyFilesDeletion } from '@/lib/storage/delete-queue'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { logCompanyEvent, requireSuperAdmin } from '@/lib/company-lifecycle'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { APP_TIME_ZONE } from '@/lib/country'
import { rowsIn } from '@/lib/supabase/fetch-all'
import { MAX_ATTEMPTS } from '@/lib/events/outbox'

/**
 * Trwałe usuwanie firm na prośbę właściciela (włączone 22.12.2026, polityka prywatności pkt 7: do 30 dni od prośby).
 * Usuwa tylko superadmin, ręcznie, po wpisaniu NIP; misk_purge_company (migracja 475) czyści też tabele z company_id
 * bez klucza obcego. Wyłącznik: zmienna MISK_COMPANY_PURGE_ENABLED inna niż 1.
 */
function purgeEnabled(): boolean {
  return process.env.MISK_COMPANY_PURGE_ENABLED === '1'
}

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
  if (error)
    return NextResponse.json(
      { success: false, error: safeErrorText(error?.message) },
      { status: safeErrorStatus(error?.message) },
    )

  const ids = (companies ?? []).map(c => c.id)
  const userIds = [...new Set((companies ?? []).map(c => c.deleted_by).filter(Boolean))] as string[]

  const [usersRes, membersRes, salesRes, ksefRes, eventsRes, filesRes] = await Promise.all([
    userIds.length
      ? rowsIn(userIds, part => supabase.from('users').select('id, name, email').in('id', part))
      : Promise.resolve({ data: [] as { id: string; name: string; email: string }[] }),
    ids.length
      ? rowsIn(ids, part => supabase.from('company_users').select('company_id').in('company_id', part))
      : Promise.resolve({ data: [] as { company_id: string }[] }),
    ids.length
      ? rowsIn(ids, part => supabase.from('sales_invoices').select('company_id').in('company_id', part))
      : Promise.resolve({ data: [] as { company_id: string }[] }),
    ids.length
      ? rowsIn(ids, part => supabase.from('ksef_imported_invoices').select('company_id').in('company_id', part))
      : Promise.resolve({ data: [] as { company_id: string }[] }),
    supabase
      .from('company_admin_events')
      .select('id, company_id, company_name, company_nip, action, actor_name, details, created_at')
      .in('action', ['deleted', 'restored', 'retention_set', 'purged'])
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('domain_events')
      .select('payload, attempts')
      .eq('type', 'company.files.delete')
      .is('processed_at', null)
      .limit(1000),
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

  // Pliki trwale usuniętych firm, które czekają jeszcze na usunięcie z magazynu
  const files = new Map(
    (filesRes.data ?? []).map(r => [
      (r.payload as { companyId?: string }).companyId,
      Number(r.attempts) >= MAX_ATTEMPTS ? 'stuck' : 'pending',
    ]),
  )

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
      deleted_by_user: c.deleted_by ? (usersById.get(c.deleted_by) ?? null) : null,
      deleted_by_role: removerRole.get(c.id) ?? null,
      members: members.get(c.id) ?? 0,
      sales_invoices: sales.get(c.id) ?? 0,
      ksef_invoices: ksef.get(c.id) ?? 0,
    })),
    events: (eventsRes.data ?? []).map(e => ({
      ...e,
      files: e.action === 'purged' ? (files.get(e.company_id) ?? null) : null,
    })),
    purgeEnabled: purgeEnabled(),
  })
}

export async function POST(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const admin = { id: guard.user.id, name: guard.user.name }

  let body: { action?: string; companyId?: string; retainUntil?: string; confirmNip?: string; reason?: string }
  try {
    body = await request.json()
  } catch {
    return apiError(400, 'invalid_request')
  }
  const { action, companyId } = body
  if (!companyId) return apiError(400, 'company_missing')

  const supabase = createServiceRoleClient()
  const { data: company } = await supabase
    .from('companies')
    .select('id, name, nip, deleted_at, retain_until')
    .eq('id', companyId)
    .maybeSingle()
  if (!company) return apiError(404, 'company_not_found')
  if (!company.deleted_at) {
    return NextResponse.json({ success: false, error: 'Ta firma nie jest usunięta' }, { status: 409 })
  }

  switch (action) {
    case 'restore': {
      // NIP może być już zajęty przez nowo założoną firmę (unikalny tylko wśród aktywnych) – czytelny komunikat
      if (company.nip) {
        const { data: clash } = await supabase
          .from('companies')
          .select('id, name')
          .eq('nip', company.nip)
          .is('deleted_at', null)
          .neq('id', companyId)
          .limit(1)
        if (clash?.length)
          return NextResponse.json(
            {
              success: false,
              error: `NIP ${company.nip} ma już aktywna firma „${clash[0].name}”. Najpierw wyjaśnij, która firma jest właściwa.`,
            },
            { status: 409 },
          )
      }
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
      if (error)
        return NextResponse.json(
          { success: false, error: safeErrorText(error?.message) },
          { status: safeErrorStatus(error?.message) },
        )
      await logCompanyEvent({ company, action: 'restored', actor: admin })
      return NextResponse.json({ success: true })
    }

    case 'set-retention': {
      const d = body.retainUntil ? new Date(body.retainUntil) : null
      if (!d || Number.isNaN(d.getTime())) {
        return NextResponse.json({ success: false, error: 'Podaj poprawną datę' }, { status: 400 })
      }
      // Data z przeszłości skracała przechowywanie do zera i od razu otwierała trwałe usunięcie (DEL-02, PLT-S02)
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: APP_TIME_ZONE }).format(new Date())
      if (d.toISOString().slice(0, 10) < today) {
        return NextResponse.json(
          { success: false, error: 'Termin przechowywania nie może być w przeszłości' },
          { status: 400 },
        )
      }
      // koniec wskazanego dnia
      d.setUTCHours(23, 59, 59, 0)
      const { error } = await supabase
        .from('companies')
        .update({ retain_until: d.toISOString(), updated_at: new Date().toISOString() })
        .eq('id', companyId)
      if (error)
        return NextResponse.json(
          { success: false, error: safeErrorText(error?.message) },
          { status: safeErrorStatus(error?.message) },
        )
      await logCompanyEvent({
        company,
        action: 'retention_set',
        actor: admin,
        details: { from: company.retain_until, to: d.toISOString() },
      })
      return NextResponse.json({ success: true })
    }

    case 'purge': {
      if (!purgeEnabled()) {
        return NextResponse.json(
          {
            success: false,
            error: 'Trwałe usuwanie firm jest wyłączone w ustawieniach. Dane firmy pozostają bez zmian.',
          },
          { status: 423 },
        )
      }
      const typed = (body.confirmNip ?? '').replace(/\D/g, '')
      const expected = (company.nip ?? '').replace(/\D/g, '')
      const confirmed = expected ? typed === expected : (body.confirmNip ?? '').trim() === company.name
      if (!confirmed) {
        return NextResponse.json(
          { success: false, error: expected ? 'Wpisany NIP nie zgadza się z NIP firmy' : 'Wpisz dokładną nazwę firmy' },
          { status: 400 },
        )
      }
      // Baza (migracja 415) sprawdza wszystko jeszcze raz w jednej transakcji: miękkie usunięcie, termin
      // przechowywania, NIP, firmę MiSK i dokumenty w okresie przechowywania ksiąg; zapisuje wpis do historii.
      // Powiązane tabele mają ON DELETE CASCADE – zwykłe DELETE firmy baza odrzuca.
      // Zlecenie usunięcia plików powstaje PRZED usunięciem danych: awaria magazynu albo przerwane żądanie nie zostawi
      // plików bez śladu, dokończy je cron /api/cron/zdarzenia (polityka prywatności obiecuje trwałe usunięcie, C-09)
      const files = await queueCompanyFilesDeletion(companyId)
      if (!files.queued) {
        return NextResponse.json(
          { success: false, error: 'Nie udało się zlecić usunięcia plików. Nic nie usunięto, spróbuj ponownie.' },
          { status: 503 },
        )
      }
      const { error } = await supabase.rpc('misk_purge_company', {
        p_company: companyId,
        p_actor_id: admin.id,
        p_actor_name: admin.name ?? null,
        p_confirm: body.confirmNip ?? '',
        p_legal_hold_reason: (body.reason ?? '').trim().slice(0, 500) || null,
      })
      if (error) {
        // Odmowa bazy = firma została. Przy innym błędzie nie wiadomo, więc zlecenie czeka: cron sprawdzi, czy firma jest
        if (error.code === 'P0001') await files.keep()
        const status = error.code === 'P0001' ? 409 : 500
        return NextResponse.json({ success: false, error: safeErrorText(error.message) }, { status })
      }
      return NextResponse.json({ success: true, filesPending: !(await files.run()).ok })
    }

    default:
      return apiError(400, 'unknown_action')
  }
}
