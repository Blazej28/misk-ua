import { NextRequest } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { agencyLogo } from '@/lib/work-agency/projects-server'
import { guardAgency } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'

/** GET ?company_id=&v= — logo agencji (obrazek) do nagłówka modułu; `v` zmienia się po zmianie logo. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams
  const g = await guardAgency(q.get('company_id'), q.get('agency'), false, ['foreman', 'recruiter'])
  if (g.error) return g.error
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec((await agencyLogo(g.companyId, g.agency)) ?? '')
  if (!m) return apiError(404, 'not_found')
  return new Response(new Uint8Array(Buffer.from(m[2], 'base64')), {
    headers: {
      'Content-Type': m[1],
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
