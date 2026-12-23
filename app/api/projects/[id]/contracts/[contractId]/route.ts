import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { intOrNull, normalizeTerms, retentionDueDates } from '@/lib/invoicing/contract-terms'
import { retentionEnabled } from '@/lib/modules/server'
import { CONTRACTS_BUCKET, projectPatchFromContract, toContract } from '@/lib/invoicing/contracts'
import { projectFields, syncProjectDueDate, type Project } from '@/lib/invoicing/projects'
import { cleanNip } from '@/lib/invoicing/validators'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string; contractId: string }> }

async function load(id: string, contractId: string) {
  const supabase = createServiceRoleClient()
  const [{ data: p }, { data: c }] = await Promise.all([
    supabase.from('projects').select('*').eq('id', id).maybeSingle(),
    supabase.from('project_contracts').select('*').eq('id', contractId).maybeSingle(),
  ])
  if (!p || !c || c.project_id !== p.id) return null
  return { project: p as Project, contract: toContract(c) }
}

const text = (v: unknown, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

/** GET …/contracts/[contractId]?download=1 — podpisany link do pliku umowy. */
export async function GET(request: NextRequest, { params }: Params) {
  const { id, contractId } = await params
  const x = await load(id, contractId)
  if (!x) return NextResponse.json({ error: 'Nie znaleziono umowy' }, { status: 404 })
  const g = await guardCompany(x.project.company_id, undefined, undefined, 'projects')
  if (g.error) return g.error
  if (request.nextUrl.searchParams.get('download') && x.contract.storage_path) {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase.storage.from(CONTRACTS_BUCKET).createSignedUrl(x.contract.storage_path, 300)
    if (error || !data) return dbError(error?.message ?? 'Brak pliku')
    return NextResponse.json({ url: data.signedUrl })
  }
  return NextResponse.json({ contract: x.contract })
}

/**
 * PUT …/contracts/[contractId] — poprawione warunki; { confirm: true } zatwierdza umowę
 * i przenosi kaucje do projektu (procent, przypomnienie o kaucji długoterminowej).
 */
export async function PUT(request: NextRequest, { params }: Params) {
  const { id, contractId } = await params
  const x = await load(id, contractId)
  if (!x) return NextResponse.json({ error: 'Nie znaleziono umowy' }, { status: 404 })
  const g = await guardCompany(x.project.company_id, 'invoices', undefined, 'projects')
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const merged = { ...x.contract, ...body }
  const terms = normalizeTerms(merged)
  const nip = cleanNip(text(merged.counterparty_nip, 20))
  const value = Number(String(merged.contract_value ?? '').replace(',', '.'))
  const confirm = body.confirm === true
  const update = {
    ...terms,
    counterparty_name: text(merged.counterparty_name, 300),
    counterparty_nip: hasTaxIdLength(nip) ? nip : null,
    contract_number: text(merged.contract_number, 100),
    contract_date: date(merged.contract_date),
    subject: text(merged.subject, 500),
    contract_value: Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null,
    retention_short_text: text(merged.retention_short_text, 1000),
    retention_long_text: text(merged.retention_long_text, 1000),
    payment_days: intOrNull(merged.payment_days, 365),
    other_terms: text(merged.other_terms, 2000),
    retention_short_due_date: retentionDueDates(terms, x.project.end_date).short,
    updated_at: new Date().toISOString(),
    ...(confirm ? { status: 'confirmed', confirmed_at: new Date().toISOString(), confirmed_by: g.user.id } : {}),
  }
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('project_contracts').update(update).eq('id', contractId).select('*').single()
  if (error) return dbError(error.message)
  const contract = toContract(data)

  if (contract.status === 'confirmed') {
    const patch = projectPatchFromContract(contract, x.project, await retentionEnabled(x.project.company_id))
    if (Object.keys(patch).length) {
      const fields = projectFields({ ...x.project, ...patch })
      const dueChanged = fields.retention_due_date !== x.project.retention_due_date
      const { data: p, error: pErr } = await supabase
        .from('projects')
        .update({ ...fields, ...(dueChanged ? { reminder_sent_at: null } : {}), updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('*')
        .single()
      if (pErr) return dbError(pErr.message)
      if (dueChanged) await syncProjectDueDate(p as Project)
    }
  }
  return NextResponse.json({ contract })
}

/** DELETE …/contracts/[contractId] — usuwa umowę i jej plik. Rozpisania na fakturach zostają. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id, contractId } = await params
  const x = await load(id, contractId)
  if (!x) return NextResponse.json({ error: 'Nie znaleziono umowy' }, { status: 404 })
  const g = await guardCompany(x.project.company_id, 'invoices', undefined, 'projects')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('project_contracts').delete().eq('id', contractId)
  if (error) return dbError(error.message)
  if (x.contract.storage_path) await supabase.storage.from(CONTRACTS_BUCKET).remove([x.contract.storage_path])
  return NextResponse.json({ ok: true })
}
