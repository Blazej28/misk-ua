import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { UUID, cleanUnitInput, dbError, belongs, ownProject, replaceUnitChildren } from '@/lib/produkcja/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }

async function load(id: string) {
  if (!UUID.test(id)) return null
  const { data } = await createServiceRoleClient()
    .from('product_units')
    .select('*, projects(name)')
    .eq('id', id)
    .maybeSingle()
  return data as (Record<string, unknown> & { company_id: string }) | null
}

/** GET /api/produkcja/karty/[id] — karta z materiałami, etapami, niezgodnościami i danymi firmy do wydruku. */
export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params
  const unit = await load(id)
  if (!unit) return NextResponse.json({ error: 'Nie znaleziono karty' }, { status: 404 })
  const g = await requireCompanyAccess(unit.company_id, { module: 'product_cards', view: 'invoices' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [mats, steps, ncs, invoices, company, settings, projects] = await Promise.all([
    supabase.from('product_unit_materials').select('*').eq('unit_id', id).order('sort_order'),
    supabase.from('product_unit_steps').select('*').eq('unit_id', id).order('sort_order'),
    supabase
      .from('nonconformities')
      .select('id, number, title, status, kind, detected_on')
      .eq('product_unit_id', id)
      .order('detected_on', { ascending: false }),
    supabase
      .from('ksef_imported_invoices')
      .select('id, invoice_number, seller_name, issue_date, notes')
      .eq('company_id', unit.company_id)
      .eq('subject_type', 'Subject2')
      .order('issue_date', { ascending: false })
      .limit(150),
    supabase.from('companies').select('name, nip, street, postal_code, city').eq('id', unit.company_id).maybeSingle(),
    supabase.from('invoice_settings').select('logo_data').eq('company_id', unit.company_id).maybeSingle(),
    supabase
      .from('projects')
      .select('id, name, status')
      .eq('company_id', unit.company_id)
      .order('created_at', { ascending: false })
      .limit(300),
  ])
  return NextResponse.json({
    unit,
    materials: mats.data ?? [],
    steps: steps.data ?? [],
    nonconformities: ncs.data ?? [],
    invoices: invoices.data ?? [],
    projects: projects.data ?? [],
    company: { ...(company.data ?? {}), logo: (settings.data as { logo_data?: string } | null)?.logo_data ?? null },
  })
}

/** PATCH /api/produkcja/karty/[id] — pola karty oraz (gdy są w żądaniu) cała lista materiałów i etapów. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params
  const unit = await load(id)
  if (!unit) return NextResponse.json({ error: 'Nie znaleziono karty' }, { status: 404 })
  const g = await requireCompanyAccess(unit.company_id, {
    module: 'product_cards',
    permission: 'invoices',
    write: true,
  })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanUnitInput(b, true)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  if (fields.project_id) fields.project_id = await ownProject(unit.company_id, fields.project_id as string)
  if (fields.product_id)
    fields.product_id = await belongs('invoice_products', fields.product_id as string, unit.company_id)
  if (Object.keys(fields).length) {
    const { error } = await createServiceRoleClient()
      .from('product_units')
      .update({ ...fields, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error) {
      if (/duplicate|unique/i.test(error.message))
        return NextResponse.json({ error: 'Karta z tym numerem seryjnym już jest' }, { status: 409 })
      return dbError(error.message)
    }
  }
  try {
    await replaceUnitChildren(unit.company_id, id, b)
  } catch (e) {
    return dbError((e as Error).message)
  }
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id } = await params
  const unit = await load(id)
  if (!unit) return NextResponse.json({ error: 'Nie znaleziono karty' }, { status: 404 })
  const g = await requireCompanyAccess(unit.company_id, {
    module: 'product_cards',
    permission: 'invoices',
    write: true,
  })
  if (g.error) return g.error
  const { error } = await createServiceRoleClient().from('product_units').delete().eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}
