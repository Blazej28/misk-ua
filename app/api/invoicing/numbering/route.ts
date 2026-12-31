import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { numberingContext, seriesOptions, suggestedSeries } from '@/lib/invoicing/number-series'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

/**
 * GET /api/invoicing/numbering?company_id=…&buyer_nip=…&issue_date=YYYY-MM-DD
 * Serie numeracji firmy (główna + wykryte z KSeF) z następnym numerem oraz seria podpowiadana dla nabywcy
 * (ta, w której wystawiono mu ostatnią fakturę).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.get('issue_date') ?? '') ? sp.get('issue_date')! : todayInCountry()
  const ctx = await numberingContext(companyId!)
  const [series, suggested] = await Promise.all([
    seriesOptions(companyId!, date, ctx),
    suggestedSeries(companyId!, sp.get('buyer_nip'), ctx),
  ])
  return NextResponse.json({ series, suggested, correction: ctx.correction })
}
