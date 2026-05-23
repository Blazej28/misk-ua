import { NextRequest, NextResponse } from 'next/server'

// API do pobierania danych firmy po NIP
// Źródła: CEIDG API (jeśli klucz), Biała Lista VAT, KRS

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

// Klucz API CEIDG (opcjonalny - użytkownik może dodać w env)
const CEIDG_API_KEY = process.env.CEIDG_API_KEY || ''

// Formatowanie daty do YYYY-MM-DD
function getFormattedDate(): string {
  const now = new Date()
  return now.toISOString().split('T')[0]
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
    // Źródło 1: Oficjalne API CEIDG (jeśli klucz jest skonfigurowany)
    const ceidgData = await fetchFromCeidg(cleanNip)
    if (ceidgData) {
      return NextResponse.json(ceidgData)
    }

    // Źródło 2: Biała Lista VAT - Ministerstwo Finansów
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

    // Źródło 3: KRS Online API (dla spółek)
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
