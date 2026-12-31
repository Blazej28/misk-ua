import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { decisionStats, type StatDecision, type StatOutcome } from '@/lib/decisions/stats-core'
import { recordOutcome } from '@/lib/decisions/store'
import { logIntelAccess } from '@/lib/decisions/intel-log'
import type { OutcomeKind, OutcomeSource } from '@/lib/decisions/core'

export const dynamic = 'force-dynamic'

/**
 * GET /api/nimda/skutecznosc-podpowiedzi?days=90
 * Skuteczność podpowiedzi programu i AI wg decyzji księgowych (zgodność z księgowymi) oraz osobno potwierdzona
 * niezależnie; podział wg obszaru, rodzaju dokumentu, wersji modelu, rodzaju przypadku i deklarowanej pewności.
 * Do tego ostatnie decyzje (do wpisania wyniku niezależnej kontroli). Tylko superadmin.
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const days = Math.min(730, Math.max(1, Number(request.nextUrl.searchParams.get('days')) || 90))
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const sb = createServiceRoleClient()
  await logIntelAccess(sb, g.user.email || g.user.id, 'podgląd', `Skuteczność podpowiedzi (${days} dni)`)
  const sel =
    'id, case_id, proposal_key, company_id, area, year, document_type, model_version, case_type, rule_code, ai_proposal, ai_confidence_label, ai_confidence, decision, justification, supersedes_id, decided_at'
  const rows: (StatDecision & Record<string, unknown>)[] = []
  for (let page = 0; page < 10; page++) {
    const { data, error } = await sb
      .from('accounting_decisions')
      .select(sel)
      .gte('decided_at', since)
      .order('decided_at', { ascending: false })
      .order('id')
      .range(page * 1000, page * 1000 + 999)
    if (error)
      return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
    rows.push(...((data ?? []) as unknown as (StatDecision & Record<string, unknown>)[]))
    if ((data ?? []).length < 1000) break
  }
  const outcomes: (StatOutcome & { description: string; recorded_at: string })[] = []
  const ids = rows.map(r => r.id)
  for (let i = 0; i < ids.length; i += 500) {
    const { data } = await sb
      .from('accounting_decision_outcomes')
      .select('decision_id, kind, source, description, recorded_at')
      .in('decision_id', ids.slice(i, i + 500))
      .order('recorded_at', { ascending: true })
    outcomes.push(...((data ?? []) as (StatOutcome & { description: string; recorded_at: string })[]))
  }
  const stats = decisionStats(rows, outcomes)
  const companyIds = [...new Set(rows.slice(0, 50).map(r => r.company_id))]
  const { data: cos } = companyIds.length
    ? await sb.from('companies').select('id, name').in('id', companyIds)
    : { data: [] }
  const names = new Map((cos ?? []).map(c => [c.id, c.name]))
  const recent = rows.slice(0, 50).map(r => ({
    ...r,
    company_name: names.get(r.company_id) ?? null,
    outcomes: outcomes.filter(o => o.decision_id === r.id),
  }))
  return NextResponse.json({ days, stats, recent }, { headers: { 'Cache-Control': 'no-store' } })
}

/**
 * POST { decision_id, kind: 'potwierdzona' | 'zakwestionowana' | 'blad_po_zatwierdzeniu', source, description, legal_basis? }
 * Wynik niezależnej kontroli decyzji (specjalista, kontrola urzędu, audyt, test). Tylko dopisywanie.
 */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = await request.json().catch(() => ({}))
  const kind = String(body.kind ?? '') as OutcomeKind
  const source = String(body.source ?? '') as OutcomeSource
  if (!['potwierdzona', 'zakwestionowana', 'blad_po_zatwierdzeniu'].includes(kind))
    return apiError(400, 'unknown_action')
  if (!['specjalista', 'kontrola_urzedu', 'audyt', 'test_automatyczny'].includes(source))
    return NextResponse.json({ error: 'Wybierz źródło niezależnego ustalenia' }, { status: 400 })
  const sb = createServiceRoleClient()
  const { data: d } = await sb
    .from('accounting_decisions')
    .select('company_id')
    .eq('id', String(body.decision_id ?? ''))
    .maybeSingle()
  if (!d) return NextResponse.json({ error: 'Nie ma takiej decyzji' }, { status: 404 })
  const r = await recordOutcome(sb, {
    companyId: d.company_id,
    decisionId: String(body.decision_id),
    kind,
    source,
    description: String(body.description ?? ''),
    legalBasis: typeof body.legal_basis === 'string' ? body.legal_basis : null,
    recordedBy: g.user.id,
  })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await logIntelAccess(sb, g.user.email || g.user.id, `wynik kontroli: ${kind}`, String(body.decision_id))
  return NextResponse.json({ ok: true })
}
