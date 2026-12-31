import { apiError } from '@/lib/http/api-errors'
import { insertDocuments } from '@/lib/documents/store'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { attachLeaseDocument, LEASE_DOC_LABEL, type LeaseDocType } from '@/lib/leases/documents'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const maxDuration = 90

const MAX = 15 * 1024 * 1024
const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const KINDS: LeaseDocType[] = ['contract', 'schedule', 'annex', 'other']

/**
 * POST /api/leases/[id]/files (multipart: file, kind=contract|schedule|annex|other) — plik przy umowie leasingu
 * (trafia też do „Moje dokumenty”). Umowę, harmonogram i aneks odczytuje AI i uzupełnia puste pola umowy.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('leases', id, { permission: 'fleet', module: 'leases', write: true })
  if (g.error) return g.error
  const companyId = String(g.companyId)
  const fd = await request.formData().catch(() => null)
  const f = fd?.get('file')
  const kindRaw = String(fd?.get('kind') ?? 'other')
  const kind: LeaseDocType = (KINDS as string[]).includes(kindRaw) ? (kindRaw as LeaseDocType) : 'other'
  if (!(f instanceof File) || f.size === 0) return apiError(400, 'file_choose')
  if (f.size > MAX) return NextResponse.json({ error: 'Plik jest za duży (maks. 15 MB)' }, { status: 400 })
  if (!TYPES.includes(f.type))
    return NextResponse.json({ error: 'Dodaj PDF albo zdjęcie (JPG, PNG, WEBP)' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data: lease } = await supabase
    .from('leases')
    .select('lessor_name, contract_number, subject_name, vehicle_id')
    .eq('id', id)
    .single()
  const ym = todayInCountry().slice(0, 7)
  const safe = f.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80) || 'plik.pdf'
  const path = `documents/${companyId}/leases/${ym.replace('-', '/')}/${Date.now()}-${safe}`
  const bytes = new Uint8Array(await f.arrayBuffer())
  const blob = await putPrivateFile(path, Buffer.from(bytes), f.type)
  const label = `${LEASE_DOC_LABEL[kind]} leasingu${lease?.contract_number ? ` ${lease.contract_number}` : ''}${lease?.lessor_name ? ` – ${lease.lessor_name}` : ''}`
  const { data: doc, error } = await insertDocuments(supabase, {
    company_id: companyId,
    file_name: label.slice(0, 200),
    original_file_name: f.name,
    document_type: kind === 'contract' || kind === 'annex' ? 'contract' : 'other',
    description: `${label}${lease?.subject_name ? ` (${lease.subject_name})` : ''} — moduł Leasingi`.slice(0, 500),
    counterparty: lease?.lessor_name ?? null,
    file_path: path,
    file_url: blob.url,
    mime_type: f.type,
    file_size: f.size,
    status: 'received',
    source: 'upload',
    uploaded_by: g.access.user.id,
    month: ym,
    vehicle_id: lease?.vehicle_id ?? null,
    is_test_data: false,
  })
    .select('id')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  const r = await attachLeaseDocument({
    companyId,
    userId: g.access.user.id,
    documentId: doc.id,
    docType: kind,
    file: { bytes, mime: f.type },
    leaseId: id,
  })
  return NextResponse.json({ document_id: doc.id, message: r.message })
}

/** DELETE /api/leases/[id]/files?document_id= — odpina plik od umowy (zostaje w „Moje dokumenty”). */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('leases', id, { permission: 'fleet', module: 'leases', write: true })
  if (g.error) return g.error
  const docId = request.nextUrl.searchParams.get('document_id')
  if (!docId) return NextResponse.json({ error: 'Wskaż plik' }, { status: 400 })
  const supabase = createServiceRoleClient()
  await supabase.from('documents').update({ lease_id: null, lease_doc_type: null }).eq('id', docId).eq('lease_id', id)
  await supabase.from('leases').update({ document_id: null }).eq('id', id).eq('document_id', docId)
  return NextResponse.json({ ok: true })
}
