import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { customFolderKey } from '@/lib/contracts/folders'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const MISSING = 'Teczki czekają na uruchomienie skryptu SQL 139-teczki-dokumentow.sql w bazie.'
const missing = (m: string) => /company_doc_folders|folder_key|company_contract_id|42P01|42703|schema cache/i.test(m)

/** GET /api/documents/folders?company_id — własne teczki firmy (ready=false przed migracją 139). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'documents', ownOnly: true })
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('company_doc_folders')
    .select('id, name')
    .eq('company_id', companyId!)
    .order('name')
  if (error)
    return NextResponse.json({
      folders: [],
      ready: false,
      message: missing(error.message) ? MISSING : safeErrorText(error.message),
    })
  return NextResponse.json({ folders: data ?? [], ready: true })
}

/** POST /api/documents/folders { company_id, name } — nowa własna teczka (ta sama nazwa = ta sama teczka). */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'documents', write: true })
  if (g.error) return g.error
  const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ').slice(0, 80) : ''
  if (!name) return NextResponse.json({ error: 'Wpisz nazwę teczki' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data: existing } = await supabase
    .from('company_doc_folders')
    .select('id, name')
    .eq('company_id', companyId!)
    .ilike('name', name)
    .maybeSingle()
  if (existing) return NextResponse.json({ folder: existing })
  const { data, error } = await supabase
    .from('company_doc_folders')
    .insert({ company_id: companyId, name, created_by: g.access.user.id })
    .select('id, name')
    .single()
  if (error)
    return NextResponse.json(
      { error: missing(error.message) ? MISSING : safeErrorText(error.message) },
      { status: missing(error.message) ? 503 : 500 },
    )
  return NextResponse.json({ folder: data })
}

/** DELETE /api/documents/folders?id — usuwa własną teczkę; jej dokumenty wracają do „Bez teczki” (pliki zostają). */
export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Brak teczki' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data: f } = await supabase.from('company_doc_folders').select('id, company_id').eq('id', id).maybeSingle()
  if (!f) return NextResponse.json({ error: 'Nie znaleziono teczki' }, { status: 404 })
  const g = await requireCompanyAccess(f.company_id as string, { permission: 'documents', write: true })
  if (g.error) return g.error
  await supabase
    .from('documents')
    .update({ folder_key: null })
    .eq('company_id', f.company_id)
    .eq('folder_key', customFolderKey(id))
  const { error } = await supabase.from('company_doc_folders').delete().eq('id', id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}
