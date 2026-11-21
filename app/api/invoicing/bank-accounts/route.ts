import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { cleanAccount, isValidAccount } from '@/lib/invoicing/validators'
import { accountId } from '@/lib/bank/accounts'
import { setAccountKind, syncCompanyAccounts } from '@/lib/bank/own-accounts'

export const dynamic = 'force-dynamic'

/** POST /api/invoicing/bank-accounts — nowe konto bankowe firmy. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = body.company_id as string | undefined
  const g = await guardCompany(companyId, 'finance')
  if (g.error) return g.error

  const account = cleanAccount(body.account_number as string)
  if (!isValidAccount(account)) {
    return NextResponse.json({ error: 'Numer rachunku jest nieprawidłowy (sprawdź cyfry).' }, { status: 400 })
  }
  const supabase = createServiceRoleClient()
  const kind = body.kind === 'vat' || body.kind === 'additional' || body.kind === 'main' ? body.kind : null
  // Rachunek już jest (np. dodany z wyciągu albo wykryty): zmieniamy go zamiast dublować
  const { data: existing } = await supabase.from('company_bank_accounts').select('id, company_id, account_number').eq('company_id', companyId!)
  const same = (existing ?? []).find(a => accountId(a.account_number) === accountId(account))
  if (same) {
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
    await supabase.from('company_bank_accounts').update({ name: str(body.name), bank_name: str(body.bank_name), status: 'active', updated_at: new Date().toISOString() }).eq('id', same.id)
    if (kind || body.is_default) await setAccountKind(supabase, same, body.is_default ? 'main' : kind!).catch(() => null)
    await syncCompanyAccounts(companyId!).catch(() => null)
    const { data } = await supabase.from('company_bank_accounts').select('*').eq('id', same.id).single()
    return NextResponse.json({ account: data, existed: true })
  }
  const count = (existing ?? []).length
  const makeDefault = !!body.is_default || kind === 'main' || (!count && kind !== 'vat')
  if (makeDefault) {
    await supabase.from('company_bank_accounts').update({ is_default: false }).eq('company_id', companyId!)
  }
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const { data, error } = await supabase
    .from('company_bank_accounts')
    .insert({
      company_id: companyId,
      name: str(body.name),
      account_number: account,
      bank_name: str(body.bank_name),
      swift: str(body.swift)?.toUpperCase() ?? null,
      currency: (str(body.currency) ?? 'PLN').toUpperCase(),
      is_default: makeDefault,
      ...(kind || makeDefault ? { kind: makeDefault ? 'main' : kind } : {}),
    })
    .select()
    .single()
  if (error) return dbError(error.message)
  if (makeDefault) await setAccountKind(supabase, data, 'main').catch(() => null)
  await syncCompanyAccounts(companyId!).catch(() => null)
  return NextResponse.json({ account: data })
}
