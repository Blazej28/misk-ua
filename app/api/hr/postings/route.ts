import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { postingDbError } from '@/lib/hr/posting/db'
import { sellerSnapshot } from '@/lib/invoicing/invoice-service'
import { sanitizePosting, A1_REMINDER_COLS } from '@/lib/hr/posting/core'
import { clearTiers } from '@/lib/hr/documents/tiers'
import { UI } from '@/lib/hr/posting/posting-texts'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

/** Dane pracownika potrzebne do wniosku o A1 i zgłoszeń (z Kadr → Listy obecności → Pracownicy). */
const WORKER_FIELDS =
  'id, first_name, last_name, pesel, birth_date, birth_place, address, phone, position, contract_type, contract_start, contract_end, citizenship, id_doc_type, id_doc_number, active, archived_at'

/** GET ?companyId – rejestr delegowań, pracownicy i dane firmy do pakietu dokumentów. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()
  const [{ data, error }, { data: workers }, employer] = await Promise.all([
    supabase
      .from('hr_postings')
      .select('*')
      .eq('company_id', companyId!)
      .order('start_date', { ascending: false })
      .limit(500),
    allRows(
      supabase
        .from('attendance_workers')
        .select(WORKER_FIELDS)
        .eq('company_id', companyId!)
        .is('archived_at', null)
        .order('last_name'),
    ),
    sellerSnapshot(companyId!),
  ])
  if (error) return postingDbError(error)
  return NextResponse.json(
    { postings: data ?? [], workers: workers ?? [], employer },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** POST { company_id, id?, ...delegowanie } – zapis nowego albo zmiana. */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(b.company_id ?? '')
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const clean = sanitizePosting(b)
  if (clean.error) return NextResponse.json({ error: UI.errors[clean.error] }, { status: 400 })
  const supabase = createServiceRoleClient()
  const workerId = typeof b.worker_id === 'string' && b.worker_id ? b.worker_id.slice(0, 40) : null
  if (workerId) {
    const { data: w } = await supabase
      .from('attendance_workers')
      .select('id')
      .eq('id', workerId)
      .eq('company_id', companyId)
      .maybeSingle()
    if (!w) return NextResponse.json({ error: UI.errors.person }, { status: 400 })
  }
  const row: Record<string, string | null> = {
    ...(clean.row as Record<string, string | null>),
    worker_id: workerId,
    updated_at: new Date().toISOString(),
  }
  const id = typeof b.id === 'string' ? b.id.slice(0, 40) : ''
  if (id) {
    const { data: prev, error: e0 } = await supabase
      .from('hr_postings')
      .select('a1_valid_until, start_date, a1_status, declaration_status')
      .eq('id', id)
      .eq('company_id', companyId)
      .maybeSingle()
    if (e0) return postingDbError(e0)
    if (!prev) return NextResponse.json({ error: UI.errors.notFound }, { status: 404 })
    // Nowa data końca A1 → przypomnienia liczą się od nowa; zmiana daty wyjazdu → przypomnienie przed wyjazdem też
    const reset = {
      ...(prev.a1_valid_until !== row.a1_valid_until ? clearTiers(A1_REMINDER_COLS) : {}),
      ...(prev.start_date !== row.start_date ? { start_reminder_sent_at: null } : {}),
    }
    const { error } = await supabase
      .from('hr_postings')
      .update({ ...row, ...reset })
      .eq('id', id)
      .eq('company_id', companyId)
    if (error) return postingDbError(error)
    return NextResponse.json({ id })
  }
  const { data, error } = await supabase
    .from('hr_postings')
    .insert({ ...row, company_id: companyId, created_by: auth.access.user.id })
    .select('id')
    .single()
  if (error) return postingDbError(error)
  return NextResponse.json({ id: data.id })
}
