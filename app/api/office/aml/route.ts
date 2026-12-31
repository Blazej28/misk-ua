import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError } from '@/lib/auth/company-access'
import { amlContext, CARD_COLS, clientAllowed, logAml, missingTables, type CardRow } from '@/lib/aml/server'
import { cardStatus, effectiveRisk, missingSteps } from '@/lib/aml/core'
import { adoptProcedure } from '@/lib/aml/procedure-server'
import { AML_T, isPersonForm } from '@/lib/aml/texts'
import { safeErrorText } from '@/lib/security/safe-error'
import { rowsIn } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

/**
 * GET /api/office/aml?office=<firma biura> — Panel biura → „AML”: klienci z kartą AML (status, ryzyko, przegląd),
 * rejestr zgłoszeń biura, procedura i szkolenia.
 */
export async function GET(request: NextRequest) {
  const c = await amlContext(request.nextUrl.searchParams.get('office'))
  if (c.error) return c.error
  const { ctx } = c
  const db = createServiceRoleClient()
  const ids = ctx.clients.length ? ctx.clients.map(x => x.id) : ['__none__']
  const [cards, owners, reports, settings, trainings] = await Promise.all([
    rowsIn(
      ids,
      part => db.from('aml_client_cards').select(CARD_COLS).eq('office_key', ctx.officeKey).in('company_id', part),
      { key: 'company_id' },
    ),
    rowsIn(ids, part =>
      db
        .from('aml_persons')
        .select('company_id')
        .eq('office_key', ctx.officeKey)
        .in('company_id', part)
        .eq('role', 'beneficial_owner'),
    ),
    db
      .from('aml_reports')
      .select('*')
      .eq('office_key', ctx.officeKey)
      .order('created_at', { ascending: false })
      .limit(500),
    db.from('aml_office_settings').select('*').eq('office_key', ctx.officeKey).maybeSingle(),
    db
      .from('aml_trainings')
      .select('*')
      .eq('office_key', ctx.officeKey)
      .order('trained_at', { ascending: false })
      .limit(500),
  ])
  const firstErr = [cards, owners, reports, settings, trainings].find(r => r.error)?.error
  if (firstErr) {
    if (missingTables(firstErr.message))
      return NextResponse.json(
        { success: true, notReady: true, office: { key: ctx.officeKey, name: ctx.officeName }, clients: [] },
        { headers: NO_STORE },
      )
    return jsonError(500, AML_T.errors.load)
  }
  const byCompany = new Map(((cards.data ?? []) as unknown as CardRow[]).map(r => [r.company_id, r]))
  const ownerCount = new Map<string, number>()
  for (const r of (owners.data ?? []) as { company_id: string }[])
    ownerCount.set(r.company_id, (ownerCount.get(r.company_id) ?? 0) + 1)
  const today = todayInCountry()
  const clients = ctx.clients.map(x => {
    const card = byCompany.get(x.id) ?? null
    const type = card?.client_type ?? (isPersonForm(x.legal_form) ? 'person' : 'company')
    const n = ownerCount.get(x.id) ?? 0
    return {
      id: x.id,
      name: x.name,
      nip: x.nip,
      legal_form: x.legal_form,
      client_type: type,
      status: cardStatus(card, today, type, n),
      missing: missingSteps(card, type, n),
      risk: card ? effectiveRisk(card) : null,
      identified_at: card?.identified_at ?? null,
      next_review_at: card?.next_review_at ?? null,
      registry_checked_at: card?.registry_checked_at ?? null,
      pep_checked_at: card?.pep_checked_at ?? null,
      sanctions_checked_at: card?.sanctions_checked_at ?? null,
      sanctions_found: card?.sanctions_found ?? false,
      beneficial_owners: n,
    }
  })
  return NextResponse.json(
    {
      success: true,
      office: { key: ctx.officeKey, name: ctx.officeName, id: ctx.officeId },
      clients,
      reports: reports.data ?? [],
      settings: settings.data ?? null,
      trainings: trainings.data ?? [],
    },
    { headers: NO_STORE },
  )
}

const str = (v: unknown, max = 2000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
const num = (v: unknown) =>
  v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null

/** POST /api/office/aml — { office, action, … }: review_tx, undo_review, save_report, save_settings, adopt_procedure, add_training, delete_training. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const c = await amlContext(str(body.office), { write: true })
  if (c.error) return c.error
  const { ctx } = c
  const db = createServiceRoleClient()
  const fail = (e: { message?: string } | null) =>
    e ? jsonError(500, missingTables(e.message) ? AML_T.errors.load : AML_T.errors.save) : null

  switch (body.action) {
    case 'review_tx': {
      const company = str(body.company_id)
      const key = str(body.item_key, 300)
      const decision = body.decision === 'suspicious' ? 'suspicious' : 'ok'
      if (!clientAllowed(ctx, company) || !key) return jsonError(403, AML_T.errors.forbidden)
      const { error } = await db.from('aml_tx_reviews').upsert(
        {
          company_id: company,
          office_key: ctx.officeKey,
          item_key: key,
          decision,
          note: str(body.note, 1000),
          reviewed_by: ctx.user.id,
          reviewed_at: new Date().toISOString(),
        },
        { onConflict: 'company_id,item_key,office_key' },
      )
      if (error) return fail(error)!
      await logAml(ctx, company, 'tx_reviewed', { item_key: key, decision, amount: num(body.amount) })
      return NextResponse.json({ success: true }, { headers: NO_STORE })
    }
    case 'undo_review': {
      const company = str(body.company_id)
      const key = str(body.item_key, 300)
      if (!clientAllowed(ctx, company) || !key) return jsonError(403, AML_T.errors.forbidden)
      const { error } = await db
        .from('aml_tx_reviews')
        .delete()
        .eq('company_id', company!)
        .eq('office_key', ctx.officeKey)
        .eq('item_key', key)
      if (error) return fail(error)!
      await logAml(ctx, company, 'tx_review_undone', { item_key: key })
      return NextResponse.json({ success: true }, { headers: NO_STORE })
    }
    case 'save_report': {
      const company = str(body.company_id)
      if (company && !clientAllowed(ctx, company)) return jsonError(403, AML_T.errors.forbidden)
      const description = str(body.description, 4000)
      if (!description) return jsonError(400, AML_T.reports.description)
      const status = ['draft', 'sent', 'not_sent'].includes(String(body.status)) ? String(body.status) : 'draft'
      const row = {
        office_key: ctx.officeKey,
        company_id: company,
        company_name: company ? (ctx.clients.find(x => x.id === company)?.name ?? null) : null,
        item_key: str(body.item_key, 300),
        tx_date: day(body.tx_date),
        amount: num(body.amount),
        currency: str(body.currency, 3),
        description,
        status,
        decision_reason: str(body.decision_reason, 4000),
        sent_at: day(body.sent_at),
        reference_no: str(body.reference_no, 100),
        updated_at: new Date().toISOString(),
      }
      const id = str(body.id, 64)
      const res = id
        ? await db
            .from('aml_reports')
            .update(row)
            .eq('id', id)
            .eq('office_key', ctx.officeKey)
            .select('id')
            .maybeSingle()
        : await db
            .from('aml_reports')
            .insert({ ...row, created_by: ctx.user.id })
            .select('id')
            .single()
      if (res.error) return fail(res.error)!
      await logAml(ctx, company, id ? 'report_updated' : 'report_created', {
        report_id: (res.data as { id: string } | null)?.id,
        status,
      })
      return NextResponse.json({ success: true, id: (res.data as { id: string } | null)?.id }, { headers: NO_STORE })
    }
    case 'save_settings': {
      const { error } = await db.from('aml_office_settings').upsert(
        {
          office_key: ctx.officeKey,
          responsible_name: str(body.responsible_name, 200),
          responsible_role: str(body.responsible_role, 200),
          procedure_adopted_at: day(body.procedure_adopted_at),
          procedure_reviewed_at: day(body.procedure_reviewed_at),
          risk_assessment_at: day(body.risk_assessment_at),
          whistleblowing: body.whistleblowing === true,
          updated_at: new Date().toISOString(),
          updated_by: ctx.user.id,
        },
        { onConflict: 'office_key' },
      )
      if (error) return fail(error)!
      await logAml(ctx, null, 'settings_saved')
      return NextResponse.json({ success: true }, { headers: NO_STORE })
    }
    case 'adopt_procedure': {
      const problem = await adoptProcedure(ctx, str(body.key)).catch(e => {
        console.error('[aml-procedura]', safeErrorText(e))
        return AML_T.errors.save
      })
      return problem ? jsonError(400, problem) : NextResponse.json({ success: true }, { headers: NO_STORE })
    }
    case 'add_training': {
      const person = str(body.person_name, 200)
      const date = day(body.trained_at)
      if (!person || !date) return jsonError(400, AML_T.office.person)
      const { error } = await db.from('aml_trainings').insert({
        office_key: ctx.officeKey,
        person_name: person,
        trained_at: date,
        topic: str(body.topic, 300),
        created_by: ctx.user.id,
      })
      if (error) return fail(error)!
      await logAml(ctx, null, 'training_added', { person, date })
      return NextResponse.json({ success: true }, { headers: NO_STORE })
    }
    case 'delete_training': {
      const id = str(body.id, 64)
      if (!id) return jsonError(400, AML_T.errors.save)
      const { error } = await db.from('aml_trainings').delete().eq('id', id).eq('office_key', ctx.officeKey)
      if (error) return fail(error)!
      await logAml(ctx, null, 'training_deleted', { id })
      return NextResponse.json({ success: true }, { headers: NO_STORE })
    }
  }
  return jsonError(400, AML_T.errors.save)
}
