import { NextRequest, NextResponse } from 'next/server'
import { mailErrorResponse, noStore, requireMailUser } from '@/lib/mail/api'
import { detectMailProvider } from '@/lib/mail/detect'
import { microsoftConfigured } from '@/lib/mail/graph'

export const dynamic = 'force-dynamic'

/** GET /api/poczta/detect?email= — gdzie jest poczta adresu (Microsoft 365, GoDaddy, Gmail…) po rekordach MX domeny. */
export async function GET(request: NextRequest) {
  const g = await requireMailUser()
  if (g.error) return g.error
  const email = (request.nextUrl.searchParams.get('email') ?? '').trim().toLowerCase().slice(0, 200)
  try {
    const d = await detectMailProvider(email)
    return NextResponse.json(
      {
        kind: d.kind,
        preset: d.preset ? { id: d.preset.id, name: d.preset.name } : null,
        microsoft: microsoftConfigured(),
      },
      noStore,
    )
  } catch (e) {
    return mailErrorResponse(e)
  }
}
