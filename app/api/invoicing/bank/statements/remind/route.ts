import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { isCompanyAccountant } from '@/lib/braki/server'
import { todayInPoland } from '@/lib/insurance/reminders'
import { ACCOUNT_COLS, accountsWithStatement, remindCompany } from '@/lib/bank/statement-files'
import { isMonth, statementAccount, type StatementAccount } from '@/lib/bank/statement-files-core'

export const dynamic = 'force-dynamic'

/**
 * POST /api/invoicing/bank/statements/remind { company_id, bank_account_id, month } – przycisk „Przypomnij” księgowej:
 * prośba do klienta o wyciąg z banku (dzwonek, telefon, e-mail), najwyżej raz dziennie na rachunek i miesiąc.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(body.company_id ?? '')
  const g = await guardCompany(companyId, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  if (!(await isCompanyAccountant(g.user, companyId)))
    return NextResponse.json({ error: 'Przypomnienie wysyła księgowa firmy' }, { status: 403 })
  const today = todayInPoland()
  if (!isMonth(body.month) || body.month >= today.slice(0, 7)) return apiError(400, 'invalid_month')
  const id = String(body.bank_account_id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return apiError(404, 'account_not_found')

  const db = createServiceRoleClient()
  const [{ data: acc, error }, { data: company }] = await Promise.all([
    db.from('company_bank_accounts').select(ACCOUNT_COLS).eq('id', id).eq('company_id', companyId).maybeSingle(),
    db.from('companies').select('name').eq('id', companyId).maybeSingle(),
  ])
  if (error) return dbError(error.message)
  if (!acc || !statementAccount(acc as StatementAccount)) return apiError(404, 'account_not_found')
  try {
    if ((await accountsWithStatement(body.month, companyId)).has(id))
      return NextResponse.json({ error: 'Ten wyciąg jest już wgrany. Odśwież stronę.' }, { status: 409 })
    const r = await remindCompany({
      companyId,
      companyName: company?.name ?? null,
      accounts: [acc as StatementAccount],
      month: body.month,
      today,
      source: 'manual',
      actorId: g.user.id,
      email: true,
    })
    if (r.reason === 'no_recipients')
      return NextResponse.json(
        { error: 'W firmie nie ma osoby z dostępem do rachunków, której można przypomnieć.' },
        { status: 400 },
      )
    if (r.reason === 'already_today')
      return NextResponse.json({ error: 'Przypomnienie o tym wyciągu poszło już dziś.' }, { status: 409 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
