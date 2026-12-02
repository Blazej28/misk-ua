import { describe, it, expect } from 'vitest'
import { bzpField, dedupeKey, documentLinks, htmlToText, parseBzpNotice, parseBzpResult, parsePlAmount, parseTedNotice, tedDate } from '@/lib/tenders/parse'
import { categoryForCpv, provinceFromNuts, provinceFromTeryt, worksKind } from '@/lib/tenders/catalog'
import { deadlineRange, safeSearch } from '@/lib/tenders/query'

const NOTICE_HTML = `<html><head><style>body {}</style></head><body><header hidden><table><tr><td>Ogłoszenie nr 2026/BZP 00566377 z dnia 2026-11-30</td></tr></table></header><main>
<h3 class="mb-0">1.5.4.) Województwo: <span class="normal">zachodniopomorskie</span></h3>
<h2>SEKCJA III – UDOSTĘPNIANIE DOKUMENTÓW ZAMÓWIENIA I KOMUNIKACJA</h2>
<h3 class="mb-0">3.1.) Adres strony internetowej prowadzonego postępowania</h3><p>https://platformazakupowa.pl/pn/gminawalcz</p>
<h3 class="mb-0">3.2.) Zamawiający zastrzega dostęp do dokumentów zamówienia: <span>Nie</span></h3>
<h3>4.2.2.) Krótki opis przedmiotu zamówienia</h3><p>Budowa boiska &quot;Orlik&quot; wraz z zapleczem. SWZ: https://bip.gminawalcz.pl/pliki/SWZ%20Orlik.pdf</p>
<h3>4.2.6.) Główny kod CPV: 45000000-7 - Roboty budowlane</h3>
<h3>6.4.) Zamawiający wymaga wadium: Tak</h3>
<h3>6.4.1) Informacje dotyczące wadium: </h3><p>1. Wykonawca jest zobowiązany wnieść wadium w wysokości 30 000,00 zł (słownie: trzydzieści tysięcy)</p>
<h2>SEKCJA VIII – PROCEDURA</h2>
<h3>8.1.) Termin składania ofert: 2026-12-15 08:00</h3>
<h3>8.2.) Miejsce składania ofert: https://platformazakupowa.pl/pn/gminawalcz</h3>
<h3>8.3.) Termin otwarcia ofert: 2026-12-15 08:30</h3></main></body></html>`

const notice = {
  orderType: 'Works',
  noticeType: 'ContractNotice',
  noticeNumber: '2026/BZP 00566377/01',
  bzpNumber: '2026/BZP 00566377',
  isTenderAmountBelowEU: true,
  publicationDate: '2026-11-30T07:54:51.097923Z',
  orderObject: 'Budowa kompleksu sportowego Orlik 2025 w miejscowości Szwecja',
  cpvCode: '45000000-7 (Roboty budowlane),71220000-6 (Usługi projektowania architektonicznego),45111300-1 (Roboty rozbiórkowe)',
  submittingOffersDate: '2026-12-15T07:00:00Z',
  organizationName: 'Gmina Wałcz',
  organizationCity: 'Wałcz',
  organizationProvince: 'PL32',
  organizationNationalId: '7651602689',
  tenderId: 'ocds-148610-a59df62d-6976-4809-865b-ca7a4ce5cfe1',
  htmlBody: NOTICE_HTML,
  objectId: 'abc-123',
}

describe('BZP: ogłoszenie o zamówieniu', () => {
  it('wyciąga pola ogłoszenia', () => {
    const r = parseBzpNotice(notice)!
    expect(r.source_id).toBe('2026/BZP 00566377')
    expect(r.order_type).toBe('works')
    expect(r.cpv_main).toBe('45000000-7')
    expect(r.cpv_codes).toEqual(['45000000', '71220000', '45111300'])
    expect(r.category).toBe('budowlane')
    expect(r.buyer_province).toBe('zachodniopomorskie')
    expect(r.deadline_at).toBe('2026-12-15T07:00:00Z')
    expect(r.published_at).toBe('2026-11-30T07:54:51.097923Z')
    expect(r.procedure_url).toBe('https://platformazakupowa.pl/pn/gminawalcz')
    expect(r.submission_url).toBe('https://platformazakupowa.pl/pn/gminawalcz')
    expect(r.wadium_amount).toBe(30000)
    expect(r.description).toContain('Budowa boiska "Orlik"')
    expect(r.documents).toEqual([{ name: 'SWZ Orlik.pdf', url: 'https://bip.gminawalcz.pl/pliki/SWZ%20Orlik.pdf' }])
    expect(r.notice_url).toBe('https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/abc-123')
  })
  it('bez linku w ogłoszeniu: strona postępowania na platformie e-Zamówień', () => {
    const r = parseBzpNotice({ ...notice, htmlBody: '<p>brak</p>' })!
    expect(r.procedure_url).toBe('https://ezamowienia.gov.pl/mp-client/search/list/ocds-148610-a59df62d-6976-4809-865b-ca7a4ce5cfe1')
  })
  it('pomija ogłoszenie bez numeru albo tytułu', () => {
    expect(parseBzpNotice({ ...notice, bzpNumber: null, noticeNumber: null })).toBeNull()
    expect(parseBzpNotice({ ...notice, orderObject: '  ' })).toBeNull()
  })
  it('7 cyfr ułamka sekundy przycina do 6', () => {
    expect(parseBzpNotice({ ...notice, publicationDate: '2026-12-01T00:46:17.8839746Z' })!.published_at).toBe('2026-12-01T00:46:17.883974Z')
  })
})

describe('BZP: wynik postępowania', () => {
  it('kto wygrał i za ile', () => {
    const html = `<h2>SEKCJA VI OFERTY</h2><h3>6.1.) Liczba otrzymanych ofert lub wniosków: 4</h3><h3>6.1.1.) Liczba otrzymanych ofert wariantowych: 0</h3>
<h3>6.2.) Cena lub koszt oferty z najniższą ceną lub kosztem: 798994,69 PLN</h3><h3>6.3.) Cena lub koszt oferty z najwyższą ceną lub kosztem: 1556189,73 PLN</h3>
<h3>6.4.) Cena lub koszt oferty wykonawcy, któremu udzielono zamówienia: 798994,69 PLN</h3><h3>8.2.) Wartość umowy/umowy ramowej: 798994,69 PLN</h3>`
    const r = parseBzpResult({
      ...notice,
      noticeType: 'TenderResultNotice',
      procedureResult: 'zawarcieUmowy',
      contractors: [{ contractorName: 'Firma Remontowo – Budowlana „MAT–BUD”' }],
      htmlBody: html,
    })!
    expect(r.result_status).toBe('Umowa zawarta')
    expect(r.result_winner).toBe('Firma Remontowo – Budowlana „MAT–BUD”')
    expect(r.result_price).toBe(798994.69)
    expect(r.result_offers).toBe(4)
    expect(r.result_min_price).toBe(798994.69)
    expect(r.result_max_price).toBe(1556189.73)
  })
})

describe('TED', () => {
  const ted = {
    'publication-number': '757075-2026',
    'notice-title': { pol: 'Polska – Roboty budowlane – Budowa dwóch budynków mieszkalnych w Zabrzu' },
    'title-proc': { pol: 'Budowa dwóch budynków mieszkalnych w Zabrzu' },
    'buyer-name': { pol: ['Zabrzańskie TBS'] },
    'buyer-city': { mul: ['Chorzów'] },
    'deadline-receipt-tender-date-lot': ['2026-12-30+01:00', '2026-12-04+01:00'],
    'classification-cpv': ['45211000', '45000000', '45211000'],
    'place-of-performance': ['PL22A', 'POL'],
    'contract-nature': ['works', 'works'],
    'publication-date': '2026-11-25+01:00',
    'procedure-identifier': 'efbc4026',
    'document-url-lot': ['https://tbs.ezamawiajacy.pl'],
    'estimated-value-lot': ['1000000', '500000'],
    'estimated-value-cur-lot': ['PLN'],
    links: { pdf: { POL: 'https://ted.europa.eu/pl/notice/757075-2026/pdf' }, html: { POL: 'https://ted.europa.eu/pl/notice/-/detail/757075-2026' } },
  }
  it('zamienia ogłoszenie TED na wiersz', () => {
    const r = parseTedNotice(ted)!
    expect(r.title).toBe('Budowa dwóch budynków mieszkalnych w Zabrzu')
    expect(r.buyer_name).toBe('Zabrzańskie TBS')
    expect(r.buyer_city).toBe('Chorzów')
    expect(r.buyer_province).toBe('śląskie')
    expect(r.cpv_codes).toEqual(['45211000', '45000000'])
    expect(r.category).toBe('budowlane')
    expect(r.order_type).toBe('works')
    expect(r.deadline_at).toBe('2026-12-04T22:59:59.000Z')
    expect(r.value_amount).toBe(1500000)
    expect(r.value_currency).toBe('PLN')
    expect(r.procedure_url).toBe('https://tbs.ezamawiajacy.pl')
    expect(r.notice_pdf_url).toBe('https://ted.europa.eu/pl/notice/757075-2026/pdf')
  })
  it('tytuł z nagłówka ogłoszenia, gdy brak title-proc', () => {
    const { ['title-proc']: _omit, ...rest } = ted
    expect(parseTedNotice(rest)!.title).toBe('Budowa dwóch budynków mieszkalnych w Zabrzu')
  })
  it('data z godziną', () => {
    expect(tedDate('2026-12-30+01:00', '10:00:00+01:00')).toBe('2026-12-30T09:00:00.000Z')
  })
})

describe('pomocnicze', () => {
  it('kwoty po polsku', () => {
    expect(parsePlAmount('1 234 567,89')).toBe(1234567.89)
    expect(parsePlAmount('30 000')).toBe(30000)
    expect(parsePlAmount('30.000')).toBe(30000)
    expect(parsePlAmount('abc')).toBeNull()
  })
  it('pole ogłoszenia kończy się na następnym punkcie', () => {
    const t = htmlToText('<h3>8.2.) Miejsce składania ofert: https://a.pl/x</h3><h3>8.3.) Termin otwarcia ofert: 2026</h3>')
    expect(bzpField(t, 'Miejsce składania ofert')).toBe('https://a.pl/x')
  })
  it('linki do plików', () => {
    expect(documentLinks('zob. https://x.pl/a.docx, oraz https://x.pl/strona i https://x.pl/z.zip.').map(d => d.url)).toEqual(['https://x.pl/a.docx', 'https://x.pl/z.zip'])
  })
  it('kategorie, województwa, rodzaj robót', () => {
    expect(categoryForCpv('71320000')).toBe('projekty')
    expect(categoryForCpv('33100000')).toBe('medyczne')
    expect(categoryForCpv(null)).toBe('inne')
    expect(provinceFromTeryt('PL14')).toBe('mazowieckie')
    expect(provinceFromTeryt('PL24')).toBe('śląskie')
    expect(provinceFromNuts('PL911')).toBe('mazowieckie')
    expect(worksKind('45233222-1')).toBe('Drogi, rurociągi, sieci')
  })
  it('klucz dubli ignoruje wielkość liter, polskie znaki i interpunkcję', () => {
    expect(dedupeKey('Budowa „Orlika” w Łodzi')).toBe(dedupeKey('BUDOWA ORLIKA W LODZI'))
  })
  it('wyszukiwanie bez znaków psujących filtr', () => {
    expect(safeSearch('dach, (blacha)*')).toBe('dach blacha')
  })
  it('zakresy terminu', () => {
    const now = Date.parse('2026-12-02T00:00:00Z')
    expect(deadlineRange('7', now)).toEqual({ from: '2026-12-02T00:00:00.000Z', to: '2026-12-09T00:00:00.000Z' })
    expect(deadlineRange('later', now).to).toBeNull()
  })
})

describe('pliki przetargu: tylko publiczne adresy', () => {
  it('odrzuca adresy wewnętrzne', async () => {
    const { isPublicUrl } = await import('@/lib/tenders/files')
    expect(isPublicUrl('https://bip.gmina.pl/swz.pdf')).toBe(true)
    expect(isPublicUrl('http://127.0.0.1/a.pdf')).toBe(false)
    expect(isPublicUrl('http://localhost/a.pdf')).toBe(false)
    expect(isPublicUrl('http://[::1]/a.pdf')).toBe(false)
    expect(isPublicUrl('https://user:pw@x.pl/a.pdf')).toBe(false)
    expect(isPublicUrl('https://x.pl:8080/a.pdf')).toBe(false)
    expect(isPublicUrl('file:///etc/passwd')).toBe(false)
    expect(isPublicUrl('http://metadata.internal/a')).toBe(false)
  })
})
