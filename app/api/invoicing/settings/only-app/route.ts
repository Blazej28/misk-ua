import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { numberingContext } from '@/lib/invoicing/number-series'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

/**
 * „Fakturuję tylko w MiSKa” — firma nie używa już innego programu do faktur.
 * GET ?company_id=…  → { only_this_app, since, archived, outside }
 * POST { company_id, enabled } → włącza / wyłącza (zawsze można wrócić).
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [s, a] = await Promise.all([
    supabase
      .from('invoice_settings')
      .select('only_this_app, only_this_app_since')
      .eq('company_id', companyId!)
      .maybeSingle(),
    supabase
      .from('archived_invoices')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId!)
      .eq('kind', 'sale'),
  ])
  if (s.error) return dbError(s.error.message)
  const on = !!s.data?.only_this_app
  const since = (s.data?.only_this_app_since as string | null) ?? null
  // Faktury sprzedaży wystawione poza MiSKa (z KSeF) od dnia włączenia
  let outside = 0
  if (on && since) {
    const { count } = await supabase
      .from('ksef_imported_invoices')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId!)
      .eq('subject_type', 'Subject1')
      .gte('issue_date', since)
      .neq('review_status', 'hidden')
    const { data: own } = await allRows(
      supabase
        .from('sales_invoices')
        .select('ksef_number')
        .eq('company_id', companyId!)
        .not('ksef_number', 'is', null)
        .gte('issue_date', since),
    )
    if (count) {
      const ownSet = new Set((own ?? []).map(r => r.ksef_number))
      const { data: k } = await allRows(
        supabase
          .from('ksef_imported_invoices')
          .select('ksef_number')
          .eq('company_id', companyId!)
          .eq('subject_type', 'Subject1')
          .gte('issue_date', since)
          .neq('review_status', 'hidden'),
      )
      outside = (k ?? []).filter(r => !r.ksef_number || !ownSet.has(r.ksef_number)).length
    }
  }
  return NextResponse.json({ only_this_app: on, since, archived: a.count ?? 0, outside })
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const enabled = body.enabled === true
  const supabase = createServiceRoleClient()
  const patch = {
    only_this_app: enabled,
    only_this_app_since: enabled ? todayInCountry() : null,
    updated_at: new Date().toISOString(),
  }
  const { data: existing } = await supabase
    .from('invoice_settings')
    .select('company_id')
    .eq('company_id', companyId!)
    .maybeSingle()
  if (existing) {
    const { error } = await supabase.from('invoice_settings').update(patch).eq('company_id', companyId!)
    if (error) return dbError(error.message)
  } else {
    // Bez zapisanych ustawień: zachowujemy numerację wykrytą z historii (KSeF / archiwum), a nie domyślną
    const ctx = await numberingContext(companyId!)
    const { error } = await supabase.from('invoice_settings').insert({
      company_id: companyId,
      number_pattern: ctx.main.pattern,
      number_reset: ctx.main.reset,
      correction_pattern: ctx.correction,
      ...patch,
    })
    if (error) return dbError(error.message)
  }
  return NextResponse.json({ ok: true, only_this_app: enabled, since: patch.only_this_app_since })
}
