import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { putPrivateFile } from '@/lib/storage/private-blob'

const MAX = 15 * 1024 * 1024
const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

/** POST /api/leases/[id]/contract (multipart: file) — plik umowy leasingu → „Moje dokumenty” i przy umowie. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('leases', id, { permission: 'finance' })
  if (g.error) return g.error
  const companyId = String(g.companyId)
  const fd = await request.formData().catch(() => null)
  const f = fd?.get('file')
  if (!(f instanceof File) || f.size === 0) return NextResponse.json({ error: 'Wybierz plik' }, { status: 400 })
  if (f.size > MAX) return NextResponse.json({ error: 'Plik jest za duży (maks. 15 MB)' }, { status: 400 })
  if (!TYPES.includes(f.type)) return NextResponse.json({ error: 'Dodaj PDF albo zdjęcie (JPG, PNG, WEBP)' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data: lease } = await supabase.from('leases').select('lessor_name, contract_number, subject_name, vehicle_id').eq('id', id).single()
  const ym = new Date().toISOString().slice(0, 7)
  const safe = f.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80) || 'umowa.pdf'
  const path = `documents/${companyId}/leases/${ym.replace('-', '/')}/${Date.now()}-${safe}`
  const blob = await putPrivateFile(path, Buffer.from(await f.arrayBuffer()), f.type)
  const label = `Umowa leasingu${lease?.contract_number ? ` ${lease.contract_number}` : ''}${lease?.lessor_name ? ` – ${lease.lessor_name}` : ''}`
  const { data: doc, error } = await supabase
    .from('documents')
    .insert({
      company_id: companyId,
      file_name: label.slice(0, 200),
      original_file_name: f.name,
      document_type: 'other',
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
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await supabase.from('leases').update({ document_id: doc.id, updated_at: new Date().toISOString() }).eq('id', id)
  return NextResponse.json({ document_id: doc.id })
}
