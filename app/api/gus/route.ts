import { NextRequest, NextResponse } from 'next/server'

// API do pobierania danych firmy z GUS (CEIDG/KRS) po NIP
// Używamy darmowego API rejestr.io lub dane.biznes.gov.pl

interface GUSCompanyData {
  name: string
  nip: string
  regon?: string
  krs?: string
  address?: string
  city?: string
  postalCode?: string
  street?: string
  type: 'ceidg' | 'krs' // Jednoosobowa działalność vs spółka
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const nip = searchParams.get('nip')?.replace(/[\s-]/g, '') // Usuń spacje i myślniki

  if (!nip) {
    return NextResponse.json({ error: 'Brak numeru NIP' }, { status: 400 })
  }

  // Walidacja NIP (10 cyfr)
  if (!/^\d{10}$/.test(nip)) {
    return NextResponse.json({ error: 'Nieprawidłowy format NIP (wymagane 10 cyfr)' }, { status: 400 })
  }

  try {
    // Próbujemy najpierw CEIDG (jednoosobowe działalności)
    const ceidgData = await fetchFromCEIDG(nip)
    if (ceidgData) {
      return NextResponse.json({ 
        success: true, 
        company: ceidgData,
        source: 'CEIDG'
      })
    }

    // Jeśli nie ma w CEIDG, próbujemy KRS (spółki)
    const krsData = await fetchFromKRS(nip)
    if (krsData) {
      return NextResponse.json({ 
        success: true, 
        company: krsData,
        source: 'KRS'
      })
    }

    // Jeśli nie znaleziono w żadnym rejestrze
    return NextResponse.json({ 
      error: 'Nie znaleziono firmy o podanym NIP w rejestrach CEIDG ani KRS' 
    }, { status: 404 })

  } catch (error) {
    console.error('[GUS API] Error:', error)
    return NextResponse.json({ 
      error: 'Wystąpił błąd podczas pobierania danych. Spróbuj ponownie.' 
    }, { status: 500 })
  }
}

// Pobieranie z CEIDG (Centralna Ewidencja i Informacja o Działalności Gospodarczej)
async function fetchFromCEIDG(nip: string): Promise<GUSCompanyData | null> {
  try {
    // Używamy API dane.biznes.gov.pl (oficjalne API rządowe)
    const response = await fetch(
      `https://dane.biznes.gov.pl/api/ceidg/v2/firmy?nip=${nip}`,
      {
        headers: {
          'Accept': 'application/json',
        },
        next: { revalidate: 3600 } // Cache na 1 godzinę
      }
    )

    if (!response.ok) {
      return null
    }

    const data = await response.json()
    
    if (data.firmy && data.firmy.length > 0) {
      const firma = data.firmy[0]
      return {
        name: firma.nazwa || firma.imie + ' ' + firma.nazwisko,
        nip: nip,
        regon: firma.regon,
        address: firma.adresDzialalnosci?.ulica 
          ? `${firma.adresDzialalnosci.ulica} ${firma.adresDzialalnosci.budynek || ''}${firma.adresDzialalnosci.lokal ? '/' + firma.adresDzialalnosci.lokal : ''}`
          : undefined,
        city: firma.adresDzialalnosci?.miasto,
        postalCode: firma.adresDzialalnosci?.kodPocztowy,
        street: firma.adresDzialalnosci?.ulica,
        type: 'ceidg'
      }
    }

    return null
  } catch (error) {
    console.error('[CEIDG] Fetch error:', error)
    return null
  }
}

// Pobieranie z KRS (Krajowy Rejestr Sądowy)
async function fetchFromKRS(nip: string): Promise<GUSCompanyData | null> {
  try {
    // Używamy API rejestr.io (darmowe API do KRS)
    const response = await fetch(
      `https://rejestr.io/api/v2/org?nip=${nip}`,
      {
        headers: {
          'Accept': 'application/json',
        },
        next: { revalidate: 3600 } // Cache na 1 godzinę
      }
    )

    if (!response.ok) {
      // Alternatywnie próbujemy api-krs.pl
      return await fetchFromKRSAlternative(nip)
    }

    const data = await response.json()
    
    if (data && data.nazwa) {
      return {
        name: data.nazwa,
        nip: nip,
        regon: data.regon,
        krs: data.krs,
        address: data.adres,
        city: data.miejscowosc,
        postalCode: data.kodPocztowy,
        type: 'krs'
      }
    }

    return null
  } catch (error) {
    console.error('[KRS] Fetch error:', error)
    return await fetchFromKRSAlternative(nip)
  }
}

// Alternatywne API KRS
async function fetchFromKRSAlternative(nip: string): Promise<GUSCompanyData | null> {
  try {
    const response = await fetch(
      `https://api-krs.pl/api/krs/OdssOdpisPelnyRequestV2/${nip}`,
      {
        headers: {
          'Accept': 'application/json',
        },
        next: { revalidate: 3600 }
      }
    )

    if (!response.ok) {
      return null
    }

    const data = await response.json()
    
    if (data && data.odppisPelnyZRejestru) {
      const dane = data.odppisPelnyZRejestru.dane
      return {
        name: dane?.danePodmiotu?.nazwa || '',
        nip: nip,
        regon: dane?.danePodmiotu?.regon,
        krs: dane?.danePodmiotu?.krs,
        address: dane?.siedzibaIAdres?.adres,
        city: dane?.siedzibaIAdres?.miejscowosc,
        postalCode: dane?.siedzibaIAdres?.kodPocztowy,
        type: 'krs'
      }
    }

    return null
  } catch (error) {
    console.error('[KRS Alternative] Fetch error:', error)
    return null
  }
}
