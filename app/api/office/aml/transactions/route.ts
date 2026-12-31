import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError } from '@/lib/auth/company-access'
import { amlContext, amlRules, CARD_COLS, riskOf, scanClients, type CardRow } from '@/lib/aml/server'
import { AML_T } from '@/lib/aml/texts'
import { rowsIn } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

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
  const today = todayInCountry()
  const [cards, reviews, rules] = await Promise.all([
    rowsIn(
      ids,
      part => db.from('aml_client_cards').select(CARD_COLS).eq('office_key', ctx.officeKey).in('company_id', part),
      { key: 'company_id' },
    ),
    rowsIn(ids, part =>
      db
        .from('aml_tx_reviews')
        .select('company_id, item_key, decision, note, reviewed_at')
        .eq('office_key', ctx.officeKey)
        .in('company_id', part),
    ),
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
  return NextResponse.json(
    { success: true, rules, clients: results, reviews: reviews.data ?? [], failed },
    { headers: NO_STORE },
  )
}
