import { describe, it, expect } from 'vitest'
import { getVatRate, isVatRateCode, ossPercent, ossRateCode } from '@/lib/invoicing/vat'
import { calcInvoice } from '@/lib/invoicing/calc'
import { buildFa3Xml, checkFa3Invoice, type Fa3Invoice, type Fa3Item } from '@/lib/invoicing/fa3-xml'
import { buildInvoice } from '@/lib/invoicing/invoice-service'
import {
  buildViuDo,
  ossCountryCode,
  ossRateType,
  quarterBounds,
  viuDoDeadline,
  type OssInvoiceRow,
} from '@/lib/invoicing/oss'
import { parseEcbCsv } from '@/lib/invoicing/ecb'
import { ksefDeadlineInfo } from '@/lib/ksef/offline-deadline'

describe('stawki OSS', () => {
  it('kod OSS: procent, grupa 5, opodatkowana', () => {
    expect(ossRateCode(19)).toBe('OSS 19')
    expect(ossRateCode(5.5)).toBe('OSS 5.5')
    expect(ossPercent('OSS 25.5')).toBe(25.5)
    expect(ossPercent('23')).toBeNull()
    expect(isVatRateCode('OSS 19')).toBe(true)
    expect(isVatRateCode('OSS 0')).toBe(false)
    const r = getVatRate('OSS 21')
    expect(r).toMatchObject({ code: 'OSS 21', percent: 21, group: '5', taxed: true, label: '21% OSS' })
  })

  it('liczenie faktury ze stawką kraju konsumenta', () => {
    const c = calcInvoice(
      [
        { quantity: 2, unit_price: 50, vat_rate: 'OSS 19' },
        { quantity: 1, unit_price: 100, vat_rate: 'OSS 7' },
      ],
      'net',
    )
    expect(c.breakdown.map(b => [b.rate, b.net, b.vat])).toEqual([
      ['OSS 19', 100, 19],
      ['OSS 7', 100, 7],
    ])
    expect(c.gross_total).toBe(226)
  })

  it('kraje: Grecja EL/GR, Polska nie jest krajem OSS, rodzaj stawki', () => {
    expect(ossCountryCode('gr')).toBe('EL')
    expect(ossCountryCode('PL')).toBeNull()
    expect(ossRateType('DE', 19)).toBe('standard')
    expect(ossRateType('DE', 7)).toBe('reduced')
  })
})

const base = {
  kind: 'VAT',
  number: 'FV/1/2026',
  issue_date: '2026-11-23',
  payment_method: 'transfer',
  currency: 'EUR',
  exchange_rate: 4.25,
  calc_from: 'net',
  seller: { nip: '5260250274', name: 'Sprzedawca', address: 'ul. A 1', postal_code: '00-001', city: 'Warszawa' },
  buyer_id_type: 'NONE',
  buyer_name: 'Hans Müller',
  buyer_address: 'Hauptstr. 1',
  buyer_postal_code: '10115',
  buyer_city: 'Berlin',
  buyer_country: 'DE',
  gross_total: 119,
  vat_breakdown: [{ rate: 'OSS 19', net: 100, vat: 19, gross: 119 }],
} as unknown as Fa3Invoice
const item = (rate: string, net: number, vat: number): Fa3Item =>
  ({
    name: 'Kurs online',
    unit: 'szt.',
    quantity: 1,
    unit_price: net,
    net,
    vat,
    gross: net + vat,
    vat_rate: rate,
    is_before: false,
  }) as unknown as Fa3Item

describe('FA(3) w procedurze OSS', () => {
  it('P_12_XII w wierszu, P_13_5/P_14_5 w podsumowaniu, bez P_12', () => {
    const xml = buildFa3Xml(base, [item('OSS 19', 100, 19)])
    expect(xml).toContain('<P_13_5>100.00</P_13_5><P_14_5>19.00</P_14_5>')
    expect(xml).toContain('<P_12_XII>19</P_12_XII>')
    expect(xml).not.toContain('<P_12>')
    expect(xml).not.toContain('P_14_5W')
    expect(checkFa3Invoice(base, [item('OSS 19', 100, 19)])).toEqual([])
  })
  it('stawka z ułamkiem i zakaz mieszania ze stawką krajową', () => {
    expect(buildFa3Xml(base, [item('OSS 5.5', 100, 5.5)])).toContain('<P_12_XII>5.5</P_12_XII>')
    expect(checkFa3Invoice(base, [item('OSS 19', 100, 19), item('23', 100, 23)]).join()).toContain(
      'tylko pozycje ze stawką OSS',
    )
  })
})

describe('zapis faktury OSS', () => {
  const input = {
    company_id: 'c1',
    issue_date: '2026-11-20',
    currency: 'EUR',
    exchange_rate: 4.25,
    buyer_id_type: 'NONE' as const,
    buyer_name: 'Jan',
    buyer_country: 'DE',
    oss_supply: 'goods',
    items: [{ name: 'Książka', quantity: 1, unit_price: 100, vat_rate: 'OSS 7' }],
  }
  it('kraj z pola Kraj nabywcy, rodzaj sprzedaży', () => {
    const r = buildInvoice(input, true)
    expect('row' in r && r.row.oss_country).toBe('DE')
    expect('row' in r && r.row.oss_supply).toBe('goods')
    expect('row' in r && r.row.vat_total).toBe(7)
  })
  it('błędy: kraj spoza UE / Polska, mieszane stawki', () => {
    const pl = buildInvoice({ ...input, buyer_country: 'PL' }, true)
    expect('errors' in pl && pl.errors.join()).toContain('kraj nabywcy musi być krajem UE')
    const mixed = buildInvoice(
      { ...input, items: [...input.items, { name: 'X', quantity: 1, unit_price: 10, vat_rate: '23' }] },
      true,
    )
    expect('errors' in mixed && mixed.errors.join()).toContain('tylko pozycje ze stawką OSS')
  })
  it('zwykła faktura nie ma oznaczenia OSS', () => {
    const r = buildInvoice(
      { ...input, buyer_country: 'PL', items: [{ name: 'X', quantity: 1, unit_price: 10, vat_rate: '23' }] },
      true,
    )
    expect('row' in r && r.row.oss_country).toBeNull()
  })
  it('faktura OSS nie ma terminu wysyłki do KSeF', () => {
    const row = { status: 'issued', kind: 'VAT', ksef_status: 'not_sent', issue_date: '2026-11-20' }
    expect(ksefDeadlineInfo(row, '2026-11-20')).not.toBeNull()
    expect(ksefDeadlineInfo({ ...row, oss_country: 'DE' }, '2026-11-20')).toBeNull()
  })
})

describe('VIU-DO', () => {
  const rows: OssInvoiceRow[] = [
    {
      id: '1',
      number: 'FV/1',
      kind: 'VAT',
      issue_date: '2026-10-05',
      sale_date: null,
      currency: 'EUR',
      oss_country: 'DE',
      oss_supply: 'services',
      vat_breakdown: [{ rate: 'OSS 19', net: 100, vat: 19 }],
    },
    {
      id: '2',
      number: 'FV/2',
      kind: 'VAT',
      issue_date: '2026-11-05',
      sale_date: null,
      currency: 'PLN',
      oss_country: 'DE',
      oss_supply: 'services',
      vat_breakdown: [{ rate: 'OSS 19', net: 425, vat: 80.75 }],
    },
    {
      id: '3',
      number: 'FV/3',
      kind: 'VAT',
      issue_date: '2026-11-06',
      sale_date: null,
      currency: 'EUR',
      oss_country: 'FR',
      oss_supply: 'goods',
      vat_breakdown: [
        { rate: 'OSS 5.5', net: 200, vat: 11 },
        { rate: 'OSS 20', net: 50, vat: 10 },
      ],
    },
    {
      id: '4',
      number: 'KOR/1',
      kind: 'KOR',
      issue_date: '2026-11-10',
      sale_date: null,
      currency: 'EUR',
      oss_country: 'DE',
      oss_supply: 'services',
      corrected_issue_date: '2026-08-01',
      vat_breakdown: [{ rate: 'OSS 19', net: -10, vat: -1.9 }],
    },
    {
      id: '5',
      number: 'FV/5',
      kind: 'VAT',
      issue_date: '2026-11-07',
      sale_date: null,
      currency: 'CZK',
      oss_country: 'CZ',
      oss_supply: 'services',
      vat_breakdown: [{ rate: 'OSS 21', net: 1000, vat: 210 }],
    },
  ]
  it('grupuje wg kraju, rodzaju i stawki; przelicza na EUR; korekty osobno', () => {
    const s = buildViuDo('2026-Q4', rows, { PLN: 4.25 })
    const de = s.lines.find(l => l.country === 'DE')!
    expect(de).toMatchObject({ supply: 'services', rate: 19, rateType: 'standard', net: 200, vat: 38, invoices: 2 })
    const fr = s.lines.filter(l => l.country === 'FR')
    expect(fr.map(l => [l.rate, l.rateType, l.net, l.vat])).toEqual([
      [20, 'standard', 50, 10],
      [5.5, 'reduced', 200, 11],
    ])
    expect(s.corrections).toEqual([
      { period: '2026-Q3', country: 'DE', countryName: 'Niemcy', vat: -1.9, invoices: ['KOR/1'] },
    ])
    expect(s.missingRates).toEqual(['CZK'])
    expect(s.totalVat).toBe(57.1)
    expect(s.lines[0].supply).toBe('services')
  })
  it('kwartał i termin', () => {
    expect(quarterBounds('2026-Q4')).toEqual({ from: '2026-10-01', to: '2026-12-31' })
    expect(viuDoDeadline('2026-Q4')).toBe('2027-01-31')
    expect(viuDoDeadline('2026-Q1')).toBe('2026-04-30')
  })
  it('kurs EBC z CSV: pierwszy dzień publikacji', () => {
    const csv =
      'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE\nEXR.D.PLN.EUR.SP00.A,D,PLN,EUR,SP00,A,2027-01-04,4.2201\nEXR.D.PLN.EUR.SP00.A,D,PLN,EUR,SP00,A,2027-01-05,4.2300'
    expect(parseEcbCsv(csv)).toEqual({ date: '2027-01-04', rate: 4.2201 })
    expect(parseEcbCsv('')).toBeNull()
  })
})
