import { NextRequest, NextResponse } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { readBody } from '@/lib/vehicle-history/api'
import { loadOwnPage, verifyOwnSite } from '@/lib/work-agency/own-site-server'
import { guardAgency, guardAgencyBody } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const limited = async (companyId: string) =>
  (await keyRateLimited('agency-own-site', companyId, 120, 60 * 60 * 1000))
    ? NextResponse.json({ error: 'Za dużo pobrań strony. Spróbuj ponownie za godzinę.' }, { status: 429 })
    : null

/** GET ?company_id&path= — podstrona potwierdzonej strony agencji do podglądu (treści nie zapisujemy). */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams
  const g = await guardAgency(q.get('company_id'), q.get('agency'), true)
  return (
    g.error ??
    (await limited(g.companyId)) ??
    moduleResult('work_agency', await loadOwnPage(g.companyId, g.agency, q.get('path') ?? '/'))
  )
}

/** POST — sprawdzenie kodu potwierdzenia na zapisanym adresie. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const g = await guardAgencyBody(b)
  return (
    g.error ?? (await limited(g.companyId)) ?? moduleResult('work_agency', await verifyOwnSite(g.companyId, g.agency))
  )
}
