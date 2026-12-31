import { describe, expect, it } from 'vitest'
import { assetCandidates, kindForValue, type CandidateInvoice } from '@/lib/assets/candidates'

const row = (no: number, name: string, unit: string, qty: number, net: number) =>
  `<FaWiersz><NrWierszaFa>${no}</NrWierszaFa><P_7>${name}</P_7><P_8A>${unit}</P_8A><P_8B>${qty}</P_8B><P_11>${net}</P_11><P_12>23</P_12></FaWiersz>`
const xml = (...rows: string[]) => `<Faktura><Fa>${rows.join('')}</Fa></Faktura>`
const inv = (over: Partial<CandidateInvoice>): CandidateInvoice => ({
  id: 'i1',
  invoice_number: 'FV/1',
  ksef_number: null,
  issue_date: '2026-03-10',
  booking_date: null,
  seller_name: 'Sklep',
  net_amount: 0,
  vat_amount: 0,
  vat_deduction: '100',
  kpir_category: 'other_expenses',
  ...over,
})

describe('kindForValue', () => {
  it('progi 1 500 / 10 000 zł', () => {
    expect(kindForValue(1500)).toBeNull()
    expect(kindForValue(1500.01)).toBe('wyp')
    expect(kindForValue(10000)).toBe('wyp')
    expect(kindForValue(10000.01)).toBe('st')
  })
})

describe('assetCandidates', () => {
  it('pozycje ponad próg za sztukę, bez usług i drobnicy', () => {
    const c = assetCandidates(
      [
        inv({
          xml_content: xml(
            row(1, 'Laptop Dell', 'szt', 2, 8000),
            row(2, 'Myszka', 'szt', 1, 80),
            row(3, 'Najem lokalu', 'szt', 1, 3000),
            row(4, 'Koparka', 'szt', 1, 120000),
            row(5, 'Montaż', 'godz', 10, 2000),
          ),
        }),
      ],
      new Set(),
    )
    expect(c.map(x => [x.line_no, x.kind, x.value])).toEqual([
      ['1', 'wyp', 8000],
      ['4', 'st', 120000],
    ])
    expect(c[0].name).toBe('Laptop Dell (2 szt.)')
  })

  it('nieodliczony VAT wchodzi do wartości', () => {
    const c = assetCandidates(
      [inv({ vat_deduction: '0', xml_content: xml(row(1, 'Biurko', 'szt', 1, 1300)) })],
      new Set(),
    )
    expect(c[0]).toMatchObject({ kind: 'wyp', value: 1599 })
  })

  it('pomija towary, przyjęte i pominięte pozycje', () => {
    const x = xml(row(1, 'Szafa', 'szt', 1, 3000), row(2, 'Regał', 'szt', 1, 2500))
    expect(assetCandidates([inv({ kpir_category: 'goods', xml_content: x })], new Set())).toHaveLength(0)
    expect(assetCandidates([inv({ xml_content: x })], new Set(['i1:1'])).map(c => c.line_no)).toEqual(['2'])
    expect(assetCandidates([inv({ xml_content: x })], new Set(['i1:'])).length).toBe(0)
  })

  it('faktura „Środek trwały” bez XML trafia w całości', () => {
    const c = assetCandidates([inv({ kpir_category: 'fixed_asset', net_amount: 50000, vat_amount: 11500 })], new Set())
    expect(c).toEqual([expect.objectContaining({ line_no: '', kind: 'st', value: 50000 })])
  })
})
