import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireDemoOwner } from '@/lib/demo/api'
import { requireUser } from '@/lib/auth/company-access'
import { isDemoKind } from '@/lib/demo/kinds'
import { createDemoCompany, createDemoOffice, demoOfficeCompanyId } from '@/lib/demo/server'
import { enableAllModulesForSuperAdminDemo } from '@/lib/demo/all-modules'
import { recordDemoView } from '@/lib/demo/linked'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/demo/add { kind } — dodaje na koncie demo kolejne demo (np. myjnię obok firmy budowlanej).
 * Jeśli to demo już jest, zwraca istniejącą firmę.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  if (!isDemoKind(body.kind)) return NextResponse.json({ error: 'Оберіть демо' }, { status: 400 })
  const u = await requireUser()
  if (u.error) return u.error
  const g = await requireDemoOwner(u.user.id)
  if ('error' in g) return g.error
  const supabase = createServiceRoleClient()
  // Testowe panele superadmina: wszystkie moduły włączone (dla innych kont demo nic nie robi)
  const done = async (body: { companyId: unknown; accountant?: boolean; existed?: boolean }) => {
    await enableAllModulesForSuperAdminDemo(g.userId)
    return NextResponse.json({ success: true, ...body })
  }
  // Historia: które dema osoba oglądała (panel superadmina → Leady z demo)
  await recordDemoView(g.userId, body.kind).catch(() => undefined)
  if (body.kind === 'biuro') {
    // Demo biura rachunkowego: firmy-klienci, w których osoba jest księgową
    const existing = await demoOfficeCompanyId(g.userId)
    if (existing) return done({ companyId: existing, accountant: true, existed: true })
    try {
      const r = await createDemoOffice(g.userId)
      await supabase.from('demo_leads').update({ last_seen_at: new Date().toISOString() }).eq('user_id', g.userId)
      return done({ companyId: r.companyId, accountant: true })
    } catch (e) {
      console.error('[demo/add biuro]', (e as Error).message)
      return NextResponse.json({ error: 'Не вдалося підготувати демо. Спробуйте ще раз.' }, { status: 500 })
    }
  }
  const kind = body.kind
  const { data: own } = await supabase
    .from('company_users')
    .select('company_id, companies!inner(id, is_demo, demo_kind)')
    .eq('user_id', g.userId)
    .eq('companies.is_demo', true)
    .eq('companies.demo_kind', kind)
    .eq('role', 'company_owner')
    .limit(1)
  if (own && own.length) return done({ companyId: own[0].company_id, existed: true })
  try {
    const r = await createDemoCompany(g.userId, kind)
    await supabase.from('demo_leads').update({ last_seen_at: new Date().toISOString() }).eq('user_id', g.userId)
    return done({ companyId: r.companyId })
  } catch (e) {
    console.error('[demo/add]', (e as Error).message)
    return NextResponse.json({ error: 'Не вдалося підготувати демо. Спробуйте ще раз.' }, { status: 500 })
  }
}
