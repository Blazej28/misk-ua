import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, ownsRecord, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { requireHrAccess } from '@/lib/hr/access'
import { documentFileBytes } from '@/lib/documents/photo-purchase'
import { KINDS } from '@/lib/hr/documents/kinds'
import { DOC_COLUMNS, HR_BUCKET, analyzeStored } from '@/lib/hr/documents/analyze-stored'
import { TW } from '@/lib/hr/documents/to-worker-texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const MAX_BYTES = 20 * 1024 * 1024

function safeName(name: string) {
  const base = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_')
  return base.slice(-120) || 'dokument.pdf'
}

/**
 * POST /api/documents/:id/to-worker – Moje dokumenty → ⋯ → „Dodaj do kartoteki pracownika”.
 * body { worker_id, kind?: rodzaj z kartoteki albo 'auto' (rozpozna AI) }
 * Kopia pliku trafia do dokumentów osoby (Kadry → kartoteka → Dokumenty, Kadry → Dokumenty kadrowe).
 * Tam widzą ją tylko osoby z dostępem do Kadr (właściciel, kadry, księgowa); dokument w „Moje dokumenty” zostaje,
 * chyba że użytkownik go potem usunie (opcja „Usuń z Moich dokumentów” w oknie).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'documents', ownOnly: true })
  if (g.error) return g.error
  const companyId = g.companyId
  if (!companyId) return jsonError(400, TW.errNoCompany)
  // kartoteka pracowników: tylko z uprawnieniem do Kadr
  const hr = await requireHrAccess(companyId)
  if (hr.error) return hr.error

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const workerId = typeof body.worker_id === 'string' ? body.worker_id : ''
  if (!workerId) return jsonError(400, TW.errNoWorker)
  const supabase = createServiceRoleClient()
  const [{ data: doc }, { data: worker }] = await Promise.all([
    supabase.from('documents').select('id, file_name, original_file_name, file_path, file_url, mime_type, uploaded_by, description').eq('id', id).maybeSingle(),
    supabase.from('attendance_workers').select('id, company_id, first_name, last_name').eq('id', workerId).maybeSingle(),
  ])
  if (!doc || !ownsRecord(g.access, doc.uploaded_by)) return jsonError(404, TW.errNotFound)
  if (!worker || worker.company_id !== companyId) return jsonError(404, TW.errWorkerNotFound)
  if (!doc.file_path && !doc.file_url) return jsonError(400, TW.errNoFile)

  const name = String(doc.original_file_name || doc.file_name || 'dokument').slice(0, 200)
  // ten sam dokument już jest w kartotece tej osoby → bez dubla
  const { data: dup } = await supabase
    .from('attendance_worker_documents')
    .select(DOC_COLUMNS)
    .eq('worker_id', workerId)
    .eq('source', `documents:${id}`)
    .maybeSingle()
  if (dup) return NextResponse.json({ file: dup, duplicate: true, worker })

  const file = await documentFileBytes(doc)
  if (!file) return jsonError(502, TW.errDownload)
  if (file.bytes.byteLength > MAX_BYTES) return jsonError(400, TW.errTooBig)
  const mime = (doc.mime_type as string | null) || file.mime || 'application/octet-stream'
  const path = `hr/${companyId}/${workerId}/${crypto.randomUUID().slice(0, 8)}/${safeName(name)}`
  const up = await supabase.storage.from(HR_BUCKET).upload(path, file.bytes, { contentType: mime, upsert: false })
  if (up.error) return jsonError(500, TW.errSave)

  const auto = body.kind === 'auto' || !KINDS.includes(String(body.kind))
  const kind = auto ? 'other' : String(body.kind)
  const { data, error } = await supabase
    .from('attendance_worker_documents')
    .insert({
      company_id: companyId,
      worker_id: workerId,
      name,
      kind,
      storage_path: path,
      mime_type: mime.slice(0, 100),
      size_bytes: file.bytes.byteLength,
      signed: false,
      created_by: hr.access.user.id,
      // skąd przyszedł plik (Moje dokumenty, id dokumentu) – blokuje dodanie tego samego pliku drugi raz
      source: `documents:${id}`,
      notes: TW.note,
    })
    .select(DOC_COLUMNS)
    .single()
  if (error || !data) {
    await supabase.storage.from(HR_BUCKET).remove([path])
    return jsonError(500, TW.errSave)
  }
  // rodzaj, streszczenie i termin odczyta AI (pismo od komornika, L4, wypowiedzenie → powiadomienie księgowej)
  const out = auto ? await analyzeStored(data as Record<string, unknown>, path, companyId, workerId) : data
  return NextResponse.json({ file: out, worker })
}
