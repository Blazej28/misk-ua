import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { decisionStats, type StatOutcome } from '@/lib/decisions/stats-core'
import { loadConflicts, loadDecisionRows, type DecisionRow as Row } from '@/lib/decisions/conflicts-store'
import { AUTONOMY_STAGES, CURRENT_AUTONOMY_STAGE, readiness } from '@/lib/decisions/autonomy-core'
import { logIntelAccess } from '@/lib/decisions/intel-log'

export const dynamic = 'force-dynamic'

/**
 * GET /api/nimda/accounting-intelligence – przegląd: etap autonomii i gotowość obszarów (bez automatycznych
 * zmian etapu), konflikty decyzji, dziennik dostępu. Tylko superadmin; każde wejście trafia do dziennika.
 */
export async function GET() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const sb = createServiceRoleClient()
  await logIntelAccess(sb, g.user.email || g.user.id, 'podgląd', 'Accounting Intelligence')
  let rows: Row[]
  try {
    rows = await loadDecisionRows(sb, 365)
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
  const outcomes: StatOutcome[] = []
  const ids = rows.map(r => r.id)
  for (let i = 0; i < ids.length; i += 500) {
    const { data } = await sb
      .from('accounting_decision_outcomes')
      .select('decision_id, kind, source, recorded_at')
      .in('decision_id', ids.slice(i, i + 500))
      .order('recorded_at', { ascending: true })
    outcomes.push(...((data ?? []) as StatOutcome[]))
  }
  const conflicts = await loadConflicts(sb, rows)
  const since90 = new Date(Date.now() - 90 * 86_400_000).toISOString()
  const year = decisionStats(rows, outcomes)
  const last90 = decisionStats(
    rows.filter(r => r.decided_at >= since90),
    outcomes,
  )
  const areas = year.by.area.map(b => {
    const open = conflicts.filter(c => c.area === b.key && c.state.open).length
    return { area: b.key, ...readiness(b, last90.by.area.find(x => x.key === b.key) ?? null, open) }
  })
  const { data: log } = await sb
    .from('accounting_intel_access_log')
    .select('actor, action, target, created_at')
    .order('created_at', { ascending: false })
    .limit(200)
  return NextResponse.json(
    {
      stage: CURRENT_AUTONOMY_STAGE,
      stages: AUTONOMY_STAGES,
      areas,
      conflicts,
      log: log ?? [],
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST { action: 'note', key, note } – uwaga do konfliktu.
 * POST { action: 'resolve', key, resolution, chosen_decision?, condition?, note, person } – rozstrzygnięcie przez
 *   specjalistę (person: imię, nazwisko, uprawnienia). Decyzje zostają w rejestrze bez zmian.
 * POST { action: 'reopen', key, note } – ponowne otwarcie rozstrzygniętego konfliktu.
 * Reguły (kolejność, wymagane pola, kto rozstrzyga) pilnuje baza.
 */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = await request.json().catch(() => ({}))
  const sb = createServiceRoleClient()
  const me = g.user.email || g.user.id
  const key = String(body.key ?? '').slice(0, 300)
  if (!key.includes('|')) return NextResponse.json({ error: 'Brak konfliktu' }, { status: 400 })
  const area = key.split('|')[0]
  const clip = (v: unknown, n: number) => {
    const s = String(v ?? '').trim()
    return s ? s.slice(0, n) : null
  }
  let row: Record<string, unknown>
  if (body.action === 'note')
    row = { action: 'uwaga', note: clip(body.note, 2000), actor: me, actor_role: 'administrator' }
  else if (body.action === 'reopen')
    row = { action: 'ponownie_otwarty', note: clip(body.note, 2000), actor: me, actor_role: 'administrator' }
  else if (body.action === 'resolve') {
    const person = clip(body.person, 200)
    if (!person)
      return NextResponse.json(
        { error: 'Podaj specjalistę, który rozstrzyga (imię, nazwisko, uprawnienia)' },
        { status: 400 },
      )
    row = {
      action: 'rozstrzygniety',
      resolution: clip(body.resolution, 40),
      chosen_decision: body.resolution === 'jedna_poprawna' ? clip(body.chosen_decision, 20) : null,
      condition: body.resolution === 'rozne_konteksty' ? clip(body.condition, 1000) : null,
      note: clip(body.note, 2000),
      actor: `specjalista: ${person}`,
      actor_role: 'specjalista',
    }
  } else return apiError(400, 'unknown_action')
  const { error } = await sb.from('accounting_conflict_events').insert({ conflict_key: key, area, ...row })
  if (error)
    return NextResponse.json(
      { error: safeErrorText(error.message.replace(/^accounting_conflict_events: /, '')) || 'Nie udało się zapisać' },
      { status: 400 },
    )
  await logIntelAccess(sb, me, `konflikt: ${row.action}`, key)
  return NextResponse.json({ ok: true })
}
