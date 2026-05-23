import { NextRequest, NextResponse } from 'next/server'

/**
 * API Route: /api/company-by-nip
 * 
 * Lookup company data by NIP number.
 * Sources (in order of priority):
 * 1. CEIDG (dane.biznes.gov.pl) - full business name for JDG
 * 2. GUS REGON/BIR - company registry data
 * 3. VAT Whitelist (Biała Lista) - fallback for VAT-registered entities
 * 
 * Environment Variables Required:
 * - CEIDG_API_TOKEN: JWT token from dane.biznes.gov.pl
 * - GUS_API_KEY: API key for GUS BIR (production key from stat.gov.pl)
 */

// Response types
interface CompanyData {
  name: string
  nip: string
  regon?: string
  krs?: string
  street?: string
  city?: string
  postalCode?: string
  voivodeship?: string
  status: 'active' | 'inactive' | 'unknown'
  source: 'CEIDG' | 'GUS' | 'VAT_WHITELIST'
}

interface ErrorResponse {
  error: string
  code: 'invalid_nip' | 'not_found' | 'ceidg_unavailable' | 'gus_unavailable' | 'vat_whitelist_unavailable' | 'all_sources_failed'
  nip?: string
  ceidgUrl?: string
}

// Environment variables
const CEIDG_API_TOKEN = process.env.CEIDG_API_TOKEN || ''
const GUS_API_KEY = process.env.GUS_API_KEY || ''
const GUS_URL = 'https://wyszukiwarkaregon.stat.gov.pl/wsBIR/UslugaBIRzewnPubl.svc'

// Validate NIP checksum
function validateNip(nip: string): boolean {
  if (nip.length !== 10) return false
  
  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7]
  let sum = 0
  
  for (let i = 0; i < 9; i++) {
    sum += parseInt(nip[i]) * weights[i]
  }
  
  const checksum = sum % 11
  return checksum === parseInt(nip[9])
}

// Normalize NIP: remove spaces, dashes, non-digits
function normalizeNip(nip: string): string {
  return nip.replace(/[\s\-]/g, '').replace(/[^0-9]/g, '')
}

// Source 1: CEIDG API (dane.biznes.gov.pl)
async function fetchFromCeidg(nip: string): Promise<{ data: CompanyData | null; error?: string }> {
  if (!CEIDG_API_TOKEN) {
    console.log('[v0] CEIDG_API_TOKEN not configured')
    return { data: null, error: 'ceidg_token_missing' }
  }

  try {
    // API v2 wymaga parametru jako tablicy: nip[]=XXXXXXXXXX
    const url = `https://dane.biznes.gov.pl/api/ceidg/v2/firmy?nip=${nip}`
    console.log('[v0] CEIDG API URL:', url)
    
    const response = await fetch(url, {
        headers: {
          'Accept': 'application/json',
          'Authorization': `Bearer ${CEIDG_API_TOKEN}`,
        },
        signal: AbortSignal.timeout(10000), // 10s timeout
      }
    )

    console.log('[v0] CEIDG API response status:', response.status)

    if (response.status === 401) {
      console.log('[v0] CEIDG API: Unauthorized - invalid token')
      return { data: null, error: 'ceidg_unauthorized' }
    }

    if (response.status === 404) {
      // Spróbuj alternatywny endpoint /firma (pojedyncza firma)
      console.log('[v0] CEIDG API: Trying alternative endpoint /firma')
      const altUrl = `https://dane.biznes.gov.pl/api/ceidg/v2/firma?nip=${nip}`
      const altResponse = await fetch(altUrl, {
        headers: {
          'Accept': 'application/json',
          'Authorization': `Bearer ${CEIDG_API_TOKEN}`,
        },
        signal: AbortSignal.timeout(10000),
      })
      
      console.log('[v0] CEIDG API /firma response status:', altResponse.status)
      
      if (altResponse.ok) {
        const altData = await altResponse.json()
        console.log('[v0] CEIDG /firma response:', JSON.stringify(altData, null, 2).substring(0, 500))
        return parseCeidgResponse(altData, nip)
      }
      
      console.log('[v0] CEIDG API: Company not found')
      return { data: null }
    }

    if (!response.ok) {
      const errorText = await response.text()
      console.log('[v0] CEIDG API error:', response.status, errorText.substring(0, 200))
      return { data: null, error: 'ceidg_unavailable' }
    }

    const data = await response.json()
    console.log('[v0] CEIDG /firmy response:', JSON.stringify(data, null, 2).substring(0, 500))
    
    return parseCeidgResponse(data, nip)

  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      console.log('[v0] CEIDG API timeout')
      return { data: null, error: 'ceidg_timeout' }
    }
    console.error('[v0] CEIDG fetch error:', error)
    return { data: null, error: 'ceidg_unavailable' }
  }
}

// Parse CEIDG response
function parseCeidgResponse(data: Record<string, unknown>, nip: string): { data: CompanyData | null; error?: string } {
  // CEIDG v2 może zwracać różne struktury
  const firmy = data?.firmy as Record<string, unknown>[] | undefined
  const firma = (firmy?.[0] || data?.firma || data) as Record<string, unknown> | undefined
  
  if (!firma || typeof firma !== 'object') {
    return { data: null }
  }

  // Różne możliwe lokalizacje adresu
  const adres = (firma.adresDzialalnosci || 
                 firma.adresGlowneMiejsceWykonywaniaDzialalnosci || 
                 firma.adres || 
                 {}) as Record<string, string>
  
  const wlasciciel = (firma.wlasciciel || firma.przedsiebiorca || {}) as Record<string, string>
  
  // Pełna nazwa firmy (firmaPrzedsiebiorcy to oficjalna nazwa JDG)
  const businessName = (firma.nazwa || 
                       firma.firmaPrzedsiebiorcy || 
                       firma.nazwaSkrocona ||
                       `${wlasciciel.imie || ''} ${wlasciciel.nazwisko || ''}`.trim()) as string

  if (!businessName) {
    return { data: null }
  }

  const companyData: CompanyData = {
    name: businessName,
    nip: nip,
    regon: (firma.regon || '') as string,
    street: buildStreet(adres),
    city: (adres.miasto || adres.miejscowosc || '') as string,
    postalCode: (adres.kodPocztowy || adres.kod || '') as string,
    voivodeship: (adres.wojewodztwo || '') as string,
    status: mapCeidgStatus((firma.status || '') as string),
    source: 'CEIDG',
  }

  console.log('[v0] CEIDG parsed:', companyData.name)
  return { data: companyData }
}

// Source 2: GUS REGON/BIR API (SOAP)
async function fetchFromGus(nip: string): Promise<{ data: CompanyData | null; error?: string }> {
  if (!GUS_API_KEY) {
    console.log('[v0] GUS_API_KEY not configured')
    return { data: null, error: 'gus_key_missing' }
  }

  try {
    // Step 1: Login to get session ID
    const loginEnvelope = `<?xml version="1.0" encoding="utf-8"?>
      <soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="http://CIS/BIR/PUBL/2014/07">
        <soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">
          <wsa:Action>http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/Zaloguj</wsa:Action>
          <wsa:To>${GUS_URL}</wsa:To>
        </soap:Header>
        <soap:Body>
          <ns:Zaloguj>
            <ns:pKluczUzytkownika>${GUS_API_KEY}</ns:pKluczUzytkownika>
          </ns:Zaloguj>
        </soap:Body>
      </soap:Envelope>`

    const loginResponse = await fetch(GUS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/soap+xml; charset=utf-8',
      },
      body: loginEnvelope,
      signal: AbortSignal.timeout(10000),
    })

    if (!loginResponse.ok) {
      console.log('[v0] GUS login failed:', loginResponse.status)
      return { data: null, error: 'gus_unavailable' }
    }

    const loginXml = await loginResponse.text()
    const sessionMatch = loginXml.match(/<ZasadylogujResult>([^<]+)<\/ZalogujResult>/i) ||
                         loginXml.match(/<ZalogujResult>([^<]+)<\/ZalogujResult>/i)
    
    if (!sessionMatch || !sessionMatch[1]) {
      console.log('[v0] GUS: Could not extract session ID')
      return { data: null, error: 'gus_login_failed' }
    }

    const sessionId = sessionMatch[1]
    console.log('[v0] GUS session obtained')

    // Step 2: Search by NIP
    const searchEnvelope = `<?xml version="1.0" encoding="utf-8"?>
      <soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="http://CIS/BIR/PUBL/2014/07">
        <soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">
          <wsa:Action>http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/DaneSzukajPodmioty</wsa:Action>
          <wsa:To>${GUS_URL}</wsa:To>
        </soap:Header>
        <soap:Body>
          <ns:DaneSzukajPodmioty>
            <ns:pParametryWyszukiwania>
              <ns:Nip>${nip}</ns:Nip>
            </ns:pParametryWyszukiwania>
          </ns:DaneSzukajPodmioty>
        </soap:Body>
      </soap:Envelope>`

    const searchResponse = await fetch(GUS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/soap+xml; charset=utf-8',
        'sid': sessionId,
      },
      body: searchEnvelope,
      signal: AbortSignal.timeout(10000),
    })

    if (!searchResponse.ok) {
      console.log('[v0] GUS search failed:', searchResponse.status)
      return { data: null, error: 'gus_unavailable' }
    }

    const searchXml = await searchResponse.text()
    const companyData = parseGusResponse(searchXml, nip)
    
    if (companyData) {
      console.log('[v0] GUS found:', companyData.name)
      return { data: companyData }
    }

    return { data: null }

  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      console.log('[v0] GUS API timeout')
      return { data: null, error: 'gus_timeout' }
    }
    console.error('[v0] GUS fetch error:', error)
    return { data: null, error: 'gus_unavailable' }
  }
}

// Parse GUS SOAP response
function parseGusResponse(xml: string, nip: string): CompanyData | null {
  // Extract data from CDATA or encoded XML
  let data = ''
  
  const cdataMatch = xml.match(/<DaneSzukajPodmiotyResult><!\[CDATA\[([\s\S]*?)\]\]><\/DaneSzukajPodmiotyResult>/)
  if (cdataMatch) {
    data = cdataMatch[1]
  } else {
    const entityMatch = xml.match(/<DaneSzukajPodmiotyResult>([\s\S]*?)<\/DaneSzukajPodmiotyResult>/)
    if (entityMatch) {
      data = entityMatch[1]
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#xD;/g, '')
        .replace(/&#xA;/g, '')
    }
  }
  
  if (!data || data.trim() === '') return null
  
  const getValue = (field: string): string => {
    const match = data.match(new RegExp(`<${field}>([^<]*)<\/${field}>`, 'i'))
    return match ? match[1].trim() : ''
  }
  
  const name = getValue('Nazwa')
  if (!name) return null
  
  // Check if company is closed
  const dataZakonczenia = getValue('DataZakonczeniaDzialalnosci')
  
  const nrNieruchomosci = getValue('NrNieruchomosci')
  const nrLokalu = getValue('NrLokalu')
  const ulica = getValue('Ulica')
  
  let street = ulica
  if (nrNieruchomosci) street += ' ' + nrNieruchomosci
  if (nrLokalu) street += '/' + nrLokalu
  
  return {
    name: name,
    nip: nip,
    regon: getValue('Regon'),
    street: street.trim(),
    city: getValue('Miejscowosc'),
    postalCode: getValue('KodPocztowy'),
    voivodeship: getValue('Wojewodztwo'),
    status: dataZakonczenia ? 'inactive' : 'active',
    source: 'GUS',
  }
}

// Source 3: VAT Whitelist (Biała Lista) - fallback
async function fetchFromVatWhitelist(nip: string): Promise<{ data: CompanyData | null; error?: string }> {
  try {
    const today = new Date().toISOString().split('T')[0]
    
    const response = await fetch(
      `https://wl-api.mf.gov.pl/api/search/nip/${nip}?date=${today}`,
      {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(10000),
      }
    )

    if (!response.ok) {
      console.log('[v0] VAT Whitelist API error:', response.status)
      return { data: null, error: 'vat_whitelist_unavailable' }
    }

    const data = await response.json()
    const subject = data?.result?.subject || data?.result?.subjects?.[0]
    
    if (!subject) {
      return { data: null }
    }

    // Parse address
    const address = subject.workingAddress || subject.residenceAddress || ''
    const { street, city, postalCode } = parseAddress(address)

    const companyData: CompanyData = {
      name: subject.name || '',
      nip: nip,
      regon: subject.regon || '',
      krs: subject.krs || '',
      street: street,
      city: city,
      postalCode: postalCode,
      status: subject.statusVat === 'Czynny' ? 'active' : 'inactive',
      source: 'VAT_WHITELIST',
    }

    console.log('[v0] VAT Whitelist found:', companyData.name)
    return { data: companyData }

  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      console.log('[v0] VAT Whitelist timeout')
      return { data: null, error: 'vat_whitelist_timeout' }
    }
    console.error('[v0] VAT Whitelist error:', error)
    return { data: null, error: 'vat_whitelist_unavailable' }
  }
}

// Helper: Build street from address object
function buildStreet(adres: Record<string, string>): string {
  const parts = [
    adres.ulica,
    adres.numerBudynku || adres.budynek,
  ].filter(Boolean)
  
  let street = parts.join(' ')
  
  if (adres.numerLokalu || adres.lokal) {
    street += '/' + (adres.numerLokalu || adres.lokal)
  }
  
  return street.trim()
}

// Helper: Parse address string
function parseAddress(address: string): { street: string; city: string; postalCode: string } {
  if (!address) return { street: '', city: '', postalCode: '' }
  
  const parts = address.split(',')
  let street = ''
  let city = ''
  let postalCode = ''
  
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
  
  return { street, city, postalCode }
}

// Helper: Map CEIDG status to our status
function mapCeidgStatus(status: string): 'active' | 'inactive' | 'unknown' {
  if (!status) return 'unknown'
  const lower = status.toLowerCase()
  if (lower === 'aktywny' || lower === 'active') return 'active'
  if (lower.includes('zakończ') || lower.includes('zawieszony') || lower === 'inactive') return 'inactive'
  return 'unknown'
}

// Main API handler
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const nipParam = searchParams.get('nip')

  // Validate input
  if (!nipParam) {
    return NextResponse.json<ErrorResponse>({
      error: 'NIP jest wymagany',
      code: 'invalid_nip',
    }, { status: 400 })
  }

  // Normalize NIP
  const nip = normalizeNip(nipParam)

  // Validate NIP format
  if (nip.length !== 10 || !/^\d{10}$/.test(nip)) {
    return NextResponse.json<ErrorResponse>({
      error: 'Nieprawidłowy format NIP (wymagane 10 cyfr)',
      code: 'invalid_nip',
      nip: nip,
    }, { status: 400 })
  }

  // Validate NIP checksum
  if (!validateNip(nip)) {
    return NextResponse.json<ErrorResponse>({
      error: 'Nieprawidłowa suma kontrolna NIP',
      code: 'invalid_nip',
      nip: nip,
    }, { status: 400 })
  }

  // Track errors for final response
  const errors: string[] = []

  // Source 1: CEIDG
  const ceidgResult = await fetchFromCeidg(nip)
  if (ceidgResult.data) {
    return NextResponse.json(ceidgResult.data)
  }
  if (ceidgResult.error) {
    errors.push(`CEIDG: ${ceidgResult.error}`)
  }

  // Source 2: GUS REGON
  const gusResult = await fetchFromGus(nip)
  if (gusResult.data) {
    return NextResponse.json(gusResult.data)
  }
  if (gusResult.error) {
    errors.push(`GUS: ${gusResult.error}`)
  }

  // Source 3: VAT Whitelist (fallback)
  const vatResult = await fetchFromVatWhitelist(nip)
  if (vatResult.data) {
    return NextResponse.json(vatResult.data)
  }
  if (vatResult.error) {
    errors.push(`VAT: ${vatResult.error}`)
  }

  // No data found in any source
  console.log('[v0] Company not found in any source. Errors:', errors.join(', '))
  
  return NextResponse.json<ErrorResponse>({
    error: 'Nie znaleziono firmy o podanym NIP w żadnym rejestrze',
    code: 'not_found',
    nip: nip,
    ceidgUrl: 'https://aplikacja.ceidg.gov.pl/CEIDG/CEIDG.Public.UI/Search.aspx',
  }, { status: 404 })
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
