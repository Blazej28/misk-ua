import { apiError } from '@/lib/http/api-errors'
import { insertDocuments } from '@/lib/documents/store'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { formatRegistration } from '@/lib/vehicles/core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

/**
 * Dokumenty auta:
 *   GET ?q=…            — dokumenty i faktury zakupowe firmy, które można podpiąć do auta (wyszukiwanie po nazwie, kontrahencie, numerze)
 *   POST (JSON)         — podpięcie istniejącego dokumentu { document_id } albo faktury z KSeF { ksef_invoice_id }
 *   POST (multipart)    — nowy plik (np. faktura z warsztatu) → „Moje dokumenty” z przypisanym autem
 *   DELETE ?document_id= | ?ksef_invoice_id= — odpięcie od auta (dokument zostaje w systemie)
 */

type Ctx = { params: Promise<{ id: string }> }
const MAX = 15 * 1024 * 1024
const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

const like = (q: string) => `%${q.replace(/[%_,()"\\]/g, ' ').trim()}%`

export async function GET(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('vehicles', id, { view: 'documents', module: 'vehicles' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const q = (new URL(request.url).searchParams.get('q') ?? '').slice(0, 80).trim()
  let docs = supabase
    .from('documents')
    .select(
      'id, file_name, original_file_name, document_type, counterparty, amount, currency, doc_date, created_at, file_url, vehicle_id',
    )
    .eq('company_id', g.companyId!)
    .or(`vehicle_id.is.null,vehicle_id.neq.${id}`)
    .order('created_at', { ascending: false })
    .limit(30)
  if (q)
    docs = docs.or(
      `file_name.ilike.${like(q)},original_file_name.ilike.${like(q)},counterparty.ilike.${like(q)},ai_invoice_number.ilike.${like(q)}`,
    )
  let inv = supabase
    .from('ksef_imported_invoices')
    .select('id, invoice_number, seller_name, gross_amount, currency, issue_date, vehicle_id')
    .eq('company_id', g.companyId!)
    .eq('subject_type', 'Subject2')
    // Faktura podzielona na auta ma już swoje auta
    .is('car_split', null)
    .or(`vehicle_id.is.null,vehicle_id.neq.${id}`)
    .order('issue_date', { ascending: false })
    .limit(30)
  if (q) inv = inv.or(`seller_name.ilike.${like(q)},invoice_number.ilike.${like(q)}`)
  const [d, k] = await Promise.all([docs, inv])
  return NextResponse.json({ documents: d.data ?? [], invoices: k.data ?? [] })
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('vehicles', id, { permission: 'documents', module: 'vehicles', write: true })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const companyId = g.companyId!

  if ((request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
    const fd = await request.formData().catch(() => null)
    const f = fd?.get('file')
    if (!(f instanceof File) || f.size === 0) return apiError(400, 'file_choose')
    if (f.size > MAX) return NextResponse.json({ error: 'Plik jest za duży (maks. 15 MB)' }, { status: 400 })
    if (!TYPES.includes(f.type))
      return NextResponse.json({ error: 'Dodaj PDF albo zdjęcie (JPG, PNG, WEBP)' }, { status: 400 })
    const { data: v } = await supabase.from('vehicles').select('registration').eq('id', id).single()
    const title =
      typeof fd?.get('title') === 'string' && String(fd.get('title')).trim()
        ? String(fd.get('title')).trim().slice(0, 150)
        : null
    const now = new Date()
    const ym = now.toISOString().slice(0, 7)
    const safe = f.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80) || 'dokument.pdf'
    const path = `documents/${companyId}/vehicles/${ym.replace('-', '/')}/${Date.now()}-${safe}`
    const blob = await putPrivateFile(path, Buffer.from(await f.arrayBuffer()), f.type)
    const reg = v ? formatRegistration(v.registration) : ''
    const { data: doc, error } = await insertDocuments(supabase, {
      company_id: companyId,
      file_name: `${reg} – ${title ?? f.name}`.slice(0, 200),
      original_file_name: f.name,
      document_type: 'other',
      description: `Dokument auta ${reg} (moduł Pojazdy)`,
      file_path: path,
      file_url: blob.url,
      mime_type: f.type,
      file_size: f.size,
      status: 'received',
      source: 'upload',
      uploaded_by: g.access.user.id,
      month: ym,
      vehicle_id: id,
      is_test_data: false,
    })
      .select('id, file_name, file_url')
      .single()
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ document: doc })
  }

  const b = (await request.json().catch(() => ({}))) as { document_id?: string; ksef_invoice_id?: string }
  if (b.document_id) {
    const { data, error } = await supabase
      .from('documents')
      .update({ vehicle_id: id })
      .eq('id', b.document_id)
      .eq('company_id', companyId)
      .select('id')
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    if (!data?.length) return apiError(404, 'document_not_found')
    return NextResponse.json({ ok: true })
  }
  if (b.ksef_invoice_id) {
    const { data, error } = await supabase
      .from('ksef_imported_invoices')
      .update({ vehicle_id: id })
      .eq('id', b.ksef_invoice_id)
      .eq('company_id', companyId)
      .select('id')
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    if (!data?.length) return apiError(404, 'invoice_not_found')
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: 'Wskaż dokument albo fakturę' }, { status: 400 })
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('vehicles', id, { permission: 'documents', module: 'vehicles', write: true })
  if (g.error) return g.error
  const sp = new URL(request.url).searchParams
  const supabase = createServiceRoleClient()
  const docId = sp.get('document_id')
  const invId = sp.get('ksef_invoice_id')
  if (docId) await supabase.from('documents').update({ vehicle_id: null }).eq('id', docId).eq('vehicle_id', id)
  else if (invId)
    await supabase.from('ksef_imported_invoices').update({ vehicle_id: null }).eq('id', invId).eq('vehicle_id', id)
  else return NextResponse.json({ error: 'Wskaż dokument albo fakturę' }, { status: 400 })
  return NextResponse.json({ ok: true })
}
