import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { proposalsOf, type SurveyRow } from '@/lib/value-survey/core'
import { collectNeeds, upcomingRanking, type NeedsRow } from '@/lib/onboarding/needs'
import { groupNeeds } from '@/lib/onboarding/needs-ai'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const NO_STORE = { 'Cache-Control': 'no-store' }
const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === 'PGRST205' || e.code === '42P01' || e.code === '42703' || e.code === 'PGRST204' || /does not exist|schema cache/i.test(e.message ?? ''))

/** Wiersze onboardingu z firmami, które nie są usunięte (module_wishes tylko po migracji 181). */
async function loadRows(): Promise<{ rows: NeedsRow[]; names: Map<string, string> }> {
  const supabase = createServiceRoleClient()
  const read = (cols: string) => supabase.from('company_onboarding').select(cols).limit(5000)
  let res = await read('company_id, analysis, suggested_modules, module_wishes')
  if (res.error && missing(res.error)) res = await read('company_id, analysis, suggested_modules')
  if (res.error) throw new Error(res.error.message)
  const all = (res.data ?? []) as unknown as NeedsRow[]
  const ids = all.map(r => r.company_id)
  const { data: cos } = ids.length ? await supabase.from('companies').select('id, name, deleted_at').in('id', ids) : { data: [] }
  const live = ((cos ?? []) as { id: string; name: string; deleted_at: string | null }[]).filter(c => !c.deleted_at)
  const names = new Map(live.map(c => [c.id, c.name]))
  return { rows: all.filter(r => names.has(r.company_id)), names }
}

/** Propozycje z ankiety wartości (MISK-006); brak tabeli = pusta lista. */
async function loadSurvey() {
  const { data, error } = await createServiceRoleClient().from('value_survey').select('user_id, company_id, completed_at, missing, dream_feature').limit(5000)
  if (error) return []
  const rows = (data ?? []) as (SurveyRow & { company_id: string | null })[]
  const company = new Map(rows.map(r => [r.user_id, r.company_id]))
  return proposalsOf(rows).map(p => ({ ...p, companyId: company.get(p.user) ?? null }))
}

async function needs() {
  const [{ rows, names }, survey] = await Promise.all([loadRows(), loadSurvey()])
  return { rows, names, items: collectNeeds(rows, survey) }
}

/** GET /api/nimda/onboarding/needs – raport potrzeb klientów: ranking modułów „wkrótce”, ostatnie grupy AI, lista potrzeb (superadmin). */
export async function GET() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  try {
    const { rows, names, items } = await needs()
    const { data: grp, error: ge } = await createServiceRoleClient()
      .from('onboarding_need_groups')
      .select('created_at, items_count, groups, model')
      .order('id', { ascending: false })
      .limit(1)
    const ranking = upcomingRanking(rows).map(r => ({ ...r, companies: r.companyIds.map(id => names.get(id) ?? id) }))
    return NextResponse.json(
      {
        success: true,
        companies: rows.length,
        interviewed: rows.filter(r => r.analysis).length,
        ranking,
        items: items.map(i => ({ ...i, company: i.companyId ? (names.get(i.companyId) ?? null) : null })),
        groups: grp?.[0] ?? null,
        groupsReady: !missing(ge),
      },
      { headers: NO_STORE },
    )
  } catch (e) {
    return NextResponse.json({ success: false, error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}

/** POST /api/nimda/onboarding/needs { action: 'group' } – AI grupuje podobne potrzeby i zapisuje ranking. */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = await request.json().catch(() => ({}))
  if (body?.action !== 'group') return jsonError(400, 'Nieznana akcja')
  try {
    const { items } = await needs()
    const { groups, model } = await groupNeeds(items)
    const row = { items_count: items.length, groups, model }
    const { error } = await createServiceRoleClient().from('onboarding_need_groups').insert(row)
    if (error) {
      if (missing(error)) return jsonError(503, 'Brak tabeli onboarding_need_groups: uruchom w Supabase skrypt scripts/182-onboarding-wywiad.sql.')
      throw new Error(error.message)
    }
    return NextResponse.json({ success: true, groups: { ...row, created_at: new Date().toISOString() } }, { headers: NO_STORE })
  } catch (e) {
    return NextResponse.json({ success: false, error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
