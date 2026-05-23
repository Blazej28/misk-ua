import { NextRequest, NextResponse } from 'next/server'

// API do pobierania danych firmy po NIP
// Źródło główne: GUS REGON SOAP API (oficjalne, pełna nazwa firmy JDG)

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

// Klucz testowy GUS BIR (oficjalny, publiczny)
const GUS_API_KEY = 'abcde12345abcde12345'
// Produkcyjny endpoint (testowy nie ma prawdziwych danych!)
const GUS_URL = 'https://wyszukiwarkaregon.stat.gov.pl/wsBIR/UslugaBIRzewnPubl.svc'

// Formatowanie daty do YYYY-MM-DD
function getFormattedDate(): string {
  const now = new Date()
  return now.toISOString().split('T')[0]
}

// Funkcja do wywołania SOAP API GUS
async function callGusApi(sessionId: string, nip: string): Promise<string | null> {
  const searchBody = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="http://CIS/BIR/PUBL/2014/07" xmlns:dat="http://CIS/BIR/PUBL/2014/07/DataContract">
  <soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">
    <wsa:To>${GUS_URL}</wsa:To>
    <wsa:Action>http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/DaneSzukajPodmioty</wsa:Action>
  </soap:Header>
  <soap:Body>
    <ns:DaneSzukajPodmioty>
      <ns:pParametryWyszukiwania>
        <dat:Nip>${nip}</dat:Nip>
      </ns:pParametryWyszukiwania>
    </ns:DaneSzukajPodmioty>
  </soap:Body>
</soap:Envelope>`

  const response = await fetch(GUS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/soap+xml; charset=utf-8',
      'sid': sessionId,
    },
    body: searchBody,
  })

  if (!response.ok) return null
  
  const text = await response.text()
  return text
}

// Funkcja do logowania do GUS API
async function loginToGus(): Promise<string | null> {
  const loginBody = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="http://CIS/BIR/PUBL/2014/07">
  <soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">
    <wsa:To>${GUS_URL}</wsa:To>
    <wsa:Action>http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/Zaloguj</wsa:Action>
  </soap:Header>
  <soap:Body>
    <ns:Zaloguj>
      <ns:pKluczUzytkownika>${GUS_API_KEY}</ns:pKluczUzytkownika>
    </ns:Zaloguj>
  </soap:Body>
</soap:Envelope>`

  const response = await fetch(GUS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/soap+xml; charset=utf-8',
    },
    body: loginBody,
  })

  if (!response.ok) return null
  
  const text = await response.text()
  // Wyciągnij session ID z odpowiedzi
  const match = text.match(/<ZalogujResult>([^<]+)<\/ZalogujResult>/)
  return match ? match[1] : null
}

// Parsowanie XML odpowiedzi GUS
function parseGusResponse(xml: string): CompanyData | null {
  // GUS może zwrócić dane jako CDATA lub jako XML entities
  let data = ''
  
  // Próba 1: CDATA
  const cdataMatch = xml.match(/<DaneSzukajPodmiotyResult><!\[CDATA\[([\s\S]*?)\]\]><\/DaneSzukajPodmiotyResult>/)
  if (cdataMatch) {
    data = cdataMatch[1]
  } else {
    // Próba 2: XML entities (np. &lt; &gt;)
    const entityMatch = xml.match(/<DaneSzukajPodmiotyResult>([\s\S]*?)<\/DaneSzukajPodmiotyResult>/)
    if (entityMatch) {
      // Dekoduj XML entities
      data = entityMatch[1]
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#xD;/g, '')
        .replace(/&#xA;/g, '')
    }
  }
  
  if (!data) return null
  
  // Parsuj poszczególne pola
  const getValue = (field: string): string => {
    const match = data.match(new RegExp(`<${field}>([^<]*)<\/${field}>`))
    return match ? match[1].trim() : ''
  }
  
  const name = getValue('Nazwa')
  if (!name) return null
  
  // Sprawdź czy firma jest zamknięta
  const dataZakonczenia = getValue('DataZakonczeniaDzialalnosci')
  if (dataZakonczenia) {
    // Firma zamknięta - nie zwracaj jej
    return null
  }
  
  const nrNieruchomosci = getValue('NrNieruchomosci')
  const nrLokalu = getValue('NrLokalu')
  const ulica = getValue('Ulica')
  
  let street = ulica
  if (nrNieruchomosci) street += ' ' + nrNieruchomosci
  if (nrLokalu) street += '/' + nrLokalu
  
  return {
    name: name,
    nip: getValue('Nip'),
    regon: getValue('Regon'),
    street: street.trim(),
    city: getValue('Miejscowosc'),
    postalCode: getValue('KodPocztowy'),
    voivodeship: getValue('Wojewodztwo'),
    status: 'active',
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
    // Źródło 1: GUS REGON SOAP API (oficjalne, pełna nazwa firmy)
    console.log('[v0] Trying GUS REGON API...')
    const sessionId = await loginToGus()
    
    if (sessionId) {
      console.log('[v0] GUS login successful, session:', sessionId)
      const gusResponse = await callGusApi(sessionId, cleanNip)
      
      if (gusResponse) {
        console.log('[v0] GUS raw response:', gusResponse.substring(0, 1500))
        const gusData = parseGusResponse(gusResponse)
        
        if (gusData) {
          console.log('[v0] GUS data parsed:', gusData.name)
          return NextResponse.json(gusData)
        }
      }
    } else {
      console.log('[v0] GUS login failed')
    }

    // Źródło 2: Biała Lista VAT - Ministerstwo Finansów (backup - tylko imię i nazwisko dla JDG)
    console.log('[v0] Falling back to Biała Lista VAT...')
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
