import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { cleanAccount, isValidAccount } from '@/lib/invoicing/validators'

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
  const { count } = await supabase
    .from('company_bank_accounts')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId!)
  const makeDefault = !!body.is_default || !count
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
    })
    .select()
    .single()
  if (error) return dbError(error.message)
  return NextResponse.json({ account: data })
}
