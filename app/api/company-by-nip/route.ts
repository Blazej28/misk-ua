import { NextRequest, NextResponse } from 'next/server'
import { ipRateLimited, keyRateLimited } from '@/lib/security/ip-rate-limit'
import { getSessionUser } from '@/lib/session'
import { lookupCompanyByNip, type ErrorResponse } from '@/lib/registry/company-lookup'

const LIMIT_TEXT = 'Za dużo zapytań. Spróbuj ponownie za godzinę albo wpisz dane ręcznie.'

/** GET /api/company-by-nip?nip=…[&pkd=1] – dane firmy z CEIDG, GUS i Białej listy (logika w lib/registry/company-lookup). */
export async function GET(request: NextRequest) {
  // Bez logowania (formularz rejestracji): najwyżej 30 zapytań z jednego adresu IP na godzinę.
  // Zalogowani (wystawianie faktur): sesja sprawdzona w bazie (wylogowanie, zmiana hasła unieważniają token)
  // i 300 zapytań na osobę na godzinę – unieważniony token liczy się jak brak logowania (audyt 16.12, INF-03).
  const user = await getSessionUser().catch(() => null)
  const limited = user
    ? await keyRateLimited('company-by-nip-user', user.id, 300, 60 * 60 * 1000)
    : await ipRateLimited('company-by-nip', request.headers, 30, 60 * 60 * 1000)
  if (limited) {
    return NextResponse.json(
      { error: LIMIT_TEXT, code: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': '3600' } },
    )
  }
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
      return NextResponse.json<ErrorResponse>(
        {
          error: 'NIP jest wymagany',
          code: 'invalid_nip',
        },
        { status: 400 },
      )
    }

    // Redirect to GET handler logic
    const url = new URL(request.url)
    url.searchParams.set('nip', nipParam)

    return GET(new NextRequest(url, { headers: request.headers }))
  } catch {
    return NextResponse.json<ErrorResponse>(
      {
        error: 'Nieprawidłowe dane wejściowe',
        code: 'invalid_nip',
      },
      { status: 400 },
    )
  }
}
