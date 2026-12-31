import { NextRequest, NextResponse } from 'next/server'
import { WL_API } from '@/lib/registry/wl-api'
import { getSessionUser } from '@/lib/session'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { todayInCountry } from '@/lib/today'

const BIR_URL = 'https://wyszukiwarkaregon.stat.gov.pl/wsBIR/UslugaBIRzewnPubl.svc'
const BIR_NS = 'http://CIS/BIR/PUBL/2014/07'

interface CompanyData {
  name: string
  nip: string
  regon?: string
  krs?: string
  address?: string
  city?: string
  postalCode?: string
  street?: string
  voivodeship?: string
  legalForm?: string
  status?: string
}

function soapEnvelope(action: string, body: string, sid?: string): string {
  const header = sid
    ? `<soap:Header><${action}Header xmlns="${BIR_NS}"><sid>${sid}</sid></${action}Header></soap:Header>`
    : '<soap:Header/>'
  return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="${BIR_NS}">
  ${header}
  <soap:Body>${body}</soap:Body>
</soap:Envelope>`
}

async function soapCall(envelope: string, soapAction: string): Promise<string> {
  const response = await fetch(BIR_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/soap+xml;charset=UTF-8',
      SOAPAction: soapAction,
    },
    body: envelope,
    signal: AbortSignal.timeout(15_000),
  })

  if (!response.ok) {
    throw new Error(`SOAP call failed: ${response.status} ${response.statusText}`)
  }

  return await response.text()
}

function extractSid(soapResponse: string): string | null {
  const match = soapResponse.match(/<ns:ZalogujResult>([^<]+)<\/ns:ZalogujResult>/)
  return match ? match[1] : null
}

function parseDaneSzukajResponse(xmlText: string): CompanyData | null {
  try {
    // Szukamy danych w odpowiedzi SOAP
    const dataMatch = xmlText.match(/<ns:Dane>([\s\S]*?)<\/ns:Dane>/)
    if (!dataMatch) return null

    const dataXml = dataMatch[1]

    // Funkcja do ekstrakcji wartości z XML
    const getValue = (tag: string): string => {
      const match = dataXml.match(new RegExp(`<${tag}>([^<]*)<\/${tag}>`))
      return match ? match[1] : ''
    }

    const name = getValue('Nazwa')
    const regon = getValue('Regon')
    const nip = getValue('Nip')
    const krs = getValue('Krs')
    const street = getValue('UlicaNumerNieruchomosci')
    const city = getValue('Miejscowosc')
    const postalCode = getValue('KodPocztowy')
    const voivodeship = getValue('Wojewodztwo')
    const legalForm = getValue('FormaPrawna')

    if (!name || !nip) return null

    return {
      name: name.trim(),
      nip: nip.trim(),
      regon: regon || undefined,
      krs: krs || undefined,
      street: street || undefined,
      city: city || undefined,
      postalCode: postalCode || undefined,
      voivodeship: voivodeship || undefined,
      legalForm: legalForm || undefined,
      status: 'active',
    }
  } catch (error) {
    console.error('Error parsing SOAP response:', error)
    return null
  }
}

// Logowanie do GUS BIR API
async function loginToBir(): Promise<string | null> {
  const apiKey = process.env.GUS_BIR_API_KEY
  if (!apiKey) {
    console.error('GUS_BIR_API_KEY not configured')
    return null
  }

  try {
    const body = `<ns:ZalogujAction xmlns:ns="${BIR_NS}"><ns:pKluczUzytkownika>${apiKey}</ns:pKluczUzytkownika></ns:ZalogujAction>`
    const envelope = soapEnvelope('Zaloguj', body)

    const response = await soapCall(envelope, `${BIR_NS}/Zaloguj`)
    const sid = extractSid(response)

    if (!sid) {
      console.error('GUS login failed - invalid response')
      return null
    }

    return sid
  } catch (error) {
    console.error('GUS login error:', error)
    return null
  }
}

// Wyszukanie danych firmy po NIP
async function searchCompanyInBir(nip: string, sid: string): Promise<CompanyData | null> {
  try {
    const body = `<ns:DaneSzukajPodmiotyAction xmlns:ns="${BIR_NS}">
      <ns:pNip>${nip}</ns:pNip>
    </ns:DaneSzukajPodmiotyAction>`

    const envelope = soapEnvelope('DaneSzukajPodmioty', body, sid)
    const response = await soapCall(envelope, `${BIR_NS}/DaneSzukajPodmioty`)

    return parseDaneSzukajResponse(response)
  } catch (error) {
    console.error('GUS search error:', error)
    return null
  }
}

// Wylogowanie z GUS BIR API (opcjonalne ale dobre praktyki)
async function logoutFromBir(sid: string): Promise<void> {
  try {
    const body = `<ns:WylogujAction xmlns:ns="${BIR_NS}"/>`
    const envelope = soapEnvelope('Wyloguj', body, sid)

    await soapCall(envelope, `${BIR_NS}/Wyloguj`)
  } catch (error) {
    console.error('GUS logout error:', error)
    // Nie blokujemy jeśli wylogowanie się nie uda
  }
}

// Fallback: Biała Lista VAT
async function fetchFromWhiteListVat(nip: string): Promise<CompanyData | null> {
  try {
    const today = todayInCountry()
    const response = await fetch(`${WL_API}/api/search/nip/${nip}?date=${today}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    })

    if (!response.ok) return null

    const data = await response.json()
    const subject = data?.result?.subject || data?.result?.subjects?.[0]

    if (!subject) return null

    const address = subject.workingAddress || subject.residenceAddress || ''
    let street = '',
      city = '',
      postalCode = ''

    if (address) {
      const parts = address.split(',')
      if (parts.length >= 2) {
        street = parts[0].trim()
        const cityPart = parts[parts.length - 1].trim()
        const postalMatch = cityPart.match(/(\d{2}-\d{3})\s*(.*)/)
        if (postalMatch) {
          postalCode = postalMatch[1]
          city = postalMatch[2].trim()
        } else {
          city = cityPart
        }
      } else {
        street = address
      }
    }

    return {
      name: subject.name || '',
      nip: nip,
      regon: subject.regon || undefined,
      krs: subject.krs || undefined,
      street: street || undefined,
      city: city || undefined,
      postalCode: postalCode || undefined,
      status: subject.statusVat === 'A' ? 'active' : 'inactive',
    }
  } catch (error) {
    console.error('White list VAT fetch error:', error)
    return null
  }
}

export async function GET(request: NextRequest) {
  // Sesja sprawdzona w bazie (wylogowanie, zmiana hasła), nie tylko podpis tokenu w proxy; limit zapytań do GUS
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się' }, { status: 401 })
  if (await keyRateLimited('lookup-nip', user.id, 60, 3_600_000))
    return NextResponse.json({ error: 'Za dużo zapytań. Spróbuj za godzinę.' }, { status: 429 })
  const searchParams = request.nextUrl.searchParams
  const nip = searchParams.get('nip')

  if (!nip) {
    return NextResponse.json({ error: 'NIP jest wymagany' }, { status: 400 })
  }

  const cleanNip = nip.replace(/[-\s]/g, '')

  if (!/^\d{10}$/.test(cleanNip)) {
    return NextResponse.json({ error: 'Nieprawidłowy format NIP (wymagane 10 cyfr)' }, { status: 400 })
  }

  let sid: string | null = null

  try {
    // Źródło 1: Oficjalne API GUS REGON/BIR1.1 SOAP

    sid = await loginToBir()
    if (sid) {
      const companyData = await searchCompanyInBir(cleanNip, sid)

      if (companyData) {
        await logoutFromBir(sid)
        return NextResponse.json(companyData)
      }

      await logoutFromBir(sid)
    }

    // Fallback: Biała Lista VAT
    const wlData = await fetchFromWhiteListVat(cleanNip)

    if (wlData) {
      return NextResponse.json(wlData)
    }

    // Nie znaleziono firmy
    return NextResponse.json(
      {
        error:
          'Nie znaleziono firmy w rejestrach. Firma może korzystać ze zwolnienia z VAT lub nie być zarejestrowana.',
        suggestion: 'Wyszukaj firmę ręcznie w CEIDG lub wprowadź dane ręcznie.',
        ceidgUrl: 'https://aplikacja.ceidg.gov.pl/CEIDG/CEIDG.Public.UI/Search.aspx',
        nip: cleanNip,
      },
      { status: 404 },
    )
  } catch (error) {
    console.error('Error fetching company data:', error)

    // Zawsze wyloguj się jeśli mamy SID
    if (sid) {
      try {
        await logoutFromBir(sid)
      } catch {}
    }

    return NextResponse.json(
      {
        error: 'Błąd podczas pobierania danych z rejestrów. Sprawdź połączenie i spróbuj ponownie.',
        nip: cleanNip,
      },
      { status: 500 },
    )
  }
}
