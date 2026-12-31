import { describe, expect, it } from 'vitest'
import { assetsInYear, buildJpkStKr, JPK_ST_KR_NS, type JpkStAsset } from '@/lib/gl/jpk-st-kr'
import { jpkDeadline } from '@/lib/gl/jpk-deadline'

const settings = {
  tax_office_code: '1471',
  voivodeship: 'mazowieckie',
  county: 'Warszawa',
  commune: 'Warszawa',
  street: 'Prosta',
  house_no: '1',
  flat_no: '',
  city: 'Warszawa',
  postal_code: '00-001',
}
const subject = { nip: '5260250274', name: 'Test sp. z o.o.', regon: '012345678' }
const asset = (p: Partial<JpkStAsset>): JpkStAsset => ({
  id: 'a',
  kind: 'st',
  name: 'Koparka',
  initial_value: 120000,
  commissioning_date: '2026-01-10',
  method: 'linear',
  rate: 20,
  inventory_number: 'ST/1',
  document_number: 'OT/1/2026',
  kst: '583',
  ...p,
})

const tag = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, 'g'))].map(m => m[1])

describe('JPK_ST_KR', () => {
  it('nagłówek, podmiot i pola składnika w kolejności schematu', () => {
    const out = buildJpkStKr({
      subject,
      settings,
      year: 2026,
      assets: [asset({})],
      now: new Date('2027-03-01T10:00:00Z'),
    })
    const x = out.xml
    expect(x).toContain(`<JPK xmlns="${JPK_ST_KR_NS}"`)
    expect(x).toContain('<KodFormularza kodSystemowy="JPK_ST_KR (1)" wersjaSchemy="1-0">JPK_ST</KodFormularza>')
    expect(x).toContain(
      '<RokDataOd>2026-01-01</RokDataOd><RokDataDo>2026-12-31</RokDataDo><DomyslnyKodWaluty>PLN</DomyslnyKodWaluty><KodUrzedu>1471</KodUrzedu>',
    )
    const order = [
      'E_1',
      'E_2',
      'E_4',
      'E_5',
      'E_6',
      'E_7',
      'E_8',
      'E_9_1',
      'E_10A',
      'E_10B',
      'E_12',
      'E_17',
      'E_19',
      'E_20',
      'E_21',
      'E_25A',
      'E_25B',
      'E_26',
      'E_27',
      'E_32',
    ]
    const pos = order.map(n => x.indexOf(`<${n}>`))
    expect(pos.every(p => p > 0)).toBe(true)
    expect([...pos].sort((a, b) => a - b)).toEqual(pos)
    // 11 miesięcy po 2000 zł
    expect(tag(x, 'E_19')).toEqual(['22000.00'])
    expect(tag(x, 'E_26')).toEqual(['22000.00'])
    expect(tag(x, 'E_10B')).toEqual(['24000.00'])
    expect(tag(x, 'E_6')).toEqual(['F'])
    expect(out.warnings).toEqual([])
  })

  it('WNiP ma E_3, plan bilansowy inny niż podatkowy, wykreślenie ze sprzedaży', () => {
    const out = buildJpkStKr({
      subject,
      settings,
      year: 2026,
      assets: [
        asset({
          kind: 'wnip',
          method: 'linear',
          rate: 50,
          book_method: 'linear',
          book_rate: 20,
          liquidation_date: '2026-06-30',
          disposal_type: 'S',
          disposal_document: 'FV/1/2026',
        }),
      ],
    })
    const x = out.xml
    expect(x).toContain('<E_3>2026-01-10</E_3>')
    expect(x).not.toContain('<E_2>')
    expect(tag(x, 'E_25A')).toEqual(['20'])
    expect(tag(x, 'E_19')).toEqual(['25000.00'])
    expect(tag(x, 'E_26')).toEqual(['10000.00'])
    expect(x).toContain('<E_28>2026-06-30</E_28><E_29>S</E_29><E_30>FV/1/2026</E_30><E_32>2</E_32>')
  })

  it('pomija wyposażenie i składniki wykreślone przed rokiem; ostrzega o brakach', () => {
    const list = [
      asset({ id: '1' }),
      asset({ id: '2', kind: 'wyp' }),
      asset({ id: '3', liquidation_date: '2025-05-01' }),
      asset({ id: '4', commissioning_date: '2027-02-01' }),
    ]
    expect(assetsInYear(list, '2026-01-01', '2026-12-31').map(a => a.id)).toEqual(['1'])
    const out = buildJpkStKr({
      subject,
      settings,
      year: 2026,
      assets: [asset({ inventory_number: null, document_number: null, liquidation_date: '2026-03-01' })],
    })
    expect(out.warnings.length).toBe(3)
    expect(tag(out.xml, 'E_1')).toEqual(['ST/1'])
    expect(tag(out.xml, 'E_6')).toEqual(['I'])
  })

  it('samochód ponad limit: E_18 z częścią NKUP', () => {
    const out = buildJpkStKr({
      subject,
      settings,
      year: 2026,
      assets: [asset({ initial_value: 300000, cost_limit: 150000 })],
    })
    expect(tag(out.xml, 'E_18')).toEqual(['27500.00'])
  })

  it('termin: koniec 7. miesiąca po roku', () => {
    const d = jpkDeadline(2026, null, new Date('2027-07-01T00:00:00Z'))
    expect(d.due).toBe('2027-07-31')
    expect(d.days).toBe(30)
    expect(jpkDeadline(2026, '2026-09-30').due).toBe('2027-04-30')
  })
})
