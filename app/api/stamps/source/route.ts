import { NextRequest, NextResponse } from 'next/server'
import { loadSource } from '@/lib/stamps/server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/stamps/source?kind=document|hr_document&id=… → przekierowanie do PDF (podgląd w oknie „Podpisz pieczątką”),
 * po sprawdzeniu dostępu. Plik idzie strumieniem z magazynu, więc działa też dla dużych PDF.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const r = await loadSource(String(sp.get('kind') ?? ''), String(sp.get('id') ?? ''), { urlOnly: true })
  if ('error' in r) return r.error
  return NextResponse.redirect(new URL(r.url, request.nextUrl.origin), { headers: { 'Cache-Control': 'no-store' } })
}
