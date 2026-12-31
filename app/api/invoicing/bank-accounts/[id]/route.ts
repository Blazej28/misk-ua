import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { cleanAccount, isValidAccount } from '@/lib/invoicing/validators'
import { isMainAccount, MAIN_ACCOUNT_DENIED, setAccountKind, syncCompanyAccounts } from '@/lib/bank/own-accounts'
import { txHiddenFromAccountant } from '@/lib/bank/accountant-visibility'
import { isTeamAdminRole } from '@/lib/team'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_bank_accounts')
    .select('id, company_id, is_default, kind')
    .eq('id', id)
    .maybeSingle()
  return data as { id: string; company_id: string; is_default?: boolean | null; kind?: string | null } | null
}

/**
 * PATCH /api/invoicing/bank-accounts/[id] — zmiana konta (także ustawienie jako domyślne).
 *   kind: 'main' | 'additional' | 'vat' — rodzaj rachunku (główny jest jeden i jest domyślny na fakturach),
 *   status: 'rejected' — „to nie jest rachunek firmy” (rachunek wykryty automatycznie), 'active' — przywróć,
 *   accountant_access: true | false | null — „Pokaż księgowej ten rachunek” (null = domyślnie wg formy firmy);
 *     zmienia tylko właściciel, administrator firmy albo superadmin (migracja 233).
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const row = await load(id)
  if (!row) return apiError(404, 'account_not_found')
  const g = await guardCompany(row.company_id, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  if (await txHiddenFromAccountant(row.company_id, g.access, row.id)) return apiError(404, 'account_not_found')

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const upd: Record<string, unknown> = { updated_at: new Date().toISOString() }
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  // Numer drukowany na fakturach i rachunek domyślny zmienia tylko właściciel/administrator: podmiana numeru
  // przekierowałaby wpłaty klientów (A-M5, przegląd 15.12)
  const sensitive =
    ['account_number', 'kind', 'is_default'].some(k => k in body) || ('status' in body && isMainAccount(row))
  if (sensitive && !g.access.isSuperAdmin && !isTeamAdminRole(g.access.role))
    return NextResponse.json(
      { error: 'Numer rachunku i rachunek domyślny zmienia właściciel albo administrator firmy.' },
      { status: 403 },
    )
  if ('account_number' in body) {
    const acc = cleanAccount(body.account_number as string)
    if (!isValidAccount(acc)) return NextResponse.json({ error: 'Numer rachunku jest nieprawidłowy.' }, { status: 400 })
    upd.account_number = acc
  }
  if ('name' in body) upd.name = str(body.name)
  if ('bank_name' in body) upd.bank_name = str(body.bank_name)
  if ('swift' in body) upd.swift = str(body.swift)?.toUpperCase() ?? null
  if ('currency' in body) upd.currency = (str(body.currency) ?? 'UAH').toUpperCase()
  if ('online_banking_url' in body) {
    const u = str(body.online_banking_url)
    if (u && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(u))
      return NextResponse.json({ error: 'Adres bankowości musi zaczynać się od https://' }, { status: 400 })
    upd.online_banking_url = u
  }

  if ('accountant_access' in body) {
    if (!g.access.isSuperAdmin && !isTeamAdminRole(g.access.role)) {
      return NextResponse.json(
        { error: 'Чи бачить бухгалтер рахунок, вирішує власник або адміністратор фірми.' },
        { status: 403 },
      )
    }
    const v = body.accountant_access
    if (v !== true && v !== false && v !== null)
      return NextResponse.json({ error: 'Zła wartość ustawienia' }, { status: 400 })
    upd.accountant_access = v
  }

  const supabase = createServiceRoleClient()
  const kind = body.is_default === true ? 'main' : body.kind
  if (kind !== undefined && kind !== 'main' && kind !== 'additional' && kind !== 'vat') {
    return NextResponse.json({ error: 'Nieznany rodzaj rachunku' }, { status: 400 })
  }
  if (body.status !== undefined && body.status !== 'active' && body.status !== 'rejected') {
    return NextResponse.json({ error: 'Nieznany status rachunku' }, { status: 400 })
  }
  let resync = false
  if (kind) {
    try {
      await setAccountKind(supabase, row, kind)
    } catch (e) {
      // Baza bez migracji 025: zostaje dotychczasowe „domyślne”
      if (body.is_default !== true) return dbError((e as Error).message)
      await supabase.from('company_bank_accounts').update({ is_default: false }).eq('company_id', row.company_id)
      upd.is_default = true
    }
    resync = true
  }
  if (body.status === 'rejected' || body.status === 'active') {
    upd.status = body.status
    if (body.status === 'rejected') {
      upd.is_default = false
      // Rodzaj (np. VAT) zostaje, żeby „Przywróć” oddało rachunek w tej samej postaci; tylko główny przestaje być główny
      await supabase.from('company_bank_accounts').update({ kind: 'additional' }).eq('id', id).eq('kind', 'main')
    }
    resync = true
  }
  const { data, error } = await supabase.from('company_bank_accounts').update(upd).eq('id', id).select().single()
  if (error) {
    if ('accountant_access' in upd && /accountant_access/.test(error.message)) {
      return NextResponse.json(
        { error: 'У базі немає колонки. Запустіть у Supabase скрипт scripts/215-rachunek-widoczny-dla-ksiegowej.sql.' },
        { status: 503 },
      )
    }
    return dbError(error.message)
  }
  if (resync || 'account_number' in body) await syncCompanyAccounts(row.company_id).catch(() => null)
  return NextResponse.json({ account: data })
}

/** DELETE /api/invoicing/bank-accounts/[id] */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const row = await load(id)
  if (!row) return apiError(404, 'account_not_found')
  const g = await guardCompany(row.company_id, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  if (await txHiddenFromAccountant(row.company_id, g.access, row.id)) return apiError(404, 'account_not_found')
  if (isMainAccount(row) && !g.access.isSuperAdmin && !isTeamAdminRole(g.access.role))
    return NextResponse.json({ error: MAIN_ACCOUNT_DENIED }, { status: 403 })
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('company_bank_accounts').delete().eq('id', id)
  if (error) return dbError(error.message)
  await syncCompanyAccounts(row.company_id).catch(() => null)
  return NextResponse.json({ ok: true })
}
