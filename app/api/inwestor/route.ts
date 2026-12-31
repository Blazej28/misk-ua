import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { companySummary, investorScope, investorToday, mapLimit, publicSummary } from '@/lib/investor/server'

export const dynamic = 'force-dynamic'

/** GET /api/inwestor — portfel: spółki osoby (Właściciel/Administrator albo udziałowiec) z najważniejszymi liczbami. */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const today = investorToday()
  const { companies, needsMigration } = await investorScope(u.user)
  const summaries = await mapLimit(companies, 4, c => companySummary(c, today).then(publicSummary))
  const add = (f: (s: (typeof summaries)[number]) => number | null | undefined) =>
    Math.round(summaries.reduce((t, s) => t + (Number(f(s)) || 0), 0) * 100) / 100
  const totals = {
    revenue: add(s => s.now.revenue),
    costs: add(s => s.now.costs),
    result: add(s => s.now.result),
    revenueBefore: add(s => s.before.revenue),
    resultBefore: add(s => s.before.result),
    cash: add(s => s.cash?.start),
    cash90Cautious: add(s => s.cash?.horizons[2]?.cautious),
    cash90Optimistic: add(s => s.cash?.horizons[2]?.optimistic),
    overdue: add(s => s.cash?.overdue),
    contributed: add(s => (s.my ? s.my.contributed + s.my.loaned : 0)),
    paidOut: add(s => (s.my ? s.my.paidOut + s.my.repaid : 0)),
    shareOfResult: add(s => s.my?.shareOfResult),
    grantsPipeline: add(s => s.grants.pipeline),
    grantsToSpend: add(s => s.grants.toSpend),
  }
  return NextResponse.json(
    { today, needsMigration, user: { name: u.user.name }, companies: summaries, totals },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
