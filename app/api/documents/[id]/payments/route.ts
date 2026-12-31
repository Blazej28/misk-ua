import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { bankVisibility, filterTxQuery } from '@/lib/bank/accountant-visibility'

export const dynamic = 'force-dynamic'

const DAY = 86_400_000
const INCOME_TYPES = new Set(['sales_invoice'])

/**
 * GET /api/documents/:id/payments?q=… — operacje z wyciągów tej firmy do podpięcia.
 * Podpowiedzi: ta sama kwota (±0,01) i data blisko daty dokumentu. Z q: szukanie po tytule/kontrahencie/kwocie.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'documents' })
  if (g.error) return g.error
  if (!g.access.permissions.includes('bank')) return jsonError(403, 'Nie masz uprawnień do wyciągów bankowych')
  const companyId = g.companyId
  if (!companyId) return apiError(400, 'document_not_in_company')

  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase
    .from('documents')
    .select('id, amount, doc_date, created_at, document_type, counterparty, bank_transaction_id')
    .eq('id', id)
    .single()
  if (!doc) return apiError(404, 'not_found')

  const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 100)
  const amount = doc.amount === null ? null : Math.abs(Number(doc.amount))
  const ref = Date.parse(doc.doc_date ?? doc.created_at)

  let query = supabase
    .from('bank_transactions')
    .select('id, booking_date, amount, currency, counterparty_name, title, status, matched_amount')
    .eq('company_id', companyId)
    .order('booking_date', { ascending: false })
    .limit(200)
  // Księgowa: tylko operacje z rachunków, które właściciel jej udostępnił
  query = filterTxQuery(query, await bankVisibility(companyId, g.access))

  if (q) {
    const n = Number(q.replace(/\s/g, '').replace(',', '.'))
    if (Number.isFinite(n) && n !== 0) {
      query = query.or(`amount.eq.${Math.abs(n)},amount.eq.${-Math.abs(n)}`)
    } else {
      const safe = q.replace(/[%,()*\\]/g, ' ')
      query = query.or(`title.ilike.%${safe}%,counterparty_name.ilike.%${safe}%`)
    }
  } else if (amount !== null && amount > 0) {
    query = query.or(`amount.eq.${amount},amount.eq.${-amount}`)
  } else {
    // Bez kwoty: operacje z ±60 dni wokół daty dokumentu
    const from = new Date(ref - 60 * DAY).toISOString().slice(0, 10)
    const to = new Date(ref + 60 * DAY).toISOString().slice(0, 10)
    query = query.gte('booking_date', from).lte('booking_date', to)
  }

  const { data, error } = await query
  if (error) return jsonError(500, 'Nie udało się pobrać operacji')

  // Wpływ dla faktury sprzedaży, wydatek dla pozostałych (paragon, polisa, faktura kosztowa…)
  const wantIncome = INCOME_TYPES.has(doc.document_type)
  const cp = (doc.counterparty ?? '').toLowerCase()
  const rows = (data ?? []).map(t => {
    const amt = Number(t.amount)
    const days = Math.round(Math.abs(Date.parse(t.booking_date) - ref) / DAY)
    const sameAmount = amount !== null && Math.abs(Math.abs(amt) - amount) <= 0.01
    const direction = amt > 0 === wantIncome
    const name = cp.length >= 3 && `${t.counterparty_name ?? ''} ${t.title ?? ''}`.toLowerCase().includes(cp)
    const score = (sameAmount ? 100 : 0) + (direction ? 20 : 0) + (name ? 30 : 0) + Math.max(0, 30 - days / 2)
    return {
      ...t,
      amount: amt,
      matched_amount: Number(t.matched_amount),
      days,
      suggested: sameAmount && direction && days <= 45,
      linked: t.id === doc.bank_transaction_id,
      score,
    }
  })
  rows.sort((a, b) => b.score - a.score)

  return NextResponse.json({ success: true, transactions: rows.slice(0, 50) })
}
