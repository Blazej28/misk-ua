import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { cleanAccount, isValidAccount } from '@/lib/invoicing/validators'
import { setAccountKind, syncCompanyAccounts } from '@/lib/bank/own-accounts'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('company_bank_accounts').select('id, company_id').eq('id', id).maybeSingle()
  return data as { id: string; company_id: string } | null
}

/**
 * PATCH /api/invoicing/bank-accounts/[id] — zmiana konta (także ustawienie jako domyślne).
 *   kind: 'main' | 'additional' | 'vat' — rodzaj rachunku (główny jest jeden i jest domyślny na fakturach),
 *   status: 'rejected' — „to nie jest rachunek firmy” (rachunek wykryty automatycznie), 'active' — przywróć.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const row = await load(id)
  if (!row) return NextResponse.json({ error: 'Nie znaleziono konta' }, { status: 404 })
  const g = await guardCompany(row.company_id, 'finance')
  if (g.error) return g.error

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const upd: Record<string, unknown> = { updated_at: new Date().toISOString() }
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  if ('account_number' in body) {
    const acc = cleanAccount(body.account_number as string)
    if (!isValidAccount(acc)) return NextResponse.json({ error: 'Numer rachunku jest nieprawidłowy.' }, { status: 400 })
    upd.account_number = acc
  }
  if ('name' in body) upd.name = str(body.name)
  if ('bank_name' in body) upd.bank_name = str(body.bank_name)
  if ('swift' in body) upd.swift = str(body.swift)?.toUpperCase() ?? null
  if ('currency' in body) upd.currency = (str(body.currency) ?? 'PLN').toUpperCase()
  if ('online_banking_url' in body) {
    const u = str(body.online_banking_url)
    if (u && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(u)) return NextResponse.json({ error: 'Adres bankowości musi zaczynać się od https://' }, { status: 400 })
    upd.online_banking_url = u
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
  if (error) return dbError(error.message)
  if (resync || 'account_number' in body) await syncCompanyAccounts(row.company_id).catch(() => null)
  return NextResponse.json({ account: data })
}

/** DELETE /api/invoicing/bank-accounts/[id] */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const row = await load(id)
  if (!row) return NextResponse.json({ error: 'Nie znaleziono konta' }, { status: 404 })
  const g = await guardCompany(row.company_id, 'finance')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('company_bank_accounts').delete().eq('id', id)
  if (error) return dbError(error.message)
  await syncCompanyAccounts(row.company_id).catch(() => null)
  return NextResponse.json({ ok: true })
}
