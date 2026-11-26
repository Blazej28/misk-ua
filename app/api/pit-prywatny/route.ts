import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { resolvePersonalOwner } from '@/lib/personal/access'
import { computeAnnual, type AnnualForm, type AnnualInput } from '@/lib/pit/annual'

export const dynamic = 'force-dynamic'

/** Osoba prywatna: bez PIT-36L (to tylko działalność). CIT dotyczy firm – rozlicza się go w koncie firmowym. */
const FORMS: AnnualForm[] = ['PIT-37', 'PIT-36', 'PIT-38', 'PIT-28']
const MISSING = 'Konto prywatne będzie dostępne za chwilę (trwa aktualizacja bazy).'

/** owner: konto klienta, gdy wchodzi księgowa z dostępem nadanym przez właściciela. */
async function requirePersonal(owner?: string | null) {
  const u = await requireUser()
  if (u.error) return { error: u.error }
  const who = await resolvePersonalOwner(u.user, owner)
  if (!who) return { error: NextResponse.json({ error: 'Nie masz dostępu do tego konta' }, { status: 403 }) }
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('personal_accounts').select('*').eq('user_id', who.ownerId).maybeSingle()
  if (error) return { error: NextResponse.json({ error: isMissingTable(error) ? MISSING : error.message }, { status: isMissingTable(error) ? 409 : 500 }) }
  if (!data) return { error: NextResponse.json({ error: who.asAdvisor ? 'Ta osoba nie ma jeszcze konta prywatnego' : 'Najpierw załóż konto prywatne' }, { status: 404 }) }
  return { actor: u.user, ownerId: who.ownerId, asAdvisor: who.asAdvisor, account: data, supabase }
}

/**
 * GET /api/pit-prywatny?year
 * Zeznania prywatne za rok, cała historia zeznań (wszystkie lata) i wgrane dokumenty (PIT-11, PIT-8C, UPO…).
 */
export async function GET(request: NextRequest) {
  const g = await requirePersonal(request.nextUrl.searchParams.get('owner'))
  if ('error' in g) return g.error
  const year = Number(request.nextUrl.searchParams.get('year') ?? new Date().getFullYear() - 1)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
  const { supabase, ownerId, account, asAdvisor } = g
  const [{ data: history }, { data: documents }] = await Promise.all([
    supabase.from('tax_returns').select('id, year, form, taxpayer_name, input, result, status, upo_number, sent_at, updated_at').eq('user_id', ownerId).is('company_id', null).order('year', { ascending: false }).order('created_at'),
    supabase.from('personal_tax_documents').select('*').eq('user_id', ownerId).order('year', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }),
  ])
  return NextResponse.json(
    { account, asAdvisor, year, returns: (history ?? []).filter(r => r.year === year), history: history ?? [], documents: documents ?? [] },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST { action: 'save' | 'status' | 'delete', ... }
 * save: { id?, year, form, taxpayer_name, input } – wynik liczymy na serwerze tym samym silnikiem co zeznania firmowe.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const g = await requirePersonal(typeof body.owner === 'string' ? body.owner : null)
  if ('error' in g) return g.error
  const { supabase, actor, ownerId, asAdvisor } = g
  const fail = (err: { message?: string } | null) => NextResponse.json({ error: err?.message || 'Nie udało się zapisać' }, { status: 500 })

  if (body.action === 'save') {
    const form = String(body.form) as AnnualForm
    const year = Number(body.year)
    if (!FORMS.includes(form)) return NextResponse.json({ error: 'Nieznany formularz' }, { status: 400 })
    if (!Number.isInteger(year) || year < 2020 || year > 2100) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
    const input = { ...(body.input as AnnualInput), form, year }
    let result
    try {
      result = computeAnnual(input)
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 })
    }
    const row = {
      company_id: null,
      user_id: ownerId,
      year,
      form,
      taxpayer_name: String(body.taxpayer_name ?? '').trim().slice(0, 200) || null,
      input,
      result,
      updated_by: actor.id,
      updated_at: new Date().toISOString(),
    }
    const q = body.id
      ? supabase.from('tax_returns').update(row).eq('id', String(body.id)).eq('user_id', ownerId).is('company_id', null).select('id').single()
      : supabase.from('tax_returns').insert({ ...row, created_by: actor.id }).select('id').single()
    const { data, error } = await q
    if (error) return fail(error)
    return NextResponse.json({ ok: true, id: data.id, result })
  }
  if (body.action === 'status') {
    const status = String(body.status)
    if (!['draft', 'ready', 'sent', 'accepted'].includes(status)) return NextResponse.json({ error: 'Nieznany status' }, { status: 400 })
    const { error } = await supabase
      .from('tax_returns')
      .update({
        status,
        upo_number: String(body.upo_number ?? '').trim().slice(0, 100) || null,
        sent_at: status === 'sent' || status === 'accepted' ? new Date().toISOString() : null,
        updated_by: actor.id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', String(body.id ?? ''))
      .eq('user_id', ownerId)
      .is('company_id', null)
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'delete') {
    if (asAdvisor) return NextResponse.json({ error: 'Usunąć zeznanie może tylko właściciel konta' }, { status: 403 })
    const { error } = await supabase.from('tax_returns').delete().eq('id', String(body.id ?? '')).eq('user_id', ownerId).is('company_id', null)
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
}
