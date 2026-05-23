import { NextRequest, NextResponse } from 'next/server'

// API do pobierania danych firmy po NIP
// Źródło główne: Biała Lista VAT (wl-api.mf.gov.pl) - darmowe, oficjalne API Ministerstwa Finansów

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

// Formatowanie daty do YYYY-MM-DD
function getFormattedDate(): string {
  const now = new Date()
  return now.toISOString().split('T')[0]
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
    // Źródło 1: DataPort.pl - darmowe API do GUS (pełna nazwa firmy JDG)
    // https://dataport.pl/api/v1/company/{nip}
    const dataportResponse = await fetch(
      `https://dataport.pl/api/v1/company/${cleanNip}?format=full`,
      {
        headers: {
          'Accept': 'application/json',
        },
      }
    ).catch(() => null)

    if (dataportResponse?.ok) {
      const dataportData = await dataportResponse.json()
      console.log('[v0] DataPort.pl response:', JSON.stringify(dataportData, null, 2))
      
      if (dataportData?.success && dataportData?.nazwa) {
        // Parsuj adres (format: "ul. Testowa 123/45, 00-001 Warszawa")
        const adresRaw = dataportData.adres || ''
        let street = ''
        let city = ''
        let postalCode = ''
        
        if (adresRaw) {
          const parts = adresRaw.split(',')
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
            street = adresRaw
          }
        }
        
        const companyData: CompanyData = {
          name: dataportData.nazwa || '',
          nip: cleanNip,
          regon: dataportData.regon || '',
          krs: dataportData.krs || '',
          address: adresRaw,
          street: street,
          city: city,
          postalCode: postalCode,
          status: dataportData.data_zakonczenia_dzialalnosci ? 'inactive' : 'active',
        }

        return NextResponse.json(companyData)
      }
    }

    // Źródło 2: Rejestr.io - pełne dane firm (JDG i spółki)
    // Format URL: https://rejestr.io/api/v2/org/nip{NIP}
    const rejestrResponse = await fetch(
      `https://rejestr.io/api/v2/org/nip${cleanNip}`,
      {
        headers: {
          'Accept': 'application/json',
        },
      }
    ).catch(() => null)

    if (rejestrResponse?.ok) {
      const rejestrData = await rejestrResponse.json()
      console.log('[v0] Rejestr.io response:', JSON.stringify(rejestrData, null, 2))
      
      if (rejestrData && (rejestrData.nazwy?.pelna || rejestrData.nazwa)) {
        const adres = rejestrData.adres || {}
        
        const companyData: CompanyData = {
          name: rejestrData.nazwy?.pelna || rejestrData.nazwa || '',
          nip: cleanNip,
          regon: rejestrData.regon || '',
          krs: rejestrData.krs || '',
          street: adres.ulica || '',
          city: adres.miejscowosc || '',
          postalCode: adres.kodPocztowy || '',
          voivodeship: adres.wojewodztwo || '',
          status: 'active',
        }

        return NextResponse.json(companyData)
      }
    }

    // Źródło 2: Biała Lista VAT - Ministerstwo Finansów (darmowe, bez autoryzacji)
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
      
      console.log('[v0] Biała Lista response:', JSON.stringify(wlData, null, 2))
      
      // API może zwrócić dane w różnych strukturach
      const subject = wlData?.result?.subject || wlData?.result?.subjects?.[0] || null
      
      if (subject) {
        
        // Parsuj adres (format: "ulica numer, kod miasto")
        const residenceAddress = subject.residenceAddress || ''
        const workingAddress = subject.workingAddress || ''
        const address = workingAddress || residenceAddress
        
        // Próbuj wyciągnąć części adresu
        let street = ''
        let city = ''
        let postalCode = ''
        
        if (address) {
          // Format typowy: "ul. Przykładowa 1/2, 00-000 Warszawa"
          const parts = address.split(',')
          if (parts.length >= 2) {
            street = parts[0].trim()
            const cityPart = parts[parts.length - 1].trim()
            // Szukaj kodu pocztowego (XX-XXX)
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

    // Źródło zapasowe: KRS Online API (dla spółek)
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
