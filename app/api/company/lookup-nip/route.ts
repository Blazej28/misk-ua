import { NextRequest, NextResponse } from 'next/server'

// API do pobierania danych firmy po NIP
// Używamy darmowego API rejestr.io lub bezpośrednio GUS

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
    // Próbujemy pobrać dane z rejestr.io (darmowe API)
    const rejestrResponse = await fetch(`https://rejestr.io/api/v2/org/nip${cleanNip}`, {
      headers: {
        'Accept': 'application/json',
      },
    })

    if (rejestrResponse.ok) {
      const data = await rejestrResponse.json()
      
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

      return NextResponse.json({ success: true, data: companyData })
    }

    // Fallback - próbujemy API GUS przez proxy (wymagałoby klucza API)
    // Na razie zwracamy błąd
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
