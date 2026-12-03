import { NextRequest, NextResponse } from 'next/server'
import { lookupCompanyByNip, type ErrorResponse } from '@/lib/registry/company-lookup'

/** GET /api/company-by-nip?nip=…[&pkd=1] – dane firmy z CEIDG, GUS i Białej listy (logika w lib/registry/company-lookup). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const r = await lookupCompanyByNip(sp.get('nip'), sp.get('pkd') === '1')
  return r.ok ? NextResponse.json(r.data) : NextResponse.json(r.error, { status: r.status })
}

// POST handler for form submissions
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const nipParam = body.nip
    
    if (!nipParam) {
      return NextResponse.json<ErrorResponse>({
        error: 'NIP jest wymagany',
        code: 'invalid_nip',
      }, { status: 400 })
    }

    // Redirect to GET handler logic
    const url = new URL(request.url)
    url.searchParams.set('nip', nipParam)
    
    return GET(new NextRequest(url))
  } catch {
    return NextResponse.json<ErrorResponse>({
      error: 'Nieprawidłowe dane wejściowe',
      code: 'invalid_nip',
    }, { status: 400 })
  }
}
