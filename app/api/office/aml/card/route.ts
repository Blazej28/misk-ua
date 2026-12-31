import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError } from '@/lib/auth/company-access'
import {
  amlContext,
  CARD_COLS,
  clientAllowed,
  logAml,
  missingTables,
  PERSON_COLS,
  type CardRow,
} from '@/lib/aml/server'
import { nextReviewDate, RISK_FACTORS, riskScore, type RiskAnswers, type RiskLevel } from '@/lib/aml/core'
import { registryHistory } from '@/lib/registry/registry-history'
import { AML_T, isPersonForm } from '@/lib/aml/texts'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

/** GET /api/office/aml/card?office=&company= — karta AML klienta, osoby i historia zmian. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const c = await amlContext(sp.get('office'))
  if (c.error) return c.error
  const company = sp.get('company')
  if (!clientAllowed(c.ctx, company)) return jsonError(403, AML_T.errors.forbidden)
  const db = createServiceRoleClient()
  // Tylko dokumentacja tego biura: podejrzeń innego biura (i klienta) ta osoba nie może poznać (audyt P3-01)
  const key = c.ctx.officeKey
  const [card, persons, events, registry] = await Promise.all([
    db.from('aml_client_cards').select(CARD_COLS).eq('company_id', company!).eq('office_key', key).maybeSingle(),
    db
      .from('aml_persons')
      .select(PERSON_COLS)
      .eq('company_id', company!)
      .eq('office_key', key)
      .order('created_at')
      .limit(200),
    db
      .from('aml_events')
      .select('id, action, details, user_id, created_at')
      .eq('company_id', company!)
      .eq('office_key', key)
      .order('created_at', { ascending: false })
      .limit(50),
    registryHistory(company!).catch(() => null),
  ])
  const err = card.error ?? persons.error
  if (err) return jsonError(500, AML_T.errors.load)
  const info = c.ctx.clients.find(x => x.id === company)!
  const evRows = (events.data ?? []) as {
    id: string
    action: string
    details: Record<string, unknown>
    user_id: string | null
    created_at: string
  }[]
  const userIds = [...new Set(evRows.map(e => e.user_id).filter(Boolean))] as string[]
  const { data: users } = userIds.length
    ? await db.from('users').select('id, name, email').in('id', userIds)
    : { data: [] }
  const nameOf = new Map(
    ((users ?? []) as { id: string; name: string | null; email: string | null }[]).map(u => [
      String(u.id),
      u.name || u.email || '',
    ]),
  )
  return NextResponse.json(
    {
      success: true,
      company: {
        id: info.id,
        name: info.name,
        nip: info.nip,
        legal_form: info.legal_form,
        default_type: isPersonForm(info.legal_form) ? 'person' : 'company',
      },
      card: card.data ?? null,
      persons: persons.data ?? [],
      // null = nie udało się odczytać (karta pokazuje to wprost, a nie „brak zmian”)
      registry,
      events: evRows.map(e => ({ ...e, user_name: e.user_id ? (nameOf.get(e.user_id) ?? null) : null })),
    },
    { headers: NO_STORE },
  )
}

const str = (v: unknown, max = 2000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
const level = (v: unknown): RiskLevel | null => (v === 'low' || v === 'standard' || v === 'high' ? v : null)

interface PersonIn {
  role?: string
  full_name?: string
  birth_date?: string
  citizenship?: string
  id_number?: string
  id_document?: string
  share_percent?: number | string | null
  control_type?: string
  pep?: boolean
}

/** PUT /api/office/aml/card — zapis karty i osób (osoby zastępowane w całości). Poziom ryzyka i przegląd liczy serwer. */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const c = await amlContext(str(body.office), { write: true })
  if (c.error) return c.error
  const { ctx } = c
  const company = str(body.company_id)
  if (!clientAllowed(ctx, company)) return jsonError(403, AML_T.errors.forbidden)
  const db = createServiceRoleClient()

  const answers: RiskAnswers = {}
  const rawAnswers = (body.risk_answers ?? {}) as Record<string, unknown>
  for (const f of RISK_FACTORS) if (rawAnswers[f.key] === true) answers[f.key] = true
  const persons = (Array.isArray(body.persons) ? (body.persons as PersonIn[]) : [])
    .filter(p => str(p.full_name))
    .slice(0, 50)
    .map(p => ({
      company_id: company!,
      office_key: ctx.officeKey,
      role: p.role === 'representative' || p.role === 'client' ? p.role : 'beneficial_owner',
      full_name: str(p.full_name, 200)!,
      birth_date: day(p.birth_date),
      citizenship: str(p.citizenship, 80),
      id_number: str(p.id_number, 40),
      id_document: str(p.id_document, 60),
      share_percent:
        p.share_percent === null || p.share_percent === '' || p.share_percent === undefined
          ? null
          : Math.max(0, Math.min(100, Number(p.share_percent) || 0)),
      control_type: str(p.control_type, 200),
      pep: p.pep === true,
    }))
  const pepFound = body.pep_found === true
  const sanctionsFound = body.sanctions_found === true
  const registryDiscrepancy = body.registry_discrepancy === true
  const computed = riskScore({
    answers,
    anyPep: persons.some(p => p.pep),
    pepFound,
    sanctionsFound,
    registryDiscrepancy,
  })
  const override = level(body.risk_override)
  const overrideReason = str(body.risk_override_reason, 2000)
  if (override && override !== computed.level && !overrideReason) return jsonError(400, AML_T.card.overrideReason)
  const effective = override ?? computed.level
  const lastReview = day(body.last_review_at) ?? day(body.identified_at) ?? todayInCountry()

  const { data: before } = await db
    .from('aml_client_cards')
    .select(CARD_COLS)
    .eq('company_id', company!)
    .eq('office_key', ctx.officeKey)
    .maybeSingle()
  const row = {
    company_id: company!,
    office_key: ctx.officeKey,
    client_type: body.client_type === 'person' ? 'person' : 'company',
    identified_at: day(body.identified_at),
    identified_by: day(body.identified_at)
      ? (before as CardRow | null)?.identified_at === day(body.identified_at)
        ? ((before as CardRow | null)?.identified_by ?? ctx.user.id)
        : ctx.user.id
      : null,
    identification_method: ['in_person', 'remote_esign', 'remote_other'].includes(String(body.identification_method))
      ? String(body.identification_method)
      : null,
    relationship_purpose: str(body.relationship_purpose),
    relationship_start: day(body.relationship_start),
    relationship_end: day(body.relationship_end),
    registry_checked_at: day(body.registry_checked_at),
    registry_discrepancy: registryDiscrepancy,
    registry_note: str(body.registry_note),
    pep_checked_at: day(body.pep_checked_at),
    pep_found: pepFound,
    sanctions_checked_at: day(body.sanctions_checked_at),
    sanctions_found: sanctionsFound,
    risk_answers: answers,
    risk_level: computed.level,
    risk_override: override && override !== computed.level ? override : null,
    risk_override_reason: override && override !== computed.level ? overrideReason : null,
    last_review_at: lastReview,
    next_review_at: nextReviewDate(lastReview, effective),
    notes: str(body.notes, 4000),
    updated_at: new Date().toISOString(),
    updated_by: ctx.user.id,
  }
  const saved = await db.from('aml_client_cards').upsert(row, { onConflict: 'company_id,office_key' })
  if (saved.error) return jsonError(500, missingTables(saved.error.message) ? AML_T.errors.load : AML_T.errors.save)
  // Najpierw nowe osoby, potem usunięcie starych: przerwanie w połowie nie zostawi karty bez beneficjentów
  const old = await db.from('aml_persons').select('id').eq('company_id', company!).eq('office_key', ctx.officeKey)
  if (old.error) return jsonError(500, AML_T.errors.save)
  if (persons.length) {
    const ins = await db.from('aml_persons').insert(persons)
    if (ins.error) return jsonError(500, AML_T.errors.save)
  }
  const oldIds = (old.data ?? []).map(p => p.id as string)
  if (oldIds.length) {
    const del = await db
      .from('aml_persons')
      .delete()
      .eq('company_id', company!)
      .eq('office_key', ctx.officeKey)
      .in('id', oldIds)
    if (del.error) return jsonError(500, AML_T.errors.save)
  }
  await logAml(ctx, company, before ? 'card_updated' : 'card_created', {
    risk: effective,
    next_review_at: row.next_review_at,
    persons: persons.length,
    changed: before
      ? changedFields(before as unknown as Record<string, unknown>, row as unknown as Record<string, unknown>)
      : [],
  })
  return NextResponse.json(
    { success: true, risk: computed, effective, next_review_at: row.next_review_at },
    { headers: NO_STORE },
  )
}

/** Nazwy zmienionych pól (bez wartości – historia nie powiela danych osobowych). */
function changedFields(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const skip = new Set(['updated_at', 'updated_by', 'office_key', 'identified_by'])
  return Object.keys(b).filter(k => !skip.has(k) && JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null))
}
