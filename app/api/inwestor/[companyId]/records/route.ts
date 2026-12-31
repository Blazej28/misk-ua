import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canManage, isMissingInvestorTable } from '@/lib/investor/server'
import {
  amountOrNull,
  dateOrNull,
  isFlowKind,
  isGrantStatus,
  likeExact,
  shareTotals,
  textOrNull,
} from '@/lib/investor/core'
import { emailTrustedForMatching } from '@/lib/auth/trusted-email'
import { INV_E, INV_T } from '@/lib/investor/texts'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

/**
 * Zapis w Panelu inwestora (tylko Właściciel i Administrator firmy):
 * POST {type, data} – dodaj, PATCH {type, id, data} – zmień, DELETE ?type=&id= – usuń.
 * type: stake (udziałowiec), flow (wkład/wypłata), grant.
 */

type Kind = 'stake' | 'flow' | 'grant'
const TABLE: Record<Kind, string> = { stake: 'investor_stakes', flow: 'investor_flows', grant: 'company_grants' }
const isKind = (v: unknown): v is Kind => v === 'stake' || v === 'flow' || v === 'grant'

async function guard(companyId: string) {
  const u = await requireUser()
  if (u.error) return { error: u.error }
  if (u.user.previewBy) return { error: jsonError(403, INV_E.preview) }
  if (!(await canManage(u.user.id, companyId))) return { error: jsonError(403, INV_E.managersOnly) }
  return { user: u.user }
}

function dbFail(message: string) {
  if (isMissingInvestorTable(message))
    return NextResponse.json({ error: INV_T.needsMigration, needsMigration: true }, { status: 409 })
  // Bez surowych komunikatów bazy (nazwy tabel, ograniczeń) w odpowiedzi
  return jsonError(safeErrorStatus(message), safeErrorText(message))
}

/**
 * Konto MiSK do połączenia z udziałowcem po e-mailu: dokładnie jedno pasujące konto i nie demo
 * (demo zakłada się na dowolny adres bez potwierdzenia – takie konto nie może przejąć podglądu spółki).
 */
async function accountForEmail(email: string): Promise<string | null> {
  const { data } = await createServiceRoleClient().from('users').select('id').ilike('email', likeExact(email)).limit(2)
  const rows = (data ?? []) as { id: string }[]
  if (rows.length !== 1) return null
  return (await emailTrustedForMatching(rows[0].id)) ? rows[0].id : null
}

/** Suma udziałów pozostałych udziałowców spółki + nowy udział nie może przekroczyć 100%. */
async function sharesFit(companyId: string, share: number, exceptId: string | null): Promise<boolean> {
  let q = createServiceRoleClient().from('investor_stakes').select('share_pct').eq('company_id', companyId)
  if (exceptId) q = q.neq('id', exceptId)
  const { data, error } = await q
  if (error) return true // brak tabeli itp. – zapis i tak zgłosi błąd
  return !shareTotals([...((data ?? []) as { share_pct: number | null }[]).map(r => r.share_pct), share]).over
}

async function belongs(table: string, id: unknown, companyId: string) {
  if (typeof id !== 'string' || !id) return false
  const { data } = await createServiceRoleClient()
    .from(table)
    .select('id')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()
  return !!data
}

async function clean(
  kind: Kind,
  d: Record<string, unknown>,
  companyId: string,
  partial: boolean,
  id: string | null = null,
): Promise<{ row: Record<string, unknown> } | { error: string }> {
  const row: Record<string, unknown> = {}
  const has = (k: string) => k in d
  if (kind === 'stake') {
    if (!partial || has('name')) {
      const name = textOrNull(d.name, 200)
      if (!name) return { error: INV_E.name }
      row.name = name
    }
    if (has('email')) {
      const email = textOrNull(d.email, 200)?.toLowerCase() ?? null
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: INV_E.email }
      row.email = email
      // Zmiana e-maila = ponowne połączenie z kontem (tylko prawdziwe konto; inaczej połączy się przy logowaniu)
      row.user_id = email ? await accountForEmail(email) : null
    }
    if (has('share_pct')) {
      const s = amountOrNull(d.share_pct)
      if (s !== null && s > 100) return { error: INV_E.share }
      if (s !== null && !(await sharesFit(companyId, s, id))) return { error: INV_E.shareTotal }
      row.share_pct = s
    }
    if (has('role_label')) row.role_label = textOrNull(d.role_label, 120)
    if (has('responsibility')) row.responsibility = textOrNull(d.responsibility, 500)
    if (has('panel_access')) row.panel_access = d.panel_access !== false
  } else if (kind === 'flow') {
    if (!partial || has('stake_id')) {
      if (!(await belongs('investor_stakes', d.stake_id, companyId))) return { error: INV_E.stake }
      row.stake_id = d.stake_id
    }
    if (!partial || has('kind')) {
      if (!isFlowKind(d.kind)) return { error: INV_E.kind }
      row.kind = d.kind
    }
    if (!partial || has('amount')) {
      const a = amountOrNull(d.amount)
      if (!a) return { error: INV_E.amount }
      row.amount = a
    }
    if (!partial || has('flow_date')) row.flow_date = dateOrNull(d.flow_date) ?? todayInCountry()
    if (has('project_id'))
      row.project_id = d.project_id && (await belongs('projects', d.project_id, companyId)) ? d.project_id : null
    if (has('note')) row.note = textOrNull(d.note, 500)
  } else {
    if (!partial || has('name')) {
      const name = textOrNull(d.name, 200)
      if (!name) return { error: INV_E.grantName }
      row.name = name
    }
    if (!partial || has('status')) row.status = isGrantStatus(d.status) ? d.status : 'opportunity'
    for (const k of ['amount_requested', 'amount_granted', 'amount_received', 'amount_spent'])
      if (has(k)) row[k] = amountOrNull(d[k])
    if (has('own_share_pct')) {
      const s = amountOrNull(d.own_share_pct)
      row.own_share_pct = s !== null && s > 100 ? 100 : s
    }
    for (const k of ['apply_deadline', 'settle_deadline']) if (has(k)) row[k] = dateOrNull(d[k])
    if (has('program')) row.program = textOrNull(d.program, 200)
    if (has('responsible')) row.responsible = textOrNull(d.responsible, 200)
    if (has('notes')) row.notes = textOrNull(d.notes, 1000)
    if (has('link')) {
      const link = textOrNull(d.link, 500)
      row.link = link && /^https?:\/\//i.test(link) ? link : null
    }
    if (has('project_id'))
      row.project_id = d.project_id && (await belongs('projects', d.project_id, companyId)) ? d.project_id : null
  }
  return { row }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  const g = await guard(companyId)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { type?: unknown; data?: Record<string, unknown> }
  if (!isKind(body.type)) return jsonError(400, INV_E.unknownType)
  const c = await clean(body.type, body.data ?? {}, companyId, false)
  if ('error' in c) return jsonError(400, c.error)
  const { data, error } = await createServiceRoleClient()
    .from(TABLE[body.type])
    .insert({ ...c.row, company_id: companyId, created_by: g.user.id })
    .select('id')
    .single()
  if (error) return dbFail(error.message)
  return NextResponse.json({ success: true, id: data.id })
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  const g = await guard(companyId)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as {
    type?: unknown
    id?: unknown
    data?: Record<string, unknown>
  }
  if (!isKind(body.type)) return jsonError(400, INV_E.unknownType)
  if (!(await belongs(TABLE[body.type], body.id, companyId))) return jsonError(404, INV_E.notFound)
  const c = await clean(body.type, body.data ?? {}, companyId, true, body.id as string)
  if ('error' in c) return jsonError(400, c.error)
  const row = body.type === 'flow' ? c.row : { ...c.row, updated_at: new Date().toISOString() }
  const { error } = await createServiceRoleClient()
    .from(TABLE[body.type])
    .update(row)
    .eq('id', body.id as string)
    .eq('company_id', companyId)
  if (error) return dbFail(error.message)
  return NextResponse.json({ success: true })
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  const g = await guard(companyId)
  if (g.error) return g.error
  const type = request.nextUrl.searchParams.get('type')
  const id = request.nextUrl.searchParams.get('id')
  if (!isKind(type)) return jsonError(400, INV_E.unknownType)
  if (!(await belongs(TABLE[type], id, companyId))) return jsonError(404, INV_E.notFound)
  const { error } = await createServiceRoleClient().from(TABLE[type]).delete().eq('id', id!).eq('company_id', companyId)
  if (error) return dbFail(safeErrorText(error.message))
  return NextResponse.json({ success: true })
}
