import { allRows } from '@/lib/supabase/fetch-all'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'
import { cleanKit, cleanMaterial } from '@/lib/invoicing/materials'
import { MATERIALS_SQL_HINT, materialsMissing, recomputeKitProducts } from '@/lib/invoicing/materials-store'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

type Kind = 'material' | 'kit'
const table = (k: Kind) => (k === 'kit' ? 'costing_kits' : 'costing_materials')
const kindOf = (v: unknown): Kind => (v === 'kit' ? 'kit' : 'material')

async function access(id: string, kind: Kind, write: boolean) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from(table(kind)).select('id, company_id').eq('id', id).maybeSingle()
  if (!data) return { error: apiError(404, 'not_found') }
  const companyId = data.company_id as string
  const g = await guardCompany(
    companyId,
    write ? 'invoices' : undefined,
    write ? undefined : 'invoices',
    'offers',
    write,
  )
  if (g.error) return { error: g.error }
  const settings = await loadCostingSettings(companyId)
  if (!settings) return { error: apiError(403, 'pricing_disabled') }
  return { companyId, settings, user: g.user, supabase }
}

const fail = (m: string) =>
  materialsMissing(m) ? NextResponse.json({ error: MATERIALS_SQL_HINT }, { status: 500 }) : dbError(m)

/**
 * PATCH /api/invoicing/costing/materials/[id] — zmiana materiału albo zestawu (type=kit).
 * approve=true: tylko zatwierdza propozycje (materiał albo wszystkie składniki zestawu razem z cenami jego materiałów), bez zmiany wartości.
 * Po zmianie pozycje cennika z przypisanym zestawem są przeliczane (materiał pomocniczy i cena).
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const kind = kindOf(body.type)
  const a = await access(id, kind, true)
  if ('error' in a) return a.error
  const { supabase, companyId, settings, user } = a
  const now = new Date().toISOString()

  if (kind === 'material') {
    if (body.approve === true) {
      const { error } = await supabase
        .from('costing_materials')
        .update({ proposal: false, updated_by: user.id, updated_at: now })
        .eq('id', id)
      if (error) return fail(error.message)
    } else {
      const parsed = cleanMaterial(body)
      if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
      const { error } = await supabase
        .from('costing_materials')
        .update({ ...parsed.row, updated_by: user.id, updated_at: now })
        .eq('id', id)
      if (error) return fail(error.message)
    }
  } else if (body.approve === true) {
    // „Zatwierdź wszystkie składniki”: zużycia w zestawie i ceny materiałów, z których zestaw się składa.
    // Bez zatwierdzenia cen materiałów zestaw dalej pokazywał „N wartości do sprawdzenia”.
    const { data: kitItems, error } = await supabase
      .from('costing_kit_items')
      .update({ proposal: false })
      .eq('kit_id', id)
      .select('material_id')
    if (error) return fail(error.message)
    const materialIds = [...new Set((kitItems ?? []).map(i => i.material_id as string).filter(Boolean))]
    if (materialIds.length) {
      const { error: me } = await supabase
        .from('costing_materials')
        .update({ proposal: false, updated_by: user.id, updated_at: now })
        .eq('company_id', companyId)
        .eq('proposal', true)
        .in('id', materialIds)
      if (me) return fail(me.message)
    }
  } else {
    const { data: mats, error: me } = await allRows(
      supabase.from('costing_materials').select('id').eq('company_id', companyId),
    )
    if (me) return fail(me.message)
    const parsed = cleanKit(body, new Set((mats ?? []).map(m => m.id as string)))
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const { error } = await supabase
      .from('costing_kits')
      .update({ ...parsed.row, updated_by: user.id, updated_at: now })
      .eq('id', id)
    if (error) return fail(error.message)
    const { error: de } = await supabase.from('costing_kit_items').delete().eq('kit_id', id)
    if (de) return fail(de.message)
    if (parsed.items.length) {
      const { error: ie } = await supabase
        .from('costing_kit_items')
        .insert(parsed.items.map((it, i) => ({ ...it, kit_id: id, sort: i + 1 })))
      if (ie) return fail(ie.message)
    }
  }
  try {
    const repriced = await recomputeKitProducts(companyId, settings, kind === 'kit' ? id : undefined)
    return NextResponse.json({ ok: true, repriced })
  } catch (e) {
    return fail(safeErrorText((e as Error).message))
  }
}

/** DELETE /api/invoicing/costing/materials/[id]?type=material|kit */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const kind = kindOf(request.nextUrl.searchParams.get('type'))
  const a = await access(id, kind, true)
  if ('error' in a) return a.error
  const { supabase, companyId, settings } = a
  const { error } = await supabase.from(table(kind)).delete().eq('id', id)
  if (error) return fail(safeErrorText(error.message))
  // Usunięty materiał znika ze składników zestawów, więc przeliczamy pozycje z zestawami
  try {
    const repriced = kind === 'material' ? await recomputeKitProducts(companyId, settings) : 0
    return NextResponse.json({ ok: true, repriced })
  } catch (e) {
    return fail(safeErrorText((e as Error).message))
  }
}
