import { describe, expect, it } from 'vitest'
import {
  cleanItem,
  cleanWriterDefaults,
  missingForSubmit,
  parseAmount,
  protocolNet,
  readingFromSiteProtocol,
  siteProtocolFieldsFromBody,
  siteProtocolNumber,
  writerCanEdit,
  type SiteProtocol,
} from '@/lib/invoicing/site-protocols'
import { isPublicApi } from '@/lib/auth/api-access'

describe('protokół odbioru robót od protokolanta', () => {
  it('liczy pozycje jak na wzorze (kpl 1 × 20 000, 1990 m2 × 15)', () => {
    const a = cleanItem({
      name: 'przygotowanie mieszkań do malowania',
      unit: 'kpl',
      quantity: '1',
      unit_price: '20 000',
    })!
    const b = cleanItem({ name: 'malowanie mieszkań na gotowo', unit: 'm2', quantity: '1990', unit_price: '15' })!
    expect(a.net).toBe(20000)
    expect(b.net).toBe(29850)
    expect(protocolNet([a, b])).toBe(49850)
  })

  it('stawka z wartości, gdy podano tylko wartość; puste i ujemne odrzuca', () => {
    expect(cleanItem({ name: 'x', quantity: 2, net: '100' })).toMatchObject({ unit_price: 50, net: 100, unit: 'kpl' })
    expect(cleanItem({ name: '  ', unit_price: 5 })).toBeNull()
    expect(cleanItem({ name: 'x', unit_price: -5 })).toBeNull()
    expect(parseAmount('1 990,50 грн')).toBe(1990.5)
  })

  it('pola z formularza: daty, okres, suma netto', () => {
    const f = siteProtocolFieldsFromBody({
      protocol_date: '2026-11-26',
      period_from: '2026-11-03',
      period_to: '2026-11-26',
      items: [{ name: 'a', quantity: 2, unit_price: 10 }],
    })
    expect(f).toMatchObject({ net_total: 20, period_from: '2026-11-03' })
    expect(siteProtocolFieldsFromBody({ period_from: '2026-12-01', period_to: '2026-11-01' })).toHaveProperty('error')
    expect(siteProtocolFieldsFromBody({ protocol_date: '' })).toHaveProperty('error')
  })

  it('wysyłka wymaga zleceniodawcy i wartości prac', () => {
    expect(missingForSubmit({ items: [], client_name: 'Przykład', protocol_date: '2026-11-26' })).toMatch(/pracę/)
    expect(
      missingForSubmit({
        items: [{ name: 'a', unit: 'm2', quantity: 1, unit_price: 1, net: 1 }],
        client_name: null,
        protocol_date: '2026-11-26',
      }),
    ).toMatch(/zleceniodawcę/)
    expect(
      missingForSubmit({
        items: [{ name: 'a', unit: 'm2', quantity: 1, unit_price: 1, net: 1 }],
        client_name: 'T',
        protocol_date: '2026-11-26',
      }),
    ).toBeNull()
  })

  it('zatwierdzony protokół jest zamknięty dla protokolanta', () => {
    expect(writerCanEdit('approved')).toBe(false)
    expect(writerCanEdit('rejected')).toBe(true)
    expect(siteProtocolNumber(3, 2026)).toBe('PR/3/2026')
  })

  it('odczyt do szkicu faktury: nabywca to zleceniodawca', () => {
    const p = {
      client_name: 'Przykład Usługi Budowlane Jan Kowalski',
      client_nip: '771-260-07-40',
      client_address: null,
      contract_number: '12/2026',
      site: 'OSIEDLE SŁONECZNE',
      protocol_date: '2026-11-26',
      period_from: '2026-11-03',
      period_to: '2026-11-26',
      items: [
        { name: 'a', unit: 'kpl', quantity: 1, unit_price: 20000, net: 20000 },
        { name: 'b', unit: 'm2', quantity: 1, unit_price: 0, net: 0 },
      ],
      net_total: 20000,
    } as unknown as SiteProtocol
    const r = readingFromSiteProtocol(p)
    expect(r.buyer_nip).toBe('7712600740')
    expect(r.items).toHaveLength(1)
    expect(r.confidence).toBe(1)
    expect(r.site).toBe('OSIEDLE SŁONECZNE')
  })

  it('podpowiedzi protokolanta: tylko znane pola', () => {
    expect(cleanWriterDefaults({ client_name: ' Przykład ', hack: 'x', site: '' })).toEqual({ client_name: 'Przykład' })
  })

  it('bez logowania: tylko załącznik do faktury z linku i podgląd zaproszenia', () => {
    expect(isPublicApi('GET', '/api/public/invoices/abcdefabcdefabcdef/attachments/1')).toBe(true)
    expect(isPublicApi('GET', '/api/protokolant/zaproszenie/tok')).toBe(true)
    expect(isPublicApi('POST', '/api/protokolant/zaproszenie/tok')).toBe(false)
    expect(isPublicApi('GET', '/api/protokolant')).toBe(false)
    expect(isPublicApi('GET', '/api/protokolant/protocols/1/invoice')).toBe(false)
  })
})
