import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import {
  COMPANY_CONTRACTS_BUCKET,
  MISSING_TABLE,
  cleanContractInput,
  isMissingTable,
  loadContractRows,
  loadCustomFolders,
  toOwnRow,
} from '@/lib/contracts/server'

export const dynamic = 'force-dynamic'

const MAX_BYTES = 20 * 1024 * 1024

function safeName(name: string) {
  const base = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_')
  return base.slice(-120) || 'umowa.pdf'
}

/** GET /api/contracts?company_id — wszystkie umowy firmy (Umowy + projekty + Kadry + leasingi) i projekty do wyboru. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  try {
    const [{ rows, ready }, folders] = await Promise.all([loadContractRows(companyId!, g.access), loadCustomFolders(companyId!)])
    const { data: projects } = await createServiceRoleClient()
      .from('projects')
      .select('id, name, status')
      .eq('company_id', companyId!)
      .order('created_at', { ascending: false })
      .limit(500)
    return NextResponse.json({ contracts: rows, projects: projects ?? [], folders, ready, message: ready ? null : MISSING_TABLE })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

/**
 * POST /api/contracts
 *  { action: 'prepare', company_id, file_name, size } → adres wysyłki pliku umowy
 *  { company_id, category, title, …, path?, file_name?, mime_type?, size? } → nowa umowa
 */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'documents' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const prefix = `umowy/${companyId}/`
  if (Number(b.size ?? 0) > MAX_BYTES) return NextResponse.json({ error: 'Plik może mieć najwyżej 20 MB' }, { status: 400 })

  if (b.action === 'prepare') {
    const path = prefix + crypto.randomUUID().slice(0, 8) + '/' + safeName(String(b.file_name ?? 'umowa.pdf'))
    const { data, error } = await supabase.storage.from(COMPANY_CONTRACTS_BUCKET).createSignedUploadUrl(path)
    if (error || !data) return NextResponse.json({ error: error?.message ?? 'Nie udało się przygotować wysyłki' }, { status: 500 })
    return NextResponse.json({ path: data.path, token: data.token })
  }

  const { fields, error: invalid } = cleanContractInput(b, false)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  if (fields.project_id) {
    const { data: p } = await supabase.from('projects').select('company_id').eq('id', fields.project_id as string).maybeSingle()
    if (p?.company_id !== companyId) fields.project_id = null
  }
  const path = typeof b.path === 'string' ? b.path : null
  if (path) {
    if (!path.startsWith(prefix) || path.includes('..')) return NextResponse.json({ error: 'Nieprawidłowa ścieżka pliku' }, { status: 400 })
    fields.storage_path = path
    fields.file_name = String(b.file_name ?? 'umowa').slice(0, 200)
    fields.mime_type = typeof b.mime_type === 'string' ? b.mime_type.slice(0, 100) : null
    fields.size_bytes = Number(b.size ?? 0) || null
  }
  const { data, error } = await supabase
    .from('company_contracts')
    .insert({ ...fields, company_id: companyId, created_by: g.access.user.id })
    .select('*, projects(name)')
    .single()
  if (error) {
    const miss = isMissingTable(error.message)
    return NextResponse.json({ error: miss ? MISSING_TABLE : error.message }, { status: miss ? 503 : 500 })
  }
  return NextResponse.json({ contract: toOwnRow(data) })
}
