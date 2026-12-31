import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { COMPANY_CONTRACTS_BUCKET, cleanContractInput, toOwnRow } from '@/lib/contracts/server'
import { storagePathInUse } from '@/lib/security/storage-path'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await createServiceRoleClient()
    .from('company_contracts')
    .select('*, projects(name)')
    .eq('id', id)
    .maybeSingle()
  return data as (Record<string, unknown> & { company_id: string; storage_path: string | null }) | null
}

/** GET /api/contracts/[id] (?download=1 — podpisany link do pliku umowy). */
export async function GET(request: NextRequest, { params }: Params) {
  const { id } = await params
  const c = await load(id)
  if (!c) return apiError(404, 'contract_not_found')
  const g = await requireCompanyAccess(c.company_id, { view: 'documents' })
  if (g.error) return g.error
  if (request.nextUrl.searchParams.get('download')) {
    if (!c.storage_path) return NextResponse.json({ error: 'Ta umowa nie ma pliku' }, { status: 404 })
    const { data, error } = await createServiceRoleClient()
      .storage.from(COMPANY_CONTRACTS_BUCKET)
      .createSignedUrl(c.storage_path, 300)
    if (error || !data)
      return NextResponse.json({ error: safeErrorText(error?.message) ?? 'Brak pliku' }, { status: 500 })
    return NextResponse.json({ url: data.signedUrl })
  }
  return NextResponse.json({ contract: toOwnRow(c) })
}

/** PATCH /api/contracts/[id] — zmiana pól umowy (także kategorii i projektu); { remove_file: true } odpina plik. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params
  const c = await load(id)
  if (!c) return apiError(404, 'contract_not_found')
  const g = await requireCompanyAccess(c.company_id, { permission: 'documents', module: 'contracts', write: true })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanContractInput(b, true)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const supabase = createServiceRoleClient()
  if (fields.project_id) {
    const { data: p } = await supabase
      .from('projects')
      .select('company_id')
      .eq('id', fields.project_id as string)
      .maybeSingle()
    if (p?.company_id !== c.company_id) fields.project_id = null
  }
  const prefix = `umowy/${c.company_id}/`
  if (typeof b.path === 'string') {
    if (!b.path.startsWith(prefix) || b.path.includes('..')) return apiError(400, 'file_path_invalid')
    if (await storagePathInUse('company_contracts', 'storage_path', b.path, id))
      return NextResponse.json({ error: 'Ten plik jest już przypięty do innej umowy' }, { status: 409 })
    fields.storage_path = b.path
    fields.file_name = String(b.file_name ?? 'umowa').slice(0, 200)
    fields.mime_type = typeof b.mime_type === 'string' ? b.mime_type.slice(0, 100) : null
    fields.size_bytes = Number(b.size ?? 0) || null
  } else if (b.remove_file === true) {
    Object.assign(fields, { storage_path: null, file_name: null, mime_type: null, size_bytes: null })
  }
  const { data, error } = await supabase
    .from('company_contracts')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*, projects(name)')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  // Poprzedni plik usuwamy z magazynu dopiero po udanym zapisie
  if (
    c.storage_path &&
    c.storage_path !== data.storage_path &&
    !(await storagePathInUse('company_contracts', 'storage_path', c.storage_path, id))
  ) {
    await supabase.storage
      .from(COMPANY_CONTRACTS_BUCKET)
      .remove([c.storage_path])
      .catch(() => null)
  }
  return NextResponse.json({ contract: toOwnRow(data) })
}

/** DELETE /api/contracts/[id] — usuwa umowę dodaną w „Umowy” razem z plikiem. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id } = await params
  const c = await load(id)
  if (!c) return apiError(404, 'contract_not_found')
  const g = await requireCompanyAccess(c.company_id, { permission: 'documents', module: 'contracts', write: true })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('company_contracts').delete().eq('id', id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  if (c.storage_path && !(await storagePathInUse('company_contracts', 'storage_path', c.storage_path, id)))
    await supabase.storage
      .from(COMPANY_CONTRACTS_BUCKET)
      .remove([c.storage_path])
      .catch(() => null)
  return NextResponse.json({ ok: true })
}
