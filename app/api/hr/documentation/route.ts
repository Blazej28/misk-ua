import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { EXTRA_KINDS } from '@/lib/hr/documents/kinds'
import {
  ALL_POSITIONS,
  inScope,
  workerCompliance,
  type ComplianceDoc,
  type ComplianceWorker,
  type RequirementRow,
} from '@/lib/hr/documents/compliance'
import { todayPl } from '@/lib/hr/attendance/medical'
import { DT } from '@/lib/hr/documents/docs-texts'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

/**
 * Dokumentacja pracowników firmy (Kadry → „Dokumentacja BHP i badania”). Tylko osoby z uprawnieniem „Kadry i płace”.
 *  GET ?companyId=… → osoby z wymaganymi dokumentami i ich stanem, dokumenty do zatwierdzenia, lista wymagań
 *  POST { company_id, position, kind, title? } → dodaje wymagany dokument na stanowisku ('*' = wszyscy)
 *  DELETE ?companyId=…&id=… → usuwa wymaganie
 * Do przeglądarki nie wysyłamy ścieżek plików ani streszczeń AI – tylko rodzaj, nazwę, numer i daty.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()
  const [w, d, r] = await Promise.all([
    allRows(
      supabase
        .from('attendance_workers')
        .select(
          'id, first_name, last_name, position, contract_type, active, archived_at, medical_exam_valid_until, citizenship',
        )
        .eq('company_id', companyId!)
        .order('last_name'),
    ),
    allRows(
      supabase
        .from('attendance_worker_documents')
        .select(
          'id, worker_id, kind, title, doc_number, issued_on, valid_until, replaced_by, review_status, ai_proposal, notes, source, created_at',
        )
        .eq('company_id', companyId!)
        .in('kind', EXTRA_KINDS)
        .is('replaced_by', null)
        .order('created_at', { ascending: false }),
    ),
    supabase
      .from('hr_required_documents')
      .select('id, position, kind, title')
      .eq('company_id', companyId!)
      .order('position')
      .order('kind'),
  ])
  if (w.error || d.error) return jsonError(500, DT.api.loadFailed)
  // bez tabeli wymagań (migracja jeszcze nie uruchomiona) pokazujemy stan bez wymagań stanowisk
  const reqs = (r.data ?? []) as RequirementRow[]
  const today = todayPl()
  const people = ((w.data ?? []) as ComplianceWorker[]).filter(inScope)
  const docs = (d.data ?? []) as (ComplianceDoc & {
    ai_proposal: unknown
    notes: string | null
    source: string | null
  })[]
  const workers = people.map(p => ({
    id: p.id,
    name: `${p.first_name} ${p.last_name}`.trim(),
    position: p.position,
    contract_type: p.contract_type,
    ...workerCompliance(p, docs, reqs, today),
  }))
  const names = new Map(people.map(p => [p.id, `${p.first_name} ${p.last_name}`.trim()]))
  const pending = docs
    .filter(x => x.review_status === 'pending' && names.has(x.worker_id))
    .map(x => ({ ...x, worker_name: names.get(x.worker_id)! }))
  const positions = [...new Set(people.map(p => (p.position ?? '').trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, DT.locale),
  )
  return NextResponse.json({ workers, pending, requirements: reqs, positions, ready: !r.error, today })
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const kind = String(body.kind ?? '')
  if (!EXTRA_KINDS.includes(kind)) return jsonError(400, DT.api.badKind)
  const position =
    typeof body.position === 'string' && body.position.trim()
      ? body.position.replace(/\s+/g, ' ').trim().slice(0, 120)
      : ALL_POSITIONS
  const title = typeof body.title === 'string' ? body.title.replace(/\s+/g, ' ').trim().slice(0, 160) || null : null
  const supabase = createServiceRoleClient()
  const { data: same } = await supabase
    .from('hr_required_documents')
    .select('id, position')
    .eq('company_id', companyId!)
    .eq('kind', kind)
  const dup = (same ?? []).find(x => (x.position as string).toLocaleLowerCase() === position.toLocaleLowerCase())
  if (dup) {
    const { error } = await supabase.from('hr_required_documents').update({ title }).eq('id', dup.id)
    if (error) return jsonError(500, DT.api.saveFailed)
    return NextResponse.json({ success: true, id: dup.id })
  }
  const { data, error } = await supabase
    .from('hr_required_documents')
    .insert({ company_id: companyId, position, kind, title, created_by: auth.access.user.id })
    .select('id')
    .single()
  if (error) return jsonError(500, DT.api.saveFailed)
  return NextResponse.json({ success: true, id: data.id })
}

export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const { error } = await createServiceRoleClient()
    .from('hr_required_documents')
    .delete()
    .eq('company_id', companyId!)
    .eq('id', sp.get('id') ?? '')
  if (error) return jsonError(500, DT.api.saveFailed)
  return NextResponse.json({ success: true })
}
