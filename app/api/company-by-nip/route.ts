import { NextRequest, NextResponse } from 'next/server'
import { fetchCompanyPkd, fetchKrsPkd, parseCeidgPkd, type PkdCode } from '@/lib/registry/pkd'
import { guessLegalForm, normalizePkd, registryLegalForm, type LegalForm } from '@/lib/tax-forms'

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
  isVatPayer?: boolean  // Czy jest czynnym płatnikiem VAT (z Białej Listy)
  vatStatus?: string    // Szczegółowy status VAT
  legalForm?: string    // Opis formy prawnej (np. „osoba fizyczna” dla JDG)
  pkd?: string          // Główny kod PKD (z CEIDG / KRS)
  pkdCodes?: PkdCode[]  // Wszystkie kody PKD (przy ?pkd=1)
  pkdSource?: 'CEIDG' | 'KRS' | null
  pkdError?: string | null // dlaczego nie ma PKD (np. KRS niedostępny)
  legalFormKey?: LegalForm | null  // forma prawna do formularza (jdg, spolka_zoo…)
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

// Source 1: CEIDG API v3 (dane.biznes.gov.pl)
async function fetchFromCeidg(nip: string, wantPkd = false): Promise<{ data: CompanyData | null; error?: string; pkdCodes?: PkdCode[] }> {
  if (!CEIDG_API_TOKEN) {
    console.log('[v0] CEIDG_API_TOKEN not configured')
    return { data: null, error: 'ceidg_token_missing' }
  }

  try {
    // API v3 - produkcyjny endpoint
    const url = `https://dane.biznes.gov.pl/api/ceidg/v3/firmy?nip=${nip}`
    console.log('[v0] CEIDG API v3 URL:', url)
    
    const response = await fetch(url, {
        headers: {
          'Accept': 'application/json',
          'Authorization': `Bearer ${CEIDG_API_TOKEN}`,
        },
        signal: AbortSignal.timeout(8000),
      }
    )

    console.log('[v0] CEIDG API response status:', response.status)

    if (response.status === 401) {
      console.log('[v0] CEIDG API: Unauthorized - invalid or expired token')
      return { data: null, error: 'ceidg_unauthorized' }
    }

    if (response.status === 404 || response.status === 204) {
      console.log('[v0] CEIDG API: Company not found')
      return { data: null }
    }

    if (!response.ok) {
      const errorText = await response.text()
      console.log('[v0] CEIDG API error:', response.status, errorText.substring(0, 300))
      return { data: null, error: 'ceidg_unavailable' }
    }

    const data = await response.json()
    console.log('[v0] CEIDG v3 response:', JSON.stringify(data, null, 2).substring(0, 1000))
    
    // Sprawdź czy mamy adres w podstawowej odpowiedzi
    const firmy = (data?.firmy || []) as Record<string, unknown>[]
    const firma = firmy?.[0]
    
    if (firma) {
      const adresDzialalnosci = firma.adresDzialalnosci as Record<string, string> | undefined
      const hasAddress = adresDzialalnosci && Object.keys(adresDzialalnosci).length > 0
      const listPkd = parseCeidgPkd(firma)
      
      // Brak adresu albo (przy ?pkd=1) brak PKD: jedno pobranie szczegółów z /firma/{id} daje oba
      if ((!hasAddress || (wantPkd && listPkd.length === 0)) && firma.link) {
        console.log('[v0] CEIDG: fetching detailed data...')
        const detailedData = await fetchCeidgDetails(firma.link as string)
        if (detailedData) {
          return { ...parseCeidgResponse({ firmy: [detailedData] }, nip), pkdCodes: parseCeidgPkd(detailedData) }
        }
      }
      return { ...parseCeidgResponse(data, nip), pkdCodes: listPkd }
    }
    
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

// Fetch detailed company data from CEIDG /firma/{id} endpoint
async function fetchCeidgDetails(link: string): Promise<Record<string, unknown> | null> {
  try {
    console.log('[v0] CEIDG fetching details from:', link)
    const response = await fetch(link, {
      headers: {
        'Accept': 'application/json',
        'Authorization': `Bearer ${CEIDG_API_TOKEN}`,
      },
      signal: AbortSignal.timeout(6000),
    })
    
    if (!response.ok) {
      console.log('[v0] CEIDG details fetch failed:', response.status)
      return null
    }
    
    const data = await response.json()
    console.log('[v0] CEIDG detailed response keys:', Object.keys(data))
    
    // Szczegółowa odpowiedź ma strukturę { firma: [...], properties: [...] }
    // Wyciągnij pierwszy element z tablicy firma
    if (data?.firma && Array.isArray(data.firma) && data.firma.length > 0) {
      console.log('[v0] CEIDG detailed firma[0] keys:', Object.keys(data.firma[0]))
      return data.firma[0]
    }
    
    return data
  } catch (error) {
    console.error('[v0] CEIDG details fetch error:', error)
    return null
  }
}

// Parse CEIDG v3 response
function parseCeidgResponse(data: Record<string, unknown>, nip: string): { data: CompanyData | null; error?: string } {
  // API v3 może zwracać różne struktury:
  // - lista: { firmy: [...] }
  // - szczegóły: { firma: [...], properties: [...] }
  let firmy = data?.firmy as Record<string, unknown>[] | undefined
  
  // Szczegółowa odpowiedź ma pole "firma" (tablica)
  if (!firmy && data?.firma) {
    firmy = Array.isArray(data.firma) ? data.firma as Record<string, unknown>[] : [data.firma as Record<string, unknown>]
  }
  
  // Fallback - dane bezpośrednio
  if (!firmy || firmy.length === 0) {
    firmy = [data] as Record<string, unknown>[]
  }
  
  const firma = firmy?.[0]
  
  if (!firma || typeof firma !== 'object') {
    console.log('[v0] CEIDG: No firma in response')
    return { data: null }
  }

  console.log('[v0] CEIDG firma object keys:', Object.keys(firma))

  // W API v3 nazwa firmy jest w polu "nazwa"
  const businessName = (
    firma.nazwa || 
    firma.firmaPrzedsiebiorcy || 
    firma.nazwaSkrocona ||
    ''
  ) as string

  if (!businessName || typeof businessName !== 'string') {
    console.log('[v0] CEIDG: No valid business name found, got:', typeof businessName)
    return { data: null }
  }

  // Adres w v3 może być w różnych polach - sprawdź czy obiekt nie jest pusty
  const getAdres = () => {
    const candidates = [
      firma.adresDzialalnosci,
      firma.adresGlowneMiejsceWykonywaniaDzialalnosci,
      firma.adresStalegoMiejscaWykonywaniaDzialalnosci,
      firma.adresKorespondencyjny,
      firma.adresZamieszkania,
      firma.adresSiedziby,
      firma.adres,
    ]
    for (const addr of candidates) {
      if (addr && typeof addr === 'object' && Object.keys(addr as object).length > 0) {
        return addr as Record<string, string>
      }
    }
    return {} as Record<string, string>
  }
  const adresObj = getAdres()

  // REGON jest w obiekcie wlasciciel (dla JDG)
  const wlasciciel = (firma.wlasciciel || {}) as Record<string, string>
  const regon = (firma.regon || wlasciciel.regon || '') as string

  console.log('[v0] CEIDG adresObj:', JSON.stringify(adresObj))
  console.log('[v0] CEIDG wlasciciel.regon:', wlasciciel.regon, 'final regon:', regon)

  const companyData: CompanyData = {
    name: businessName,
    nip: nip,
    regon: regon,
    street: buildStreetFromCeidg(adresObj),
    city: getCityFromCeidg(adresObj),
    postalCode: (adresObj.kodPocztowy || adresObj.kod || '') as string,
    voivodeship: (adresObj.wojewodztwo || '') as string,
    status: mapCeidgStatus((firma.status || '') as string),
    source: 'CEIDG',
    legalForm: 'osoba fizyczna',
    pkd: ceidgMainPkd(firma),
  }

  console.log('[v0] CEIDG final companyData:', JSON.stringify(companyData))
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
      signal: AbortSignal.timeout(7000),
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
      signal: AbortSignal.timeout(7000),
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
    legalForm: getValue('Typ') === 'F' ? 'osoba fizyczna' : undefined,
  }
}

// Source 3: VAT Whitelist (Biała Lista) – jedno zapytanie daje dane firmy (zapas), status VAT i numer KRS
type WhitelistSubject = { name?: string; regon?: string; krs?: string | null; statusVat?: string; workingAddress?: string; residenceAddress?: string }

async function fetchWhitelist(nip: string): Promise<{ subject: WhitelistSubject | null; ok: boolean; error?: string }> {
  try {
    const today = new Date().toISOString().split('T')[0]
    const response = await fetch(`https://wl-api.mf.gov.pl/api/search/nip/${nip}?date=${today}`, {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(6000),
    })
    if (!response.ok) {
      console.log('[v0] VAT Whitelist API error:', response.status)
      return { subject: null, ok: false, error: 'vat_whitelist_unavailable' }
    }
    const data = await response.json()
    return { subject: data?.result?.subject || data?.result?.subjects?.[0] || null, ok: true }
  } catch (error) {
    const timeout = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')
    return { subject: null, ok: false, error: timeout ? 'vat_whitelist_timeout' : 'vat_whitelist_unavailable' }
  }
}

function whitelistCompany(subject: WhitelistSubject, nip: string): CompanyData | null {
  if (!subject.name) return null
  const { street, city, postalCode } = parseAddress(subject.workingAddress || subject.residenceAddress || '')
  return {
    name: subject.name,
    nip,
    regon: subject.regon || '',
    krs: subject.krs || '',
    street,
    city,
    postalCode,
    voivodeship: getVoivodeshipFromPostalCode(postalCode),
    status: subject.statusVat === 'Czynny' ? 'active' : 'inactive',
    source: 'VAT_WHITELIST',
  }
}

/** Status VAT z Białej listy: brak na liście = nie jest czynnym podatnikiem VAT. */
function vatInfoFrom(wl: { subject: WhitelistSubject | null; ok: boolean }): { isVatPayer: boolean; vatStatus: string } {
  if (!wl.ok) return { isVatPayer: false, vatStatus: 'unknown' }
  if (!wl.subject) return { isVatPayer: false, vatStatus: 'not_registered' }
  const statusVat = wl.subject.statusVat || ''
  return { isVatPayer: statusVat.toLowerCase() === 'czynny', vatStatus: statusVat }
}

// Helper: Get voivodeship from postal code (first two digits)
function getVoivodeshipFromPostalCode(postalCode: string): string {
  if (!postalCode) return ''
  
  const prefix = postalCode.substring(0, 2)
  
  // Mapowanie przedrostków kodów pocztowych na województwa
  const postalToVoivodeship: Record<string, string> = {
    // Dolnośląskie (50-59)
    '50': 'DOLNOŚLĄSKIE', '51': 'DOLNOŚLĄSKIE', '52': 'DOLNOŚLĄSKIE', '53': 'DOLNOŚLĄSKIE',
    '54': 'DOLNOŚLĄSKIE', '55': 'DOLNOŚLĄSKIE', '56': 'DOLNOŚLĄSKIE', '57': 'DOLNOŚLĄSKIE',
    '58': 'DOLNOŚLĄSKIE', '59': 'DOLNOŚLĄSKIE',
    // Kujawsko-Pomorskie (85-89)
    '85': 'KUJAWSKO-POMORSKIE', '86': 'KUJAWSKO-POMORSKIE', '87': 'KUJAWSKO-POMORSKIE',
    '88': 'KUJAWSKO-POMORSKIE', '89': 'KUJAWSKO-POMORSKIE',
    // Lubelskie (20-24)
    '20': 'LUBELSKIE', '21': 'LUBELSKIE', '22': 'LUBELSKIE', '23': 'LUBELSKIE', '24': 'LUBELSKIE',
    // Lubuskie (65-69)
    '65': 'LUBUSKIE', '66': 'LUBUSKIE', '67': 'LUBUSKIE', '68': 'LUBUSKIE', '69': 'LUBUSKIE',
    // Łódzkie (90-99)
    '90': 'ŁÓDZKIE', '91': 'ŁÓDZKIE', '92': 'ŁÓDZKIE', '93': 'ŁÓDZKIE', '94': 'ŁÓDZKIE',
    '95': 'ŁÓDZKIE', '96': 'ŁÓDZKIE', '97': 'ŁÓDZKIE', '98': 'ŁÓDZKIE', '99': 'ŁÓDZKIE',
    // Małopolskie (30-34)
    '30': 'MAŁOPOLSKIE', '31': 'MAŁOPOLSKIE', '32': 'MAŁOPOLSKIE', '33': 'MAŁOPOLSKIE', '34': 'MAŁOPOLSKIE',
    // Mazowieckie (00-09, 26-27)
    '00': 'MAZOWIECKIE', '01': 'MAZOWIECKIE', '02': 'MAZOWIECKIE', '03': 'MAZOWIECKIE', '04': 'MAZOWIECKIE',
    '05': 'MAZOWIECKIE', '06': 'MAZOWIECKIE', '07': 'MAZOWIECKIE', '08': 'MAZOWIECKIE', '09': 'MAZOWIECKIE',
    '26': 'MAZOWIECKIE', '27': 'MAZOWIECKIE',
    // Opolskie (45-49)
    '45': 'OPOLSKIE', '46': 'OPOLSKIE', '47': 'OPOLSKIE', '48': 'OPOLSKIE', '49': 'OPOLSKIE',
    // Podkarpackie (35-39)
    '35': 'PODKARPACKIE', '36': 'PODKARPACKIE', '37': 'PODKARPACKIE', '38': 'PODKARPACKIE', '39': 'PODKARPACKIE',
    // Podlaskie (15-19)
    '15': 'PODLASKIE', '16': 'PODLASKIE', '17': 'PODLASKIE', '18': 'PODLASKIE', '19': 'PODLASKIE',
    // Pomorskie (80-84)
    '80': 'POMORSKIE', '81': 'POMORSKIE', '82': 'POMORSKIE', '83': 'POMORSKIE', '84': 'POMORSKIE',
    // Śląskie (40-44)
    '40': 'ŚLĄSKIE', '41': 'ŚLĄSKIE', '42': 'ŚLĄSKIE', '43': 'ŚLĄSKIE', '44': 'ŚLĄSKIE',
    // Świętokrzyskie (25, 28-29)
    '25': 'ŚWIĘTOKRZYSKIE', '28': 'ŚWIĘTOKRZYSKIE', '29': 'ŚWIĘTOKRZYSKIE',
    // Warmińsko-Mazurskie (10-14)
    '10': 'WARMIŃSKO-MAZURSKIE', '11': 'WARMIŃSKO-MAZURSKIE', '12': 'WARMIŃSKO-MAZURSKIE',
    '13': 'WARMIŃSKO-MAZURSKIE', '14': 'WARMIŃSKO-MAZURSKIE',
    // Wielkopolskie (60-64)
    '60': 'WIELKOPOLSKIE', '61': 'WIELKOPOLSKIE', '62': 'WIELKOPOLSKIE', '63': 'WIELKOPOLSKIE', '64': 'WIELKOPOLSKIE',
    // Zachodniopomorskie (70-78)
    '70': 'ZACHODNIOPOMORSKIE', '71': 'ZACHODNIOPOMORSKIE', '72': 'ZACHODNIOPOMORSKIE',
    '73': 'ZACHODNIOPOMORSKIE', '74': 'ZACHODNIOPOMORSKIE', '75': 'ZACHODNIOPOMORSKIE',
    '76': 'ZACHODNIOPOMORSKIE', '77': 'ZACHODNIOPOMORSKIE', '78': 'ZACHODNIOPOMORSKIE',
  }
  
  return postalToVoivodeship[prefix] || ''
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

// Helper: Build street address from CEIDG data
// Dla wsi bez ulicy: miejscowość + numer budynku
// Dla miast: ulica + numer budynku
function buildStreetFromCeidg(adres: Record<string, string>): string {
  const ulica = adres.ulica || ''
  const numerBudynku = adres.numerBudynku || adres.budynek || ''
  const numerLokalu = adres.numerLokalu || adres.lokal || ''
  const miejscowosc = adres.miejscowosc || adres.miasto || ''
  
  // Jeśli jest ulica - standardowy format: ulica + numer
  if (ulica) {
    let street = ulica
    if (numerBudynku) street += ' ' + numerBudynku
    if (numerLokalu) street += '/' + numerLokalu
    return street.trim()
  }
  
  // Brak ulicy (wieś) - miejscowość + numer jako adres
  // np. "Laski 7" zamiast ulicy
  if (miejscowosc && numerBudynku) {
    let street = miejscowosc + ' ' + numerBudynku
    if (numerLokalu) street += '/' + numerLokalu
    return street.trim()
  }
  
  // Tylko numer budynku
  if (numerBudynku) {
    let street = numerBudynku
    if (numerLokalu) street += '/' + numerLokalu
    return street.trim()
  }
  
  return ''
}

// Helper: Get city from CEIDG address
// Dla wsi: gmina jest "miastem" (np. Wola Krzysztoporska dla kodu 97-371)
// Dla miast: miasto jest miastem
function getCityFromCeidg(adres: Record<string, string>): string {
  const ulica = adres.ulica || ''
  const miasto = adres.miasto || ''
  const gmina = adres.gmina || ''
  
  // Jeśli jest ulica - to jest miasto, użyj pola miasto
  if (ulica && miasto) {
    return miasto
  }
  
  // Brak ulicy (wieś) - gmina jest "miastem" dla adresu pocztowego
  // bo miejscowość (np. Laski) jest już w polu ulica
  if (!ulica && gmina) {
    return gmina
  }
  
  // Fallback
  return miasto || gmina || ''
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
  const wantPkd = searchParams.get('pkd') === '1'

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

  // Wszystkie rejestry naraz (wcześniej po kolei: CEIDG → GUS → Biała lista → drugi raz Biała lista → PKD).
  // Pierwszeństwo danych bez zmian: CEIDG, potem GUS, na końcu Biała lista.
  const wlP = fetchWhitelist(nip)
  const ceidgP = fetchFromCeidg(nip, wantPkd)
  const gusP = fetchFromGus(nip)
  // PKD spółki z KRS startuje, gdy tylko Biała lista poda numer KRS
  const krsPkdP = wantPkd
    ? wlP.then(w => (w.subject?.krs ? fetchKrsPkd(w.subject.krs).then(r => ({ krs: w.subject!.krs as string, ...r })) : null))
    : Promise.resolve(null)
  // nieobsłużone odrzucenie nie może wywrócić funkcji, gdy wynik nie będzie potrzebny
  krsPkdP.catch(() => null)
  gusP.catch(() => null)

  let base: CompanyData | null = null
  let ceidgCodes: PkdCode[] = []
  const ceidgResult = await ceidgP
  if (ceidgResult.data) {
    base = ceidgResult.data
    ceidgCodes = ceidgResult.pkdCodes ?? []
  } else if (ceidgResult.error) {
    errors.push(`CEIDG: ${ceidgResult.error}`)
  }

  if (!base) {
    const gusResult = await gusP
    if (gusResult.data) base = gusResult.data
    else if (gusResult.error) errors.push(`GUS: ${gusResult.error}`)
  }

  const wl = await wlP
  if (!base && wl.subject) base = whitelistCompany(wl.subject, nip)
  if (!base && wl.error) errors.push(`VAT: ${wl.error}`)

  if (base) {
    const vat = vatInfoFrom(wl)
    const krs = base.krs || wl.subject?.krs || ''
    let data: CompanyData = { ...base, krs: krs || undefined, isVatPayer: vat.isVatPayer, vatStatus: vat.vatStatus }
    if (wantPkd) data = await withPkd(data, ceidgCodes, krsPkdP)
    data.legalFormKey = registryLegalForm(data)
    return NextResponse.json(data)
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

/** Główne PKD z odpowiedzi CEIDG (pole pkdGlowny albo pierwszy wpis listy pkd). */
function ceidgMainPkd(firma: Record<string, unknown>): string | undefined {
  const main = firma.pkdGlowny ?? firma.pkdPrzewazajace
  if (typeof main === 'string' && main) return main
  if (main && typeof main === 'object' && typeof (main as { kod?: unknown }).kod === 'string') return (main as { kod: string }).kod
  const list = firma.pkd
  if (Array.isArray(list) && list.length) {
    const first = list[0]
    if (typeof first === 'string') return first
    if (first && typeof first === 'object' && typeof (first as { kod?: unknown }).kod === 'string') return (first as { kod: string }).kod
  }
  return undefined
}

/**
 * Wszystkie kody PKD i główne PKD (formularze zakładania i edycji firmy, ?pkd=1): JDG ze szczegółów CEIDG
 * (pobranych razem z danymi firmy), spółki z KRS (numer z Białej listy, pobierane równolegle).
 * Gdy żadne z nich nie dało kodów – dotychczasowa ścieżka fetchCompanyPkd. Błąd rejestru PKD nie psuje danych firmy.
 */
async function withPkd(
  data: CompanyData,
  ceidgCodes: PkdCode[],
  krsPkdP: Promise<{ krs: string; codes: PkdCode[]; error: string | null } | null>,
): Promise<CompanyData> {
  const finish = (codes: PkdCode[], source: 'CEIDG' | 'KRS' | null, krs?: string | null): CompanyData => {
    if (!codes.length) return { ...data, pkd: normalizePkd(data.pkd ?? '') ?? data.pkd, pkdCodes: [], pkdSource: null }
    const main = codes.find(c => c.main)?.code ?? normalizePkd(data.pkd ?? '') ?? codes[0].code
    return { ...data, krs: data.krs || krs || undefined, pkd: main, pkdCodes: codes, pkdSource: source }
  }
  try {
    if (data.source === 'CEIDG' && ceidgCodes.length) return finish(ceidgCodes, 'CEIDG')
    if (data.source !== 'CEIDG') {
      const k = await krsPkdP.catch(() => null)
      if (k?.codes.length) return finish(k.codes, 'KRS', k.krs)
      if (k?.error) {
        console.warn('[company-by-nip] KRS PKD', k.krs, k.error)
        // jedna ponowna próba (KRS bywa chwilowo niedostępny)
        const again = await fetchKrsPkd(k.krs)
        if (again.codes.length) return finish(again.codes, 'KRS', k.krs)
        return { ...finish([], null), pkdError: again.error ?? k.error }
      }
      // numer KRS z rejestru innego niż Biała lista
      if (!k && data.krs) {
        const r = await fetchKrsPkd(data.krs)
        if (r.codes.length) return finish(r.codes, 'KRS', data.krs)
      }
    }
    const legal = data.source === 'CEIDG' || data.legalForm === 'osoba fizyczna' ? 'jdg' : guessLegalForm(data.name)
    // KRS już sprawdzony wyżej – dla spółek nie pytamy drugi raz
    if (data.source !== 'CEIDG' && data.krs) return finish([], null)
    const r = await fetchCompanyPkd({ nip: data.nip, krs: null, legal_form: legal })
    return finish(r.codes, r.source, r.krs)
  } catch (e) {
    console.error('[company-by-nip] PKD error', e instanceof Error ? e.message : e)
    return data
  }
}
