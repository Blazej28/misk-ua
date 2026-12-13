import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError } from '@/lib/auth/company-access'
import { amlContext, amlRules, CARD_COLS, riskOf, scanClients, type CardRow } from '@/lib/aml/server'
import { isoDay } from '@/lib/aml/core'
import { AML_T } from '@/lib/aml/texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
const NO_STORE = { 'Cache-Control': 'no-store' }

/**
 * GET /api/office/aml/transactions?office= — transakcje gotówkowe klientów z 12 miesięcy do sprawdzenia (z Kasy:
 * faktury i dokumenty zapłacone gotówką, wpłaty i wypłaty gotówki z wyciągów) + zapisane decyzje.
 */
export async function GET(request: NextRequest) {
  const c = await amlContext(request.nextUrl.searchParams.get('office'))
  if (c.error) return c.error
  const { ctx } = c
  const db = createServiceRoleClient()
  const ids = ctx.clients.length ? ctx.clients.map(x => x.id) : ['__none__']
  const today = isoDay(new Date())
  const [cards, reviews, rules] = await Promise.all([
    db.from('aml_client_cards').select(CARD_COLS).in('company_id', ids).limit(2000),
    db.from('aml_tx_reviews').select('company_id, item_key, decision, note, reviewed_at').in('company_id', ids).limit(20000),
    amlRules(today).catch(() => null),
  ])
  if (reviews.error) return jsonError(500, AML_T.errors.load)
  if (!rules) return jsonError(502, AML_T.errors.load)
  const cardBy = new Map(((cards.data ?? []) as unknown as CardRow[]).map(r => [r.company_id, r]))
  const { results, failed } = await scanClients(
    ctx.clients.map(x => ({ id: x.id, name: x.name, risk: riskOf(cardBy.get(x.id)) })),
    rules,
    today,
  )
  return NextResponse.json({ success: true, rules, clients: results, reviews: reviews.data ?? [], failed }, { headers: NO_STORE })
}
