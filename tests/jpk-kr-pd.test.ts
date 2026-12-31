import { describe, it, expect } from 'vitest'
import { accountMarkers, buildJpkKrPd, missingSettings, rpdAmounts, type JpkKrInput } from '@/lib/gl/jpk-kr-pd'
import { DEFAULT_CHART } from '@/lib/gl/chart'
import { JPK_PD_MARKERS, JPK_POZ_MARKERS } from '@/lib/gl/jpk-kr-markers'
import { DEFAULT_POZ_BY_ACCOUNT } from '@/lib/gl/jpk-kr-pd'

const accounts = DEFAULT_CHART.map(a => ({
  number: a.number,
  name: a.name,
  type: a.type,
  bs_position: a.bs ?? null,
  bs_position_credit: a.bsCredit ?? null,
  pl_position: a.pl ?? null,
}))

export const sample: JpkKrInput = {
  subject: { nip: '5260250274', name: 'Przykład sp. z o.o.', regon: '012345678' },
  settings: {
    tax_office_code: '1471',
    voivodeship: 'mazowieckie',
    county: 'Warszawa',
    commune: 'Warszawa',
    street: 'Prosta',
    house_no: '1',
    flat_no: '2',
    city: 'Warszawa',
    postal_code: '00-001',
  },
  year: 2025,
  now: new Date('2026-03-01T10:00:00Z'),
  accounts: [
    ...accounts,
    { number: '409-1', name: 'Reprezentacja', type: 'wynikowe', pl_position: 'B.VII', tax_flag: 'nkup' },
  ],
  entries: [
    {
      entry_no: 1,
      journal: 'BO',
      doc_number: 'BO/2025',
      doc_date: '2025-01-01',
      booking_date: '2025-01-01',
      description: 'Bilans otwarcia',
      lines: [
        { account_number: '130', side: 'Wn', amount: 5000 },
        { account_number: '800', side: 'Ma', amount: 5000 },
      ],
    },
    {
      entry_no: 2,
      journal: 'SPR',
      doc_number: 'FV/1/2025',
      doc_date: '2025-02-03',
      booking_date: '2025-02-03',
      description: 'Sprzedaż',
      counterparty_nip: '7740001454',
      counterparty_name: 'Klient & Syn',
      ksef_number: '5260250274-20250203-0123456789AB-CD',
      lines: [
        {
          account_number: '201',
          side: 'Wn',
          amount: 1230,
          counterparty_nip: '7740001454',
          counterparty_name: 'Klient & Syn',
        },
        { account_number: '700', side: 'Ma', amount: 1000 },
        { account_number: '222', side: 'Ma', amount: 230 },
      ],
    },
    {
      entry_no: 3,
      journal: 'PK',
      doc_number: 'PK/1',
      doc_date: '2025-03-01',
      booking_date: '2025-03-01',
      description: 'Kolacja z kontrahentem',
      lines: [
        { account_number: '409-1', side: 'Wn', amount: 300 },
        { account_number: '130', side: 'Ma', amount: 300 },
      ],
    },
  ],
  adjustments: [
    { kind: 'nkup', amount: 50 },
    { kind: 'przychod', amount: 20 },
  ],
}

describe('JPK_KR_PD', () => {
  it('domyślne znaczniki wzorcowego planu kont są w słowniku MF', () => {
    for (const [n, [a, b]] of Object.entries(DEFAULT_POZ_BY_ACCOUNT)) {
      expect(JPK_POZ_MARKERS[a], n).toBeTruthy()
      if (b) expect(JPK_POZ_MARKERS[b], n).toBeTruthy()
    }
    expect(Object.keys(JPK_POZ_MARKERS)).toHaveLength(244)
    expect(Object.keys(JPK_PD_MARKERS)).toHaveLength(28)
  })

  it('każde konto wzorcowego planu ma znacznik inny niż INNE', () => {
    for (const a of accounts) expect(accountMarkers(a).poz, a.number).not.toBe('INNE')
  })

  it('analityka dziedziczy znacznik, NKUP daje PD4, ręczny znacznik wygrywa', () => {
    const parent = accounts.find(a => a.number === '409')!
    expect(accountMarkers({ number: '409-1', name: 'x', type: 'wynikowe', tax_flag: 'nkup' }, parent)).toMatchObject({
      poz: 'RPBVII',
      pd: 'PD4',
    })
    expect(accountMarkers({ ...parent, jpk_marker: 'RPBIV_AKC' }).poz).toBe('RPBIV_AKC')
    expect(accountMarkers({ ...parent, jpk_marker: 'zly' }).poz).toBe('RPBVII')
    expect(accountMarkers(accounts.find(a => a.number === '201')!)).toMatchObject({
      poz: 'BABII3a_D12',
      poz2: 'BPBIII3e',
    })
  })

  it('konta wyceny walut dostają znaczniki różnic kursowych i różnicy przejściowej (PD2 / PD5)', () => {
    const p750 = accounts.find(a => a.number === '750')!
    const p751 = accounts.find(a => a.number === '751')!
    expect(
      accountMarkers({ number: '750-WYC', name: 'x', type: 'wynikowe', pl_position: 'G', tax_flag: 'npnp' }, p750),
    ).toMatchObject({ poz: 'RPGV_RKJV_RK', pd: 'PD2', manual: false })
    expect(
      accountMarkers({ number: '751-WYC', name: 'x', type: 'wynikowe', pl_position: 'H', tax_flag: 'nkup' }, p751),
    ).toMatchObject({ poz: 'RPHIV_RKKIV_RK', pd: 'PD5', manual: false })
    // ręczny znacznik dalej wygrywa
    expect(
      accountMarkers({ number: '751-WYC', name: 'x', type: 'wynikowe', tax_flag: 'nkup', jpk_pd: 'PD4' }, p751).pd,
    ).toBe('PD4')
    // inna analityka 751 zostaje „pozostałe”, NKUP → PD4
    expect(accountMarkers({ number: '751-1', name: 'x', type: 'wynikowe', tax_flag: 'nkup' }, p751)).toMatchObject({
      poz: 'RPHIV_RKKIV_POZ',
      pd: 'PD4',
    })
  })

  it('buduje plik z sumami kontrolnymi i RPD', () => {
    const r = buildJpkKrPd(sample)
    expect(r.entries).toBe(3)
    expect(r.lines).toBe(7)
    expect(r.debit).toBe(6530)
    expect(r.credit).toBe(6530)
    expect(r.rpd).toEqual([0, 0, 0, 350, 0, 0, 20, 0])
    expect(r.xml).toContain('<KodFormularza kodSystemowy="JPK_KR_PD (1)" wersjaSchemy="1-1">JPK_KR_PD</KodFormularza>')
    expect(r.xml).toContain(
      '<Ctrl><C_1>3</C_1><C_2>6530.00</C_2><C_3>7</C_3><C_4>6530.00</C_4><C_5>6530.00</C_5></Ctrl>',
    )
    expect(r.xml).toContain('<D_12>5260250274-20250203-0123456789AB-CD</D_12>')
    expect(r.xml).toContain('<Kontrahent><T_1>7740001454</T_1><T_2>PL</T_2><T_3>7740001454</T_3></Kontrahent>')
    // BO w S_4/S_5, obroty bez BO w S_6/S_7, saldo z BO
    expect(r.xml).toContain(
      '<S_1>130</S_1><S_2>Rachunek bankowy</S_2><S_3>1</S_3><S_4>5000.00</S_4><S_5>0.00</S_5><S_6>0.00</S_6><S_7>300.00</S_7><S_8>0.00</S_8><S_9>300.00</S_9><S_10>4700.00</S_10><S_11>0.00</S_11><S_12_1>BABIII1c1_SPKR</S_12_1>',
    )
    expect(r.xml).toContain('<S_1>409-1</S_1><S_2>Reprezentacja</S_2><S_3>409</S_3>')
    expect(r.xml).toContain('<S_12_3>PD4</S_12_3>')
    expect(r.warnings).toEqual([])
  })

  it('ostrzega o sprzedaży bez numeru KSeF i brakach w ustawieniach', () => {
    const r = buildJpkKrPd({ ...sample, entries: sample.entries.map(e => ({ ...e, ksef_number: null })) })
    expect(r.warnings.join(' ')).toContain('bez numeru KSeF')
    expect(missingSettings({ tax_office_code: '14' }, { nip: '123', name: '' })).toEqual([
      'NIP firmy',
      'nazwa firmy',
      'kod urzędu skarbowego (4 cyfry)',
      'województwo',
      'powiat',
      'gmina',
      'numer domu',
      'miejscowość',
      'kod pocztowy',
    ])
  })

  it('bez zaksięgowanych dowodów zwraca błąd', () => {
    expect(() => buildJpkKrPd({ ...sample, entries: [] })).toThrow(/Brak zaksięgowanych/)
  })

  it('RPD pomija dekret zamknięcia', () => {
    const k = rpdAmounts(sample, [
      ...sample.entries,
      {
        entry_no: 9,
        journal: 'ZAM',
        doc_number: 'ZAM',
        doc_date: '2025-12-31',
        booking_date: '2025-12-31',
        description: 'ZAM',
        lines: [
          { account_number: '409-1', side: 'Ma', amount: 300 },
          { account_number: '860', side: 'Wn', amount: 300 },
        ],
      },
    ])
    expect(k[3]).toBe(350)
  })
})
