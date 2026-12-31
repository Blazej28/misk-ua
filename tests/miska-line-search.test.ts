import { describe, expect, it } from 'vitest'
import {
  describeLines,
  findLines,
  isLineQuestion,
  lineMatches,
  prefilterPattern,
  type LineInvoice,
} from '@/lib/si-msk/line-search-core'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { buildSystemPrompt } from '@/lib/si-msk/scope'

const wiersz = (no: number, name: string, qty: string, unitNet: string, net: string, before = false) =>
  `<FaWiersz><NrWierszaFa>${no}</NrWierszaFa><P_7>${name}</P_7><P_8A>szt</P_8A><P_8B>${qty}</P_8B><P_9A>${unitNet}</P_9A><P_11>${net}</P_11><P_12>23</P_12>${before ? '<StanPrzed>1</StanPrzed>' : ''}</FaWiersz>`
const xml = (rows: string) =>
  `<?xml version="1.0"?><Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Fa><KodWaluty>PLN</KodWaluty>${rows}</Fa></Faktura>`

const inv = (p: Partial<LineInvoice> & { xml: string }): LineInvoice => ({
  id: Math.random().toString(36).slice(2),
  invoice_number: 'FS/1',
  seller_name: 'BAT Sp. z o.o.',
  issue_date: '2026-11-16',
  currency: 'UAH',
  project_id: null,
  lines: parseFaXml(p.xml).lines,
  ...p,
})

describe('dopasowanie frazy', () => {
  it('bez wielkości liter, polskich znaków i spacji', () => {
    expect(lineMatches('rigips', 'TM wkręt 3.5x 25 1000szt Rigips')).toBe(true)
    expect(lineMatches('plyta gk', 'Płyta G-K 12,5 mm')).toBe(true)
    expect(lineMatches('rigips', 'Taśma TT 30m GK')).toBe(false)
  })
  it('wzorzec do bazy dopuszcza polskie znaki i separatory', () => {
    expect(prefilterPattern('rigips')).toBe('%rigip_%')
    expect(prefilterPattern('płyta GK')).toBe('%p_yt_%gk%')
  })
})

describe('pozycje faktur', () => {
  const invoices = [
    inv({
      xml: xml(
        wiersz(1, 'Taśma spoinowa papier 75 m Rigips', '5.0000', '17.31', '86.55') +
          wiersz(2, 'Gładź', '1', '10', '10'),
      ),
    }),
    inv({
      invoice_number: 'FS/2',
      project_id: 'p1',
      xml: xml(
        wiersz(86, 'TM wkręt 3.5x 25   1000szt Rigips', '2.0000', '35.38', '70.76') +
          wiersz(87, 'TM wkręt 3.5x 45 500szt RIGIPS', '2', '26.31', '52.62'),
      ),
    }),
    // Korekta bez zmiany pozycji z rigipsem: przed i po się znoszą
    inv({
      invoice_number: 'KWFS/6',
      issue_date: '2026-11-19',
      xml: xml(
        wiersz(13, 'Taśma spoinowa papier 75 m Rigips', '5', '17.31', '86.55', true) +
          wiersz(13, 'Taśma spoinowa papier 75 m Rigips', '5', '17.31', '86.55'),
      ),
    }),
  ]

  it('liczy pozycje, ilości, netto i brutto; korekta bez zmian nic nie dodaje', () => {
    const found = findLines(invoices, 'rigips')
    expect(found).toHaveLength(5)
    const text = describeLines(
      found,
      { query: 'rigips', from: '2020-01-01', to: '2026-11-25' },
      { invoices: 10, withoutContent: 0 },
      new Map([['p1', 'Budowa A']]),
    )
    expect(text).toContain('Wynik: 4 pozycji na 3 fakturach, netto 209,93 грн, brutto 258,21 грн')
    expect(text).toContain('Ilość razem: 9 szt')
    expect(text).toContain('Budowa A: 2 poz.')
    expect(text).toContain('stan przed korektą')
    expect(text).toContain('wszystkich 10 faktur')
  })

  it('projekt z podziału faktury na pozycje', () => {
    const split = inv({
      project_id: null,
      lineProjects: new Map([[1, 'p2']]),
      xml: xml(wiersz(1, 'Rigips', '1', '10', '10')),
    })
    expect(findLines([split], 'rigips')[0].project_id).toBe('p2')
  })

  it('ostrzega, gdy części faktur brak treści', () => {
    const text = describeLines(
      [],
      { query: 'rigips', from: '2026-01-01', to: '2026-12-31' },
      { invoices: 100, withoutContent: 96 },
      new Map(),
    )
    expect(text).toContain('przeszukano treść 4 z 100 faktur')
    expect(text).toContain('brak pozycji')
  })
})

describe('kierowanie pytań', () => {
  it('rozpoznaje pytania o pozycje', () => {
    expect(isLineQuestion('miska policz wszystkie pozycje z faktur zawierajace słowo rigips')).toBe(true)
    expect(isLineQuestion('ile kupiliśmy płyt gk w 2026')).toBe(true)
    expect(isLineQuestion('jaki mam VAT do zapłaty')).toBe(false)
  })
  it('prompt opisuje narzędzie pozycje_faktur', () => {
    const p = buildSystemPrompt({
      companyName: 'Firma',
      role: 'owner',
      isSuperAdmin: false,
      sections: ['costs'],
      dataBlock: '',
      today: '25 listopada 2026',
      purchaseTool: true,
    })
    expect(p).toContain('pozycje_faktur')
  })
})
