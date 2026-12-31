import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'
import { txHiddenFromAccountant } from '@/lib/bank/accountant-visibility'

export const dynamic = 'force-dynamic'

const DAY = 86_400_000

/**
 * GET /api/invoicing/bank/transactions/[id]/documents?q=… — dokumenty z Moich dokumentów (paragony, faktury ze zdjęć, polisy…)
 * do podpięcia pod operację z wyciągu. Bez q: ta sama kwota i data blisko operacji; z q: szukanie po kontrahencie, nazwie pliku albo kwocie.
 * Podpięcie: PATCH /api/documents/:id { bank_transaction_id }.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: tx } = await supabase
    .from('bank_transactions')
    .select('id, company_id, bank_account_id, booking_date, amount, counterparty_name, title')
    .eq('id', id)
    .maybeSingle()
  if (!tx) return apiError(404, 'operation_not_found')
  const g = await guardCompany(tx.company_id, undefined, 'bank')
  if (g.error) return g.error
  if (await txHiddenFromAccountant(tx.company_id, g.access, tx.bank_account_id))
    return apiError(404, 'operation_not_found')

  const amount = Math.abs(Number(tx.amount))
  const ref = Date.parse(tx.booking_date)
  const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 100)
  let query = supabase
    .from('documents')
    .select(
      'id, document_type, original_file_name, file_name, counterparty, amount, doc_date, created_at, bank_transaction_id',
    )
    .eq('company_id', tx.company_id)
    .order('created_at', { ascending: false })
    .limit(100)
  if (q) {
    const n = Number(q.replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(n) && n !== 0) query = query.or(`amount.eq.${Math.abs(n)},amount.eq.${-Math.abs(n)}`)
    else {
      const safe = q.replace(/[%,()*\\]/g, ' ')
      query = query.or(`counterparty.ilike.%${safe}%,original_file_name.ilike.%${safe}%,file_name.ilike.%${safe}%`)
    }
  } else {
    // Ta sama kwota albo dokumenty bez kwoty z ±45 dni wokół daty operacji
    const from = new Date(ref - 45 * DAY).toISOString().slice(0, 10)
    const to = new Date(ref + 45 * DAY).toISOString().slice(0, 10)
    query = query.or(
      `amount.eq.${amount},amount.eq.${-amount},and(amount.is.null,doc_date.gte.${from},doc_date.lte.${to})`,
    )
  }
  const [{ data, error }, hidden] = await Promise.all([query, hiddenHrDocumentIds(g.access, tx.company_id)])
  if (error) return dbError(error.message)

  const text = `${tx.counterparty_name ?? ''} ${tx.title ?? ''}`.toLowerCase()
  const docs = (data ?? [])
    .filter(d => !hidden.has(d.id))
    .filter(d => !d.bank_transaction_id || d.bank_transaction_id === tx.id)
    .map(d => {
      const amt = d.amount === null ? null : Math.abs(Number(d.amount))
      const date = d.doc_date ?? d.created_at
      const days = date ? Math.round(Math.abs(Date.parse(date) - ref) / DAY) : 999
      const cp = (d.counterparty ?? '').toLowerCase()
      const sameAmount = amt !== null && Math.abs(amt - amount) <= 0.01
      const name = cp.length >= 3 && text.includes(cp.slice(0, 12))
      return {
        id: d.id,
        document_type: d.document_type,
        name: d.original_file_name ?? d.file_name ?? null,
        counterparty: d.counterparty,
        amount: amt,
        doc_date: d.doc_date,
        linked: d.bank_transaction_id === tx.id,
        suggested: sameAmount && days <= 45,
        score: (sameAmount ? 100 : 0) + (name ? 30 : 0) + Math.max(0, 30 - days / 2),
      }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
  return NextResponse.json({ documents: docs })
}
