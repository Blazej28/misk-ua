import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { checkContractPeriod } from '@/lib/hr/contract-period'
import { WORKER_COLUMNS, birthDateFromPesel, workerSchema } from '@/lib/hr/attendance/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** Kartoteka zleceniobiorców do list obecności i rachunków. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('attendance_workers')
    .select(WORKER_COLUMNS)
    .eq('company_id', companyId!)
    .order('last_name')
    .order('first_name')
  if (error) return jsonError(500, 'Nie udało się pobrać kartoteki')
  return NextResponse.json({ workers: data ?? [] })
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const auth = await requireHrAccess(body?.company_id, { write: true })
  if (auth.error) return auth.error
  const parsed = workerSchema.safeParse(body)
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane')
  const w = parsed.data
  const period = checkContractPeriod(w)
  if (period.error) return jsonError(400, period.error)
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('attendance_workers')
    .insert({
      ...w,
      birth_date: w.birth_date || birthDateFromPesel(w.pesel),
      contract_start: w.contract_start || w.contract_date || null,
      company_id: body.company_id,
      created_by: auth.access.user.id,
    })
    .select(WORKER_COLUMNS)
    .single()
  if (error) return jsonError(500, 'Nie udało się zapisać osoby')
  return NextResponse.json({ worker: data })
}

async function guardRow(id: string | null) {
  if (!id) return { error: apiError(400, 'person_missing') }
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('attendance_workers')
    .select('company_id, contract_end, medical_exam_valid_until, stay_valid_until, work_valid_until')
    .eq('id', id)
    .maybeSingle()
  if (!data) return { error: apiError(404, 'person_not_found') }
  const auth = await requireHrAccess(data.company_id as string, { write: true })
  if (auth.error) return { error: auth.error }
  return {
    companyId: data.company_id as string,
    contractEnd: (data.contract_end as string | null) ?? null,
    medicalUntil: (data.medical_exam_valid_until as string | null) ?? null,
    stayUntil: (data.stay_valid_until as string | null) ?? null,
    workUntil: (data.work_valid_until as string | null) ?? null,
  }
}

export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const g = await guardRow(typeof body?.id === 'string' ? body.id : null)
  if (g.error) return g.error
  const parsed = workerSchema.safeParse(body)
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane')
  const w = parsed.data
  const period = checkContractPeriod(w)
  if (period.error) return jsonError(400, period.error)
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('attendance_workers')
    .update({
      ...w,
      birth_date: w.birth_date || birthDateFromPesel(w.pesel),
      contract_start: w.contract_start || w.contract_date || null,
      // nowa data końca umowy = przypomnienia przyjdą od nowa
      ...((w.contract_end ?? null) !== g.contractEnd
        ? { contract_reminder_month_sent_at: null, contract_reminder_week_sent_at: null }
        : {}),
      // nowa ważność badań = przypomnienia o badaniach od nowa
      ...((w.medical_exam_valid_until ?? null) !== g.medicalUntil
        ? {
            medical_reminder_month_sent_at: null,
            medical_reminder_2w_sent_at: null,
            medical_reminder_week_sent_at: null,
          }
        : {}),
      // nowa data końca pobytu lub prawa do pracy cudzoziemca = przypomnienia od nowa
      ...((w.stay_valid_until ?? null) !== g.stayUntil || (w.work_valid_until ?? null) !== g.workUntil
        ? { legal_reminder_month_sent_at: null, legal_reminder_2w_sent_at: null, legal_reminder_week_sent_at: null }
        : {}),
      // przywrócenie osoby (Aktywna) zdejmuje znacznik archiwum
      ...(w.active ? { archived_at: null } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', body.id)
    .eq('company_id', g.companyId)
    .select(WORKER_COLUMNS)
    .single()
  // „Ktoś zmienił to w międzyczasie” – przeglądarka pokaże wybór (lib/edit-conflict.ts)
  if (error)
    return error.message.includes('MISK_CONFLICT|')
      ? jsonError(409, safeErrorText(error.message))
      : apiError(500, 'save_changes_failed')
  return NextResponse.json({ worker: data })
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id')
  const g = await guardRow(id)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  // Osoba z dokumentami albo z listą obecności / rachunkiem trafia do archiwum (nieaktywna, z kompletem plików):
  // dokumentację pracowniczą przechowujemy 10 lat. Na stałe usuwamy tylko osobę wpisaną przez pomyłkę.
  const [{ count: docs }, { count: months }, { count: placements }] = await Promise.all([
    supabase.from('attendance_worker_documents').select('id', { count: 'exact', head: true }).eq('worker_id', id!),
    supabase
      .from('attendance_months')
      .select('period', { count: 'exact', head: true })
      .eq('company_id', g.companyId)
      .contains('rows', [{ worker_id: id }]),
    // Agencja pracy: okresy u klientów są potrzebne do limitu 18 miesięcy i informacji rocznej
    supabase.from('agency_placements').select('id', { count: 'exact', head: true }).eq('worker_id', id!),
  ])
  if ((docs ?? 0) > 0 || (months ?? 0) > 0 || (placements ?? 0) > 0) {
    const now = new Date().toISOString()
    const { error } = await supabase
      .from('attendance_workers')
      .update({ active: false, archived_at: now, updated_at: now })
      .eq('id', id!)
      .eq('company_id', g.companyId)
    if (error) return jsonError(500, 'Nie udało się przenieść osoby do archiwum')
    return NextResponse.json({ success: true, archived: true })
  }
  const { error } = await supabase.from('attendance_workers').delete().eq('id', id!).eq('company_id', g.companyId)
  if (error) return jsonError(500, 'Nie udało się usunąć osoby')
  return NextResponse.json({ success: true })
}
