import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { ensureInvoiceXml } from '@/lib/ksef/invoice-xml'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { linesFromFa, type LineAllocation } from '@/lib/invoicing/line-allocations-core'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const LINE_COLUMNS =
  'line_no, name, quantity, unit, vat_rate, net_amount, gross_amount, project_id, category_id, scope_id'

type Ctx = { params: Promise<{ id: string }> }

async function load(ctx: Ctx, write: boolean) {
  const user = await getRequestUser()
  if (!user) return { error: apiError(401, 'login') }
  const { id } = await ctx.params
  const supabase = createServiceRoleClient()
  const { data: invoice } = await supabase
    .from('ksef_imported_invoices')
    .select(
      'id, company_id, ksef_number, xml_content, due_date, subject_type, project_id, category_id, scope_id, cost_split, net_amount, gross_amount',
    )
    .eq('id', id)
    .maybeSingle()
  if (!invoice) return { error: apiError(404, 'invoice_not_found') }
  const ok = write
    ? await canAccessCompany(user, invoice.company_id, { permission: 'documents', write: true })
    : await canAccessCompany(user, invoice.company_id, { view: 'accounting' })
  if (!ok) return { error: apiError(403, 'forbidden') }
  if (invoice.subject_type !== 'Subject2') {
    return {
      error: NextResponse.json({ error: 'Podział na pozycje jest tylko dla faktur zakupowych' }, { status: 400 }),
    }
  }
  return { supabase, invoice }
}

async function storedLines(supabase: ReturnType<typeof createServiceRoleClient>, invoiceId: string) {
  const { data } = await supabase
    .from('invoice_line_allocations')
    .select(LINE_COLUMNS)
    .eq('invoice_id', invoiceId)
    .order('line_no')
  return (data ?? []) as LineAllocation[]
}

/** GET — pozycje faktury: zapisane (gdy faktura jest podzielona) albo odczytane z XML. */
export async function GET(_req: NextRequest, ctx: Ctx) {
  const r = await load(ctx, false)
  if (r.error) return r.error
  const { supabase, invoice } = r
  const saved = await storedLines(supabase, invoice.id)
  if (saved.length) return NextResponse.json({ cost_split: !!invoice.cost_split, lines: saved })
  try {
    const xml = await ensureInvoiceXml(invoice)
    const lines = linesFromFa(parseFaXml(xml).lines, invoice).map(l => ({
      ...l,
      project_id: null,
      category_id: null,
      scope_id: null,
    }))
    return NextResponse.json({ cost_split: !!invoice.cost_split, lines })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 502 })
  }
}

/**
 * POST — włącza podział („KILKA”): zapisuje pozycje z XML; każda dostaje dotychczasowy
 * projekt i kategorię faktury. Faktura traci własny projekt (koszt liczony z pozycji).
 */
export async function POST(_req: NextRequest, ctx: Ctx) {
  const r = await load(ctx, true)
  if (r.error) return r.error
  const { supabase, invoice } = r
  let lines = await storedLines(supabase, invoice.id)
  if (!lines.length) {
    let parsed
    try {
      parsed = linesFromFa(parseFaXml(await ensureInvoiceXml(invoice)).lines, invoice)
    } catch (e) {
      return NextResponse.json({ error: safeErrorText(e) }, { status: 502 })
    }
    const rows = parsed.map(l => ({
      ...l,
      company_id: invoice.company_id,
      invoice_id: invoice.id,
      project_id: invoice.project_id ?? null,
      category_id: invoice.category_id ?? null,
      scope_id: invoice.scope_id ?? null,
    }))
    const { error } = await supabase
      .from('invoice_line_allocations')
      .upsert(rows, { onConflict: 'invoice_id,line_no', ignoreDuplicates: true })
    if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
    lines = await storedLines(supabase, invoice.id)
  }
  const { error } = await supabase
    .from('ksef_imported_invoices')
    .update({ cost_split: true, project_id: null, updated_at: new Date().toISOString() })
    .eq('id', invoice.id)
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  return NextResponse.json({ cost_split: true, lines })
}

/** PATCH — body { line_no, project_id?, category_id?, scope_id? } (null = koszt ogólny / bez kategorii). */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  const r = await load(ctx, true)
  if (r.error) return r.error
  const { supabase, invoice } = r
  if (!invoice.cost_split)
    return NextResponse.json({ error: 'Faktura nie jest podzielona na pozycje' }, { status: 400 })
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const lineNo = Math.floor(Number(body.line_no))
  if (!Number.isFinite(lineNo)) return NextResponse.json({ error: 'Brak numeru pozycji' }, { status: 400 })
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (body.project_id !== undefined) {
    if (body.project_id === null || body.project_id === '') update.project_id = null
    else {
      const { data: p } = await supabase
        .from('projects')
        .select('company_id')
        .eq('id', String(body.project_id))
        .maybeSingle()
      if (!p || p.company_id !== invoice.company_id) return apiError(400, 'project_not_found')
      update.project_id = String(body.project_id)
    }
  }
  if (body.scope_id !== undefined) {
    if (body.scope_id === null || body.scope_id === '') update.scope_id = null
    else {
      const { data: sc } = await supabase
        .from('invoice_scopes')
        .select('company_id, archived_at')
        .eq('id', String(body.scope_id))
        .maybeSingle()
      if (!sc || sc.company_id !== invoice.company_id) return apiError(400, 'scope_not_found')
      if (sc.archived_at) return NextResponse.json({ error: 'Ten zakres jest zarchiwizowany' }, { status: 400 })
      update.scope_id = String(body.scope_id)
    }
  }
  if (body.category_id !== undefined) {
    if (body.category_id === null || body.category_id === '') update.category_id = null
    else {
      const { data: c } = await supabase
        .from('invoice_categories')
        .select('company_id, archived_at')
        .eq('id', String(body.category_id))
        .maybeSingle()
      if (!c || c.company_id !== invoice.company_id) return apiError(400, 'category_not_found')
      if (c.archived_at) return NextResponse.json({ error: 'Ta kategoria jest zarchiwizowana' }, { status: 400 })
      update.category_id = String(body.category_id)
    }
  }
  const { data, error } = await supabase
    .from('invoice_line_allocations')
    .update(update)
    .eq('invoice_id', invoice.id)
    .eq('line_no', lineNo)
    .select(LINE_COLUMNS)
    .maybeSingle()
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  if (!data) return apiError(404, 'item_not_found')
  return NextResponse.json({ line: data })
}

/** DELETE — wyłącza podział: usuwa przypisania pozycji, faktura wraca do jednego projektu (koszt ogólny). */
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const r = await load(ctx, true)
  if (r.error) return r.error
  const { supabase, invoice } = r
  const del = await supabase.from('invoice_line_allocations').delete().eq('invoice_id', invoice.id)
  if (del.error) return NextResponse.json({ error: safeErrorText(del.error?.message) }, { status: 400 })
  const { error } = await supabase
    .from('ksef_imported_invoices')
    .update({ cost_split: false, updated_at: new Date().toISOString() })
    .eq('id', invoice.id)
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  return NextResponse.json({ cost_split: false })
}
