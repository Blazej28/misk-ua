import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { syncCompanyAccounts } from '@/lib/bank/own-accounts'
import { txHiddenFromAccountant } from '@/lib/bank/accountant-visibility'
import { CARD_NEAR_DAYS } from '@/lib/bank/dedupe'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * DELETE /api/invoicing/bank/transactions/[id]/duplicate?twin=<id> — usuń operację zapisaną drugi raz
 * (Rachunki firmy → rachunek → „Nie zgadza się z bankiem” → „Usuń duplikat”).
 * Tylko gdy para istnieje (ten sam rachunek, kwota, data do CARD_NEAR_DAYS dni), a kopia nie jest rozliczona.
 * Usunięta operacja zostaje w bank_transactions_removed (skrypt 218) – bez tej tabeli nie usuwamy.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id
  const twinId = request.nextUrl.searchParams.get('twin')
  if (!twinId || twinId === id) return NextResponse.json({ error: 'Brak drugiej operacji z pary' }, { status: 400 })
  const db = createServiceRoleClient()
  const { data: rows, error } = await db.from('bank_transactions').select('*').in('id', [id, twinId])
  if (error) return dbError(error.message)
  const tx = rows?.find((r: { id: string }) => r.id === id)
  const twin = rows?.find((r: { id: string }) => r.id === twinId)
  if (!tx || !twin) return apiError(404, 'operation_not_found')
  const g = await guardCompany(tx.company_id, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  if (await txHiddenFromAccountant(tx.company_id, g.access, tx.bank_account_id))
    return apiError(404, 'operation_not_found')
  const days = Math.abs(Date.parse(tx.booking_date) - Date.parse(twin.booking_date)) / 86_400_000
  if (
    twin.company_id !== tx.company_id ||
    twin.bank_account_id !== tx.bank_account_id ||
    Number(twin.amount) !== Number(tx.amount) ||
    (twin.currency || 'UAH') !== (tx.currency || 'UAH') ||
    days > CARD_NEAR_DAYS
  ) {
    return NextResponse.json({ error: 'To nie jest para tej samej operacji' }, { status: 400 })
  }
  if (Number(tx.matched_amount ?? 0) > 0 || tx.financing_id || tx.prepaid_account_id) {
    return NextResponse.json(
      { error: 'Ta operacja jest rozliczona. Najpierw cofnij dopasowanie w „Wyciągach”.' },
      { status: 409 },
    )
  }
  for (const t of ['tax_obligation_payments', 'purchase_invoice_payments', 'sales_invoice_payments']) {
    const { count } = await db.from(t).select('id', { count: 'exact', head: true }).eq('bank_transaction_id', tx.id)
    if (count)
      return NextResponse.json(
        { error: 'Ta operacja jest przypisana do płatności. Najpierw cofnij dopasowanie w „Wyciągach”.' },
        { status: 409 },
      )
  }
  const { error: copyErr } = await db.from('bank_transactions_removed').insert({
    id: tx.id,
    company_id: tx.company_id,
    removed_by: g.user.id,
    reason: 'duplicate',
    twin_id: twin.id,
    data: tx,
  })
  if (copyErr)
    return NextResponse.json(
      { error: 'Brak kopii usuniętych operacji w bazie. Uruchom w Supabase skrypt scripts/218-saldo-ksiegowe.sql.' },
      { status: 503 },
    )
  const { error: delErr } = await db.from('bank_transactions').delete().eq('id', tx.id).eq('company_id', tx.company_id)
  if (delErr) return dbError(delErr.message)
  // Usunięta operacja mogła być parą przelewu własnego
  await syncCompanyAccounts(tx.company_id).catch(() => null)
  return NextResponse.json({ ok: true })
}
