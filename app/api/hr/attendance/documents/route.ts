import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { MONTHS_PL, defaultIssueDate, parsePeriod } from '@/lib/hr/attendance/calendar'
import { billNumber } from '@/lib/hr/attendance/types'

export const dynamic = 'force-dynamic'

/** Pliki zleceniobiorców leżą w tym samym prywatnym magazynie co załączniki faktur, pod hr/<firma>/<osoba>/. */
const BUCKET = 'invoice-attachments'
const MAX_BYTES = 20 * 1024 * 1024
const KINDS = ['contract', 'annex', 'pit2', 'statement', 'id', 'medical', 'other']

function safeName(name: string) {
  const base = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_')
  return base.slice(-120) || 'dokument.pdf'
}

async function workerAccess(workerId: string | null) {
  if (!workerId) return { error: jsonError(400, 'Brak osoby') }
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('attendance_workers').select('id, company_id').eq('id', workerId).maybeSingle()
  if (!data) return { error: jsonError(404, 'Nie znaleziono osoby') }
  const auth = await requireHrAccess(data.company_id as string)
  if (auth.error) return { error: auth.error }
  return { companyId: data.company_id as string, userId: auth.access.user.id }
}

async function docAccess(id: string | null) {
  if (!id) return { error: jsonError(400, 'Brak dokumentu') }
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('attendance_worker_documents').select('*').eq('id', id).maybeSingle()
  if (!data) return { error: jsonError(404, 'Nie znaleziono dokumentu') }
  const auth = await requireHrAccess(data.company_id as string)
  if (auth.error) return { error: auth.error }
  return { doc: data }
}

/**
 * GET ?workerId=… → wszystkie dokumenty osoby: wgrane pliki oraz listy obecności i rachunki z zapisanych miesięcy.
 * GET ?id=…&download=1 → podpisany link (5 min) do pliku.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const supabase = createServiceRoleClient()
  if (sp.get('download')) {
    const g = await docAccess(sp.get('id'))
    if (g.error) return g.error
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(g.doc.storage_path as string, 300)
    if (error || !data) return jsonError(500, 'Nie udało się pobrać pliku')
    return NextResponse.json({ url: data.signedUrl })
  }

  // ?companyId=…&kind=contract → pliki wszystkich osób firmy (np. umowy na stronie Umowy)
  const companyId = sp.get('companyId')
  if (companyId && !sp.get('workerId')) {
    const auth = await requireHrAccess(companyId)
    if (auth.error) return auth.error
    let q = supabase
      .from('attendance_worker_documents')
      .select('id, worker_id, name, kind, mime_type, size_bytes, created_at')
      .eq('company_id', companyId)
    const kind = sp.get('kind')
    if (kind && KINDS.includes(kind)) q = q.eq('kind', kind)
    const { data, error } = await q.order('created_at', { ascending: false }).limit(1000)
    if (error) return jsonError(500, 'Nie udało się wczytać dokumentów')
    return NextResponse.json({ files: data ?? [] })
  }

  const workerId = sp.get('workerId')
  const g = await workerAccess(workerId)
  if (g.error) return g.error
  const [{ data: files }, { data: months }, { data: people }] = await Promise.all([
    supabase
      .from('attendance_worker_documents')
      .select('id, name, kind, mime_type, size_bytes, created_at')
      .eq('worker_id', workerId!)
      .order('created_at', { ascending: false }),
    supabase
      .from('attendance_months')
      .select('period, issue_date, first_number, rows')
      .eq('company_id', g.companyId)
      .contains('rows', [{ worker_id: workerId }])
      .order('period', { ascending: false })
      .limit(60),
    supabase.from('attendance_workers').select('id, first_name, last_name').eq('company_id', g.companyId),
  ])
  const names = new Map((people ?? []).map(p => [p.id as string, p as { first_name: string; last_name: string }]))
  const generated = (months ?? []).map(m => {
    const ids = ((m.rows as { worker_id: string }[]) ?? [])
      .map(r => r.worker_id)
      .filter(id => names.has(id))
      .sort((a, b) => {
        const x = names.get(a)!
        const y = names.get(b)!
        return x.last_name.localeCompare(y.last_name, 'pl') || x.first_name.localeCompare(y.first_name, 'pl')
      })
    const p = parsePeriod(m.period as string)!
    const issue = (m.issue_date as string) || defaultIssueDate(m.period as string)
    return {
      period: m.period,
      label: `${MONTHS_PL[p.month - 1]} ${p.year}`,
      bill_number: billNumber((m.first_number as number) + Math.max(0, ids.indexOf(workerId!)), issue),
    }
  })
  return NextResponse.json({ files: files ?? [], generated })
}

/**
 * POST { worker_id, action: 'prepare', file_name, size } → podpisany adres wysyłki
 * POST { worker_id, action: 'confirm', path, file_name, mime_type, size, kind } → zapis dokumentu
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const workerId = typeof body.worker_id === 'string' ? body.worker_id : null
  const g = await workerAccess(workerId)
  if (g.error) return g.error
  const size = Number(body.size ?? 0)
  if (size > MAX_BYTES) return jsonError(400, 'Plik może mieć najwyżej 20 MB')
  const prefix = `hr/${g.companyId}/${workerId}/`
  const supabase = createServiceRoleClient()

  if (body.action === 'prepare') {
    const path = prefix + crypto.randomUUID().slice(0, 8) + '-' + safeName(String(body.file_name ?? 'dokument.pdf'))
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data) return jsonError(500, 'Nie udało się przygotować wysyłki')
    return NextResponse.json({ path: data.path, token: data.token })
  }
  if (body.action === 'confirm') {
    const path = String(body.path ?? '')
    if (!path.startsWith(prefix) || path.includes('..')) return jsonError(400, 'Nieprawidłowa ścieżka pliku')
    const kind = KINDS.includes(String(body.kind)) ? String(body.kind) : 'other'
    const { data, error } = await supabase
      .from('attendance_worker_documents')
      .insert({
        company_id: g.companyId,
        worker_id: workerId,
        name: String(body.file_name ?? 'dokument').slice(0, 200),
        kind,
        storage_path: path,
        mime_type: typeof body.mime_type === 'string' ? body.mime_type.slice(0, 100) : null,
        size_bytes: size || null,
        created_by: g.userId,
      })
      .select('id, name, kind, mime_type, size_bytes, created_at')
      .single()
    if (error) return jsonError(500, 'Nie udało się zapisać dokumentu')
    return NextResponse.json({ file: data })
  }
  return jsonError(400, 'Nieznana akcja')
}

export async function DELETE(request: NextRequest) {
  const g = await docAccess(request.nextUrl.searchParams.get('id'))
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('attendance_worker_documents').delete().eq('id', g.doc.id)
  if (error) return jsonError(500, 'Nie udało się usunąć dokumentu')
  await supabase.storage.from(BUCKET).remove([g.doc.storage_path as string])
  return NextResponse.json({ success: true })
}
