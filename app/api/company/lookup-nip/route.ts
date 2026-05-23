import { NextRequest, NextResponse } from 'next/server'

// API do pobierania danych firmy po NIP
// Źródła: DataPort.pl (GUS BIR1.1), CEIDG API, Biała Lista VAT, KRS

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

// Klucze API (opcjonalne - użytkownik może dodać w env)
const DATAPORT_API_KEY = process.env.DATAPORT_API_KEY || ''
const CEIDG_API_KEY = process.env.CEIDG_API_KEY || ''

// Formatowanie daty do YYYY-MM-DD
function getFormattedDate(): string {
  const now = new Date()
  return now.toISOString().split('T')[0]
}

// Źródło 1: Scraping podobne-firmy.pl (agreguje dane z CEIDG, darmowe)
async function fetchFromPodobneFirmy(nip: string): Promise<CompanyData | null> {
  try {
    console.log('[v0] Trying podobne-firmy.pl...')
    
    // Najpierw szukamy firmy po NIP
    const searchUrl = `https://podobne-firmy.pl/szukaj?q=${nip}`
    const searchResponse = await fetch(searchUrl, {
      headers: {
        'Accept': 'text/html',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    })
    
    if (!searchResponse.ok) {
      console.log('[v0] podobne-firmy.pl search failed:', searchResponse.status)
      return null
    }
    
    const searchHtml = await searchResponse.text()
    
    // Szukaj linku do strony firmy
    const firmLinkMatch = searchHtml.match(/href="(https:\/\/podobne-firmy\.pl\/[^"]+)"[^>]*>[^<]*<\/a>/i) ||
                          searchHtml.match(/href="(\/[^"]+)"[^>]*class="[^"]*firm/i)
    
    let firmUrl = ''
    if (firmLinkMatch) {
      firmUrl = firmLinkMatch[1].startsWith('http') ? firmLinkMatch[1] : `https://podobne-firmy.pl${firmLinkMatch[1]}`
    } else {
      // Spróbuj bezpośrednio przez przekierowanie
      if (searchResponse.url && searchResponse.url.includes('podobne-firmy.pl/') && !searchResponse.url.includes('szukaj')) {
        firmUrl = searchResponse.url
      }
    }
    
    if (!firmUrl) {
      console.log('[v0] No firm page found on podobne-firmy.pl')
      return null
    }
    
    console.log('[v0] Found firm URL:', firmUrl)
    
    // Pobierz stronę firmy
    const firmResponse = await fetch(firmUrl, {
      headers: {
        'Accept': 'text/html',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    })
    
    if (!firmResponse.ok) {
      return null
    }
    
    const firmHtml = await firmResponse.text()
    
    // Parsuj dane ze strony
    const getName = () => {
      const match = firmHtml.match(/<h1[^>]*>([^<]+)<\/h1>/i) ||
                    firmHtml.match(/<title>([^:]+):/i)
      return match ? match[1].trim() : null
    }
    
    const getField = (label: string): string => {
      const regex = new RegExp(`${label}[^<]*<[^>]*>\\s*([^<]+)`, 'i')
      const match = firmHtml.match(regex)
      return match ? match[1].trim() : ''
    }
    
    const name = getName()
    if (!name) {
      console.log('[v0] Could not parse firm name from podobne-firmy.pl')
      return null
    }
    
    // Wyciągnij dane
    const regonMatch = firmHtml.match(/REGON[:\s]*<[^>]*>\s*(\d+)/i) || firmHtml.match(/REGON[:\s]*(\d+)/i)
    const nipMatch = firmHtml.match(/NIP[:\s]*<[^>]*>\s*(\d+)/i) || firmHtml.match(/NIP[:\s]*(\d+)/i)
    const postalMatch = firmHtml.match(/KOD POCZTOWY[:\s]*<[^>]*>\s*([\d-]+)/i) || firmHtml.match(/(\d{2}-\d{3})/i)
    const cityMatch = firmHtml.match(/MIASTO[:\s]*<[^>]*>\s*([^<]+)/i)
    const streetMatch = firmHtml.match(/ULICA[:\s]*<[^>]*>\s*([^<]+)/i) || firmHtml.match(/ADRES[:\s]*<[^>]*>\s*([^<,]+)/i)
    const statusMatch = firmHtml.match(/STATUS[:\s]*<[^>]*>\s*([^<]+)/i)
    const voivodeshipMatch = firmHtml.match(/WOJEWÓDZTWO[:\s]*<[^>]*>\s*([^<]+)/i)
    
    console.log('[v0] Parsed from podobne-firmy.pl:', name)
    
    return {
      name: name,
      nip: nipMatch ? nipMatch[1].replace(/[^0-9]/g, '') : nip,
      regon: regonMatch ? regonMatch[1] : '',
      street: streetMatch ? streetMatch[1].trim() : '',
      city: cityMatch ? cityMatch[1].trim() : '',
      postalCode: postalMatch ? postalMatch[1] : '',
      voivodeship: voivodeshipMatch ? voivodeshipMatch[1].trim() : '',
      status: statusMatch && statusMatch[1].toLowerCase().includes('aktywny') ? 'active' : 'active',
    }
    
  } catch (error) {
    console.error('[v0] podobne-firmy.pl error:', error)
    return null
  }
}

// Źródło 1: DataPort.pl - GUS BIR 1.1 (pełne dane firm JDG i spółek)
// Darmowy plan: 10 zapytań/dzień
async function fetchFromDataPort(nip: string): Promise<CompanyData | null> {
  if (!DATAPORT_API_KEY) {
    console.log('[v0] No DataPort API key configured - skipping')
    return null
  }
  
  try {
    console.log('[v0] Trying DataPort.pl API...')
    const response = await fetch(
      `https://dataport.pl/api/v1/company/${nip}?format=full`,
      {
        headers: {
          'Accept': 'application/json',
          'X-API-Key': DATAPORT_API_KEY,
        },
      }
    )
    
    if (!response.ok) {
      console.log('[v0] DataPort API error:', response.status)
      return null
    }
    
    const data = await response.json()
    console.log('[v0] DataPort response:', JSON.stringify(data, null, 2))
    
    if (data?.success && data?.nazwa) {
      // Sprawdź czy firma jest zamknięta
      if (data.data_zakonczenia_dzialalnosci) {
        console.log('[v0] Firma zamknięta:', data.data_zakonczenia_dzialalnosci)
        // Zwróć dane ale oznacz jako nieaktywna
      }
      
      // Format full: ulica, numer_budynku, numer_lokalu, kod_pocztowy, miasto
      let street = data.ulica || ''
      if (data.numer_budynku) street += ' ' + data.numer_budynku
      if (data.numer_lokalu) street += '/' + data.numer_lokalu
      
      return {
        name: data.nazwa || '',
        nip: nip,
        regon: data.regon || '',
        street: street.trim(),
        city: data.miasto || '',
        postalCode: data.kod_pocztowy || '',
        status: data.data_zakonczenia_dzialalnosci ? 'inactive' : 'active',
      }
    }
    
    return null
  } catch (error) {
    console.error('[v0] DataPort fetch error:', error)
    return null
  }
}

// Źródło 1: Oficjalne API CEIDG (wymaga klucza JWT)
async function fetchFromCeidg(nip: string): Promise<CompanyData | null> {
  if (!CEIDG_API_KEY) {
    return null
  }
  
  try {
    const response = await fetch(
      `https://dane.biznes.gov.pl/api/ceidg/v1/firma?nip=${nip}`,
      {
        headers: {
          'Accept': 'application/json',
          'Authorization': `Bearer ${CEIDG_API_KEY}`,
        },
      }
    )
    
    if (!response.ok) {
      return null
    }
    
    const data = await response.json()
    
    if (data?.firma) {
      const firma = data.firma
      const adres = firma.adresDzialalnosci || {}
      
      return {
        name: firma.nazwa || '',
        nip: nip,
        regon: firma.regon || '',
        krs: '',
        street: adres.ulica ? `${adres.ulica} ${adres.budynek || ''}${adres.lokal ? '/' + adres.lokal : ''}`.trim() : '',
        city: adres.miasto || '',
        postalCode: adres.kodPocztowy || '',
        voivodeship: adres.wojewodztwo || '',
        status: firma.status === 'AKTYWNY' ? 'active' : 'inactive',
      }
    }
    
    return null
  } catch {
    return null
  }
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const nip = searchParams.get('nip')

  if (!nip) {
    return NextResponse.json({ error: 'NIP jest wymagany' }, { status: 400 })
  }

  // Usuń myślniki i spacje z NIP
  const cleanNip = nip.replace(/[-\s]/g, '')

  // Walidacja NIP (10 cyfr)
  if (!/^\d{10}$/.test(cleanNip)) {
    return NextResponse.json({ error: 'Nieprawidłowy format NIP (wymagane 10 cyfr)' }, { status: 400 })
  }

  try {
    // Źródło 1: podobne-firmy.pl - agregator CEIDG (darmowe, bez API key)
    const podobneFirmyData = await fetchFromPodobneFirmy(cleanNip)
    if (podobneFirmyData) {
      console.log('[v0] Found in podobne-firmy.pl:', podobneFirmyData.name)
      return NextResponse.json(podobneFirmyData)
    }

    // Źródło 2: DataPort.pl - GUS BIR 1.1 (wymaga API key)
    const dataportData = await fetchFromDataPort(cleanNip)
    if (dataportData) {
      console.log('[v0] Found in DataPort/GUS:', dataportData.name)
      return NextResponse.json(dataportData)
    }

    // Źródło 3: Oficjalne API CEIDG (wymaga klucza JWT)
    const ceidgData = await fetchFromCeidg(cleanNip)
    if (ceidgData) {
      console.log('[v0] Found in CEIDG:', ceidgData.name)
      return NextResponse.json(ceidgData)
    }

    // Źródło 4: Biała Lista VAT - Ministerstwo Finansów
    const today = getFormattedDate()
    const wlResponse = await fetch(
      `https://wl-api.mf.gov.pl/api/search/nip/${cleanNip}?date=${today}`,
      {
        headers: {
          'Accept': 'application/json',
        },
      }
    )

    if (wlResponse.ok) {
      const wlData = await wlResponse.json()
      const subject = wlData?.result?.subject || wlData?.result?.subjects?.[0] || null
      
      if (subject) {
        const residenceAddress = subject.residenceAddress || ''
        const workingAddress = subject.workingAddress || ''
        const address = workingAddress || residenceAddress
        
        let street = ''
        let city = ''
        let postalCode = ''
        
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
        
        const companyData: CompanyData = {
          name: subject.name || '',
          nip: cleanNip,
          regon: subject.regon || '',
          krs: subject.krs || '',
          address: address,
          street: street,
          city: city,
          postalCode: postalCode,
          status: subject.statusVat || 'active',
        }

        return NextResponse.json(companyData)
      }
    }

    // Źródło 5: KRS Online API (dla spółek)
    const krsResponse = await fetch(
      `https://api-krs.ms.gov.pl/api/krs/OdsijaczRejestrowPubliczny/${cleanNip}?rejestr=P&format=json`,
      {
        headers: {
          'Accept': 'application/json',
        },
      }
    ).catch(() => null)

    if (krsResponse?.ok) {
      const krsData = await krsResponse.json()
      if (krsData?.odpis) {
        const dane = krsData.odpis.dane
        const adres = dane?.siedzibaIAdres?.adres || {}
        
        const companyData: CompanyData = {
          name: dane?.nazwa || '',
          nip: cleanNip,
          regon: dane?.regon || '',
          krs: dane?.numerKRS || '',
          street: [adres.ulica, adres.nrDomu, adres.nrLokalu].filter(Boolean).join(' '),
          city: adres.miejscowosc || '',
          postalCode: adres.kodPocztowy || '',
          voivodeship: adres.wojewodztwo || '',
          legalForm: dane?.formaPrawna || '',
          status: 'active',
        }

        return NextResponse.json(companyData)
      }
    }

    // Żadne źródło nie znalazło firmy
    return NextResponse.json({ 
      error: 'Nie znaleziono firmy o podanym NIP w rejestrze VAT. Firma może korzystać ze zwolnienia z VAT. Wprowadź dane ręcznie (sprawdź na CEIDG.gov.pl).',
      nip: cleanNip 
    }, { status: 404 })

  } catch (error) {
    console.error('[v0] Error fetching company data:', error)
    return NextResponse.json({ 
      error: 'Błąd podczas pobierania danych. Spróbuj ponownie lub wprowadź dane ręcznie.',
      nip: cleanNip
    }, { status: 500 })
  }
}
