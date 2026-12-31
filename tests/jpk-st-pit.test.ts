import { describe, expect, it } from 'vitest'
import { buildJpkStPit, JPK_ST_NS } from '@/lib/kpir/jpk-st'
import { buildJpkPkpir, buildJpkEwp, ETD_NS } from '@/lib/kpir/jpk'
import type { JpkStAsset } from '@/lib/gl/jpk-st-kr'

// Kształt plików sprawdzony xmllintem z oficjalnymi XSD z gov.pl (JPK_ST(1) v1-2, JPK_PKPIR(3), JPK_EWP(4)).
const person = { nip: '5260250274', firstName: 'Jan', lastName: 'Kowalski', birthDate: '1980-01-01', taxOffice: '1471' }
const sc = { nip: '5260250274', fullName: 'ABC s.c.', taxOffice: '1471' }
const now = new Date('2027-03-01T10:00:00Z')
const asset = (p: Partial<JpkStAsset>): JpkStAsset => ({
  id: 'a',
  kind: 'st',
  name: 'Samochód',
  initial_value: 120000,
  commissioning_date: '2025-05-10',
  method: 'linear',
  rate: 20,
  inventory_number: 'ST/1',
  document_number: 'FV 12/2025',
  kst: '741',
  ...p,
})
const tags = (xml: string) => [...xml.matchAll(/<([A-Z]_\d+)>/g)].map(m => m[1])

describe('JPK_ST (PIT)', () => {
  it('KPiR: nagłówek 1-2, ZnacznikST 2, pola G w kolejności schematu, bez wyposażenia', () => {
    const out = buildJpkStPit({
      subject: person,
      ryczalt: false,
      year: 2026,
      now,
      assets: [
        asset({}),
        asset({ id: 'w', kind: 'wyp', name: 'Krzesło', initial_value: 2000, method: 'none', rate: 0 }),
        asset({
          id: 'l',
          name: 'Laptop',
          initial_value: 11000,
          commissioning_date: '2026-03-01',
          method: 'one_time',
          liquidation_date: '2026-11-30',
          disposal_type: 'A',
          improvements: [{ change_date: '2026-06-01', amount: 500 }],
        }),
      ],
    })
    const x = out.xml
    expect(x).toContain(`<JPK xmlns="${JPK_ST_NS}" xmlns:etd="${ETD_NS}">`)
    expect(x).toContain('<KodFormularza kodSystemowy="JPK_ST (1)" wersjaSchemy="1-2">JPK_ST</KodFormularza>')
    expect(x).toContain('<DataOd>2026-01-01</DataOd><DataDo>2026-12-31</DataDo><KodUrzedu>1471</KodUrzedu>')
    expect(x).toContain('<etd:DataUrodzenia>1980-01-01</etd:DataUrodzenia></OsobaFizyczna><ZnacznikST>2</ZnacznikST>')
    expect(out.rows.map(r => r.name)).toEqual(['Samochód', 'Laptop'])
    expect(out.rows[0]).toMatchObject({ yearDepreciation: 24000, totalDepreciation: 38000 })
    const first = x.slice(x.indexOf('<Wiersz>'), x.indexOf('</Wiersz>'))
    expect(tags(first)).toEqual([
      'G_1',
      'G_2',
      'G_4',
      'G_5',
      'G_6',
      'G_7',
      'G_8',
      'G_9',
      'G_10',
      'G_12',
      'G_14',
      'G_15',
      'G_22',
    ])
    const second = x.slice(x.lastIndexOf('<Wiersz>'))
    expect(second).toContain('<G_9>J</G_9><G_10>100</G_10>')
    expect(second).toContain('<G_17>500.00</G_17><G_18>2026-11-30</G_18><G_19>I</G_19>')
    expect(out.warnings.some(w => w.includes('bez przyczyny'))).toBe(false)
  })

  it('ryczałt: część EWP z polami F, ZnacznikST 1', () => {
    const out = buildJpkStPit({ subject: person, ryczalt: true, year: 2026, now, assets: [asset({ kind: 'wnip' })] })
    expect(out.xml).toContain('<ZnacznikST>1</ZnacznikST></Podmiot1><EWP><Wiersz><F_1>1</F_1><F_3>2025-05-10</F_3>')
    expect(out.xml).toContain('<F_9>20</F_9><F_10>120000.00</F_10><F_16>2</F_16></Wiersz></EWP>')
    expect(out.xml).not.toContain('G_')
  })

  it('spółka cywilna: NIP i PelnaNazwa bez prefiksu etd (także w JPK_PKPIR i JPK_EWP)', () => {
    const st = buildJpkStPit({ subject: sc, ryczalt: false, year: 2026, now, assets: [asset({})] }).xml
    expect(st).toContain('<OsobaNiefizyczna><NIP>5260250274</NIP><PelnaNazwa>ABC s.c.</PelnaNazwa></OsobaNiefizyczna>')
    const book = {
      year: 2026,
      settings: { inventory_start: 0, inventory_end: 0 },
      rows: [],
      months: [],
      inventories: [],
    } as unknown as Parameters<typeof buildJpkPkpir>[0]
    expect(buildJpkPkpir(book, sc).xml).toContain('<OsobaNiefizyczna><NIP>')
    expect(buildJpkEwp(book, sc).xml).toContain('<OsobaNiefizyczna><NIP>')
  })

  it('JPK_PKPIR i JPK_EWP używają typów etd z 2022/01/05 (jak w schematach MF)', () => {
    expect(ETD_NS).toBe('http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/01/05/eD/DefinicjeTypy/')
  })
})
