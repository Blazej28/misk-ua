import { describe, it, expect } from 'vitest'
import { applyHardRules, normalizeText } from '@/lib/intent-matcher'
import { isInvoiceRequest } from '@/lib/si-msk/invoice-request'
import { readingFromRequest, dueDaysFrom } from '@/lib/si-msk/invoice-draft-core'
import { formatInvoiceDrafts } from '@/lib/si-msk/invoice-draft'
import { projectNamedIn, type DraftSummary } from '@/lib/invoicing/protocol-core'

const KDM = `Proszę o wystawienie faktury:
1. GRUPA KDM sp. z o.o. ul. Połczyńskiej 53, 01-336 Warszawa, NIP: 9522045621
2. Kwota – 190 251,74 zł netto
3. Stawka VAT - 23%
4. Tytuł – Wykonanie prac zgodnie z umową 006/KDM/PF/61085 SOR GDYNIA oraz protokołu odbioru numer 1 z dnia 24.11.2026. Numer inwestycji: SOR GDYNIA 61085.
5. Termin płatności - 21 dni od dziś
6. Data wystawienia – dzisiaj
7. Data sprzedaży – 24.11.2026

Dla fachowcy sp zok`

describe('prośba o wystawienie faktury idzie do MiSKi, nie do reguł podatkowych', () => {
  it('wiadomość z WhatsAppa (GRUPA KDM) to prośba o fakturę', () => {
    expect(isInvoiceRequest(normalizeText(KDM))).toBe(true)
  })
  it('słowo „VAT” w prośbie nie uruchamia odpowiedzi o zaległym VAT', () => {
    expect(applyHardRules(normalizeText(KDM))).toBeNull()
  })
  it.each([
    'wystaw fakturę dla Budimex na 5000 zł netto',
    'Zrób fakturę dla ABC sp. z o.o. 1200 zł',
    'potrzebuję faktury dla Kowalski 300 zł',
    'faktura dla GRUPA KDM 10 000 netto',
  ])('%s → prośba', msg => expect(isInvoiceRequest(normalizeText(msg))).toBe(true))
  it.each([
    'ile faktur wystawiłem w październiku',
    'czy wystawiłem fakturę dla KDM',
    'VAT',
    'ile mam VAT do zapłaty',
    'jakie mam przychody',
  ])('%s → nie prośba', msg => expect(isInvoiceRequest(normalizeText(msg))).toBe(false))
  it('pytania o VAT dalej trafiają do reguły VAT', () => {
    expect(applyHardRules(normalizeText('ile mam VAT do zapłaty'))).toBe('vat_amount_query')
  })
})

describe('dane z prośby → szkic faktury', () => {
  it('kwota netto, VAT, nabywca i data sprzedaży', () => {
    const r = readingFromRequest(
      {
        nabywca_nazwa: 'GRUPA KDM sp. z o.o.',
        nabywca_nip: '952-204-56-21',
        nabywca_adres: 'ul. Połczyńskiej 53, 01-336 Warszawa',
        pozycje: [{ nazwa: 'Wykonanie prac zgodnie z umową 006/KDM/PF/61085 SOR GDYNIA', wartosc_netto: 190251.74 }],
        stawka_vat: 23,
        termin_dni: 21,
        data_sprzedazy: '2026-11-24',
      },
      '1234567890',
    )
    expect(r.buyer_nip).toBe('9522045621')
    expect(r.items).toEqual([
      {
        name: 'Wykonanie prac zgodnie z umową 006/KDM/PF/61085 SOR GDYNIA',
        unit: 'kpl',
        quantity: 1,
        unit_price: 190251.74,
        net: 190251.74,
      },
    ])
    expect(r.vat_rate).toBe(23)
    expect(r.period_to).toBe('2026-11-24')
    expect(dueDaysFrom({ termin_dni: 21 })).toBe(21)
    expect(dueDaysFrom({ termin_dni: 999 })).toBeNull()
  })
})

describe('kilka szkiców z jednej wiadomości', () => {
  const summary = (net: number, rate: number, name: string, project: string | null): DraftSummary => ({
    invoiceId: name,
    companyName: 'DOPIESZCZANIE WNĘTRZ',
    buyerName: 'FACHOWCY SP. Z O.O.',
    buyerNip: '6040226558',
    items: [{ name, unit: 'kpl', quantity: 1, unit_price: net, net, vat_rate: String(rate) }],
    net,
    vat: Math.round(net * rate) / 100,
    gross: Math.round(net * (100 + rate)) / 100,
    currency: 'PLN',
    saleDate: '2026-11-30',
    dueDate: '2027-01-09',
    dueDays: 40,
    splitPayment: true,
    projectName: project,
    projectHow: null,
    projectOptions: [],
    nextNumber: null,
    warnings: [],
    link: `https://mojasuperksiegowa.pl/invoices/sales/${name}`,
  })
  it('podsumowanie wymienia każdy szkic z linkiem, stawką VAT i sumą', () => {
    const t = formatInvoiceDrafts(
      [summary(28160.87, 8, 'HOSSA', null), summary(25612, 23, 'Szpital SOR', 'SOR Gdynia')],
      'app',
    )
    expect(t).toContain('2 чернетки рахунків')
    expect(t).toContain('ПДВ 8%')
    expect(t).toContain('ПДВ 23%')
    expect(t).toContain('/invoices/sales/HOSSA')
    expect(t).toContain('/invoices/sales/Szpital SOR')
    expect(t).toContain('проєкт: SOR Gdynia')
    expect(t).toContain('без проєкту')
    expect(t).toMatch(/брутто 61\s?916,50/)
  })
  it('projekt tylko, gdy jego nazwa jest w opisie pozycji', () => {
    const projects = [{ name: 'Leśna' }, { name: 'BUDROS CHYCHŁY' }, { name: 'Bastion Lew' }]
    expect(projectNamedIn(projects, 'Wykonanie zabudowy poddasza na inwestycji HOSSA Chwarzno Wiczlino')).toBeNull()
    expect(projectNamedIn(projects, 'Układanie płytek na inwestycji ALMAR Dewelopment - Bastion Lew')?.name).toBe(
      'Bastion Lew',
    )
    expect(projectNamedIn(projects, 'Prace przy ul. Leśnej')).toBeNull()
  })
})
