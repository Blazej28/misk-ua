import { NextRequest, NextResponse } from 'next/server'
import { suggestAddresses } from '@/lib/address/suggest'
import { requireUser } from '@/lib/auth/company-access'

/**
 * GET /api/address-suggest?q=grójecka 127 warsz
 * Podpowiedzi polskich adresów z kodem pocztowym (Photon/OSM + GUGiK).
 * Wymaga zalogowania (proxy.ts). Na zewnątrz idzie tylko wpisany fragment adresu.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 15

export async function GET(req: NextRequest) {
  const auth = await requireUser()
  if ('error' in auth) return auth.error
  const q = (req.nextUrl.searchParams.get('q') ?? '').slice(0, 120)
  try {
    const suggestions = await suggestAddresses(q)
    return NextResponse.json(
      { suggestions },
      { headers: { 'Cache-Control': 'private, max-age=300' } },
    )
  } catch {
    return NextResponse.json({ suggestions: [] }, { headers: { 'Cache-Control': 'no-store' } })
  }
}
