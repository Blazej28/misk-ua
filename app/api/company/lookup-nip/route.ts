import { NextRequest, NextResponse } from 'next/server'

// API do pobierania danych firmy po NIP
// Używamy kilku źródeł: rejestr.io, dane.gov.pl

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
    // Źródło 1: KRS Online API (darmowe)
    const krsResponse = await fetch(`https://api-krs.ms.gov.pl/api/krs/OdsijaczRejestrowPubliczny/${cleanNip}?rejestr=P&format=json`, {
      headers: {
        'Accept': 'application/json',
      },
    })

    if (krsResponse.ok) {
      const krsData = await krsResponse.json()
      if (krsData && krsData.odpis) {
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

    // Źródło 2: Wyszukiwarka CEIDG przez proxy
    const ceidgResponse = await fetch(`https://wyszukiwarkaregon.stat.gov.pl/wsBIR/UslugaBIRzewnPubl.svc/ajaxEndpoint/DaneSzukaj?pParametryWyszukiwania={"Nip":"${cleanNip}"}`, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
      },
    }).catch(() => null)

    if (ceidgResponse?.ok) {
      const ceidgData = await ceidgResponse.json()
      if (ceidgData && ceidgData.length > 0) {
        const firma = ceidgData[0]
        
        return NextResponse.json({
          name: firma.Nazwa || '',
          nip: cleanNip,
          regon: firma.Regon || '',
          city: firma.Miejscowosc || '',
          postalCode: firma.KodPocztowy || '',
          street: firma.Ulica || '',
          voivodeship: firma.Wojewodztwo || '',
          status: 'active',
        })
      }
    }

    // Źródło 3: rejestr.io (poprawiony URL)
    const rejestrResponse = await fetch(`https://rejestr.io/api/v2/org?nip=${cleanNip}`, {
      headers: {
        'Accept': 'application/json',
      },
    }).catch(() => null)

    if (rejestrResponse?.ok) {
      const data = await rejestrResponse.json()
      
      if (data && (data.nazwa || data.name)) {
        const companyData: CompanyData = {
          name: data.nazwa || data.name || '',
          nip: cleanNip,
          regon: data.regon || '',
          krs: data.krs || '',
          address: data.adres || '',
          city: data.miejscowosc || data.miasto || '',
          postalCode: data.kodPocztowy || data.kod_pocztowy || '',
          street: data.ulica || '',
          voivodeship: data.wojewodztwo || '',
          legalForm: data.formaPrawna || data.forma_prawna || '',
          status: data.status || 'active',
        }

        return NextResponse.json(companyData)
      }
    }

    // Żadne źródło nie znalazło firmy
    return NextResponse.json({ 
      error: 'Nie znaleziono firmy o podanym NIP. Sprawdź poprawność numeru lub wprowadź dane ręcznie.',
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
