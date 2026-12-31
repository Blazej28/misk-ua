import { describe, expect, it } from 'vitest'
import { relatedOn, splitRyczaltRevenue, type RyczaltEntry } from '@/lib/ryczalt/pkt4'
import { LEGAL_RULES, fpFsRates, legalRule, ruleStatus } from '@/lib/legal/rules'
import { healthRyczaltAmounts, healthRyczaltFromWage, pitParams, withHealthRyczaltWage } from '@/lib/pit/params'
import { computePitAdvances, ownerHealth } from '@/lib/pit/advances'
import { socialZus, zusParams } from '@/lib/settlement/zus'

const one = (amount: number, o: Partial<RyczaltEntry> = {}): RyczaltEntry => ({
  id: 'a',
  date: '2027-03-10',
  amount,
  kind: 'pkt4',
  ...o,
})
const split = (entries: RyczaltEntry[], year = 2027, spouseDeclaration = false) =>
  splitRyczaltRevenue(entries, { year, spouseDeclaration })

describe('ryczałt 2027 – próg 100 000 zł (art. 12 ust. 1 pkt 4)', () => {
  it.each([
    [99_999.99, false, { '8.5': 99_999.99 }],
    [100_000, false, { '8.5': 100_000 }],
    [100_000.01, false, { '8.5': 100_000, '12.5': 0.01 }],
    [99_999.99, true, { '8.5': 99_999.99 }],
    [100_000, true, { '8.5': 100_000 }],
    [100_000.01, true, { '8.5': 100_000, '15': 0.01 }],
    [199_999.99, true, { '8.5': 100_000, '15': 99_999.99 }],
    [200_000, false, { '8.5': 100_000, '12.5': 100_000 }],
    [200_000.01, true, { '8.5': 100_000, '15': 100_000.01 }],
  ])('przychód %s zł, powiązany: %s', (amount, related, byRate) => {
    expect(split([one(amount, { related })]).byRate).toEqual(byRate)
  })

  it('jeden próg na sumę przychodów – nie osobno na kontrahenta, lokal ani umowę', () => {
    const r = split([
      one(60_000, { id: 'lokal-1', date: '2027-01-31' }),
      one(60_000, { id: 'lokal-2', date: '2027-02-28' }),
    ])
    expect(r.byRate).toEqual({ '8.5': 100_000, '12.5': 20_000 })
    expect(r.lines[1].parts).toEqual([
      { rate: 8.5, amount: 40_000, rule: 'RYCZ-PKT4-PROG' },
      { rate: 12.5, amount: 20_000, rule: 'RYCZ-PKT4-PROG' },
    ])
  })
})

describe('próg 200 000 zł dla małżonków (art. 12 ust. 6 i 13) – tylko najem prywatny', () => {
  const priv = (amount: number, related = false) => one(amount, { source: 'private', related })
  it.each([
    [199_999.99, { '8.5': 199_999.99 }],
    [200_000, { '8.5': 200_000 }],
    [200_000.01, { '8.5': 200_000, '15': 0.01 }],
  ])('najem prywatny %s zł od powiązanego, z oświadczeniem', (amount, byRate) => {
    const r = split([priv(amount, true)], 2027, true)
    expect(r.byRate).toEqual(byRate)
    expect(r.rulesUsed).toContain('RYCZ-MALZONKOWIE-200K')
  })
  it('bez oświadczenia małżonków próg 100 000 zł', () => {
    expect(split([priv(150_000)], 2027, false).byRate).toEqual({ '8.5': 100_000, '12.5': 50_000 })
  })
  it('działalność gospodarcza zawsze 100 000 zł, nawet z oświadczeniem małżonków', () => {
    expect(split([one(150_000)], 2027, true).byRate).toEqual({ '8.5': 100_000, '12.5': 50_000 })
  })
  it('próg osobno dla działalności i najmu prywatnego (art. 12 ust. 14)', () => {
    const r = split([one(90_000, { id: 'dz' }), one(90_000, { id: 'pr', source: 'private' })])
    expect(r.byRate).toEqual({ '8.5': 180_000 })
    expect(r.rulesUsed).toContain('RYCZ-ZRODLA-ODREBNIE')
  })
})

describe('przychody mieszane i zmiana powiązania', () => {
  it('najem mieszany: nadwyżka w kolejności dat, stawka wg powiązania zapisu (stanowisko MF)', () => {
    const r = split([
      one(80_000, { id: 'obcy-1', date: '2027-01-15' }),
      one(50_000, { id: 'spolka', date: '2027-02-15', related: true }),
      one(30_000, { id: 'obcy-2', date: '2027-03-15' }),
    ])
    expect(r.byRate).toEqual({ '8.5': 100_000, '15': 30_000, '12.5': 30_000 })
    expect(r.rulesUsed).toContain('RYCZ-MIESZANE-KOLEJNOSC')
    expect(ruleStatus('RYCZ-MIESZANE-KOLEJNOSC')).toBe('OFFICIAL_GUIDANCE')
  })
  it('kolejność zapisów w wejściu nie ma znaczenia – liczy się data', () => {
    const a = one(80_000, { id: 'a', date: '2027-01-15' })
    const b = one(50_000, { id: 'b', date: '2027-02-15', related: true })
    expect(split([b, a]).byRate).toEqual(split([a, b]).byRate)
  })
  it('zmiana powiązania w trakcie roku: stawka wg stanu w dniu przychodu', () => {
    const history = [
      { related: false, valid_from: '2020-01-01', valid_to: '2027-05-31' },
      { related: true, basis: 'udział 30% w kapitale najemcy', valid_from: '2027-06-01', valid_to: null },
    ]
    const months = ['2027-01-31', '2027-03-31', '2027-05-31', '2027-06-30', '2027-08-31']
    const entries = months.map((d, i) => one(30_000, { id: `m${i}`, date: d, related: relatedOn(history, d) }))
    expect(entries.map(e => e.related)).toEqual([false, false, false, true, true])
    // 90 000 do maja (8,5%), czerwiec: 10 000 w progu + 20 000 ponad próg od powiązanego (15%), sierpień 30 000 (15%)
    expect(split(entries).byRate).toEqual({ '8.5': 100_000, '15': 50_000 })
  })
  it('relatedOn: brak okresu = niepowiązany, późniejszy okres wygrywa', () => {
    expect(relatedOn([], '2027-01-01')).toBe(false)
    expect(
      relatedOn(
        [
          { related: true, valid_from: '2027-01-01' },
          { related: false, valid_from: '2027-04-01' },
        ],
        '2027-05-01',
      ),
    ).toBe(false)
  })
  it('korekta in minus zmniejsza nadwyżkę', () => {
    const r = split([one(120_000, { related: true }), one(-30_000, { id: 'kor', date: '2027-04-01', related: true })])
    expect(r.byRate).toEqual({ '8.5': 90_000 })
    expect(r.pkt4.business).toEqual({ total: 90_000, threshold: 100_000, above: 0 })
  })
})

describe('własność intelektualna i prawa autorskie', () => {
  it('najem / dzierżawa IP od podmiotu powiązanego: 17% całości, bez progu', () => {
    const r = split([
      one(50_000, { id: 'znak', kind: 'ip_lease', related: true }),
      one(90_000, { id: 'lokal', date: '2027-04-01' }),
    ])
    expect(r.byRate).toEqual({ '17': 50_000, '8.5': 90_000 })
    expect(r.rulesUsed).toEqual(expect.arrayContaining(['RYCZ-IP-POWIAZANY-17', 'RYCZ-IP17-POZA-PROGIEM']))
    expect(ruleStatus('RYCZ-IP17-POZA-PROGIEM')).toBe('INTERPRETATION_PENDING')
    expect(r.ip17.business).toBe(50_000)
  })
  it('najem IP od niepowiązanego: przychód z pkt 4 (PKWiU 77.40) z progiem', () => {
    expect(split([one(120_000, { kind: 'ip_lease' })]).byRate).toEqual({ '8.5': 100_000, '12.5': 20_000 })
  })
  it('prawa autorskie: poza 17%, stawka wybrana ręcznie w zapisie, z uwagą', () => {
    const r = split([one(10_000, { kind: 'ip_copyright', related: true, rate: 8.5, rateExplicit: true })])
    expect(r.byRate).toEqual({ '8.5': 10_000 })
    expect(r.notes.join(' ')).toContain('wyłączone ze stawki 17%')
    expect(r.blockers).toEqual([])
  })
  it('inny przychód bez stawki: blokada zamiast zgadywania', () => {
    const r = split([one(1000, { kind: 'other' })])
    expect(r.byRate).toEqual({})
    expect(r.blockers[0].text).toContain('brak stawki')
  })
})

describe('przełom 2026/2027 – rozliczenia sprzed 2027 bez zmian', () => {
  it('2026: powiązanie nie zmienia stawek (12,5%), IP od powiązanego dalej w pkt 4', () => {
    expect(split([one(150_000, { related: true, date: '2026-12-31' })], 2026).byRate).toEqual({
      '8.5': 100_000,
      '12.5': 50_000,
    })
    expect(split([one(150_000, { kind: 'ip_lease', related: true, date: '2026-12-31' })], 2026).byRate).toEqual({
      '8.5': 100_000,
      '12.5': 50_000,
    })
  })
  it('2027: próg liczy się od nowa od 1 stycznia', () => {
    expect(split([one(150_000, { related: true, date: '2027-01-01' })], 2027).byRate).toEqual({
      '8.5': 100_000,
      '15': 50_000,
    })
  })
  it('zaliczki 2026 z księgi liczą się tak jak przed zmianą', () => {
    const p = pitParams(2026)
    const res = computePitAdvances(
      2026,
      [{ month: 1, revenue: 10_000, costs: 0, revenueByRate: { '8.5': 10_000 }, social: 0, health: 0 }],
      { form: 'ryczalt', period: 'monthly', share: 1, lossDeduction: 0, deductSocial: true },
      p,
    )
    expect(res[0].advance).toBe(850)
  })
})

describe('rejestr reguł', () => {
  it('każda reguła ma źródło, datę obowiązywania, wersję i status', () => {
    for (const r of LEGAL_RULES) {
      expect(r.source.length, r.id).toBeGreaterThan(10)
      expect(r.effectiveFrom, r.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(r.version, r.id).toBeGreaterThanOrEqual(1)
      expect(
        ['VERIFIED', 'OFFICIAL_GUIDANCE', 'PENDING_LEGAL_CONFIRMATION', 'INTERPRETATION_PENDING', 'NOT_VERIFIED'],
        r.id,
      ).toContain(r.status)
    }
    expect(new Set(LEGAL_RULES.map(r => r.id)).size).toBe(LEGAL_RULES.length)
  })
  it('reguły z Dz.U. 2026 poz. 1585 obowiązują od 1.01.2027 i są sprawdzone', () => {
    for (const id of ['RYCZ-PKT4-POWIAZANY-15', 'RYCZ-IP-POWIAZANY-17', 'RYCZ-PODMIOT-POWIAZANY']) {
      expect(legalRule(id)?.effectiveFrom).toBe('2027-01-01')
      expect(legalRule(id)?.status).toBe('VERIFIED')
      expect(legalRule(id)?.url).toContain('2026/1585')
    }
  })
})

describe('Fundusz Pracy 2027 – niepotwierdzona ustawa budżetowa', () => {
  it('FP 1,00% + FS 1,45% = 2,45%, status PENDING_LEGAL_CONFIRMATION', () => {
    expect(fpFsRates(2027)).toEqual({ fp: 1, fs: 1.45, total: 2.45, status: 'PENDING_LEGAL_CONFIRMATION' })
    expect(fpFsRates(2026).status).toBe('VERIFIED')
  })
  it('podstawa 6019,80 zł → składka FP+FS 147,49 zł', () => {
    const z = socialZus({ variant: 'duzy', sickness: false }, zusParams(2027))
    expect(z.base).toBe(6019.8)
    expect(z.fp).toBe(147.49)
  })
})

describe('składka zdrowotna na ryczałcie 2027 – brak komunikatu GUS', () => {
  it('parametr wynagrodzenia GUS i kwoty to NULL (bez zera i bez kwot 2026 jako oficjalnych)', () => {
    const p = pitParams(2027)
    expect(p.healthRyczaltWage).toBeNull()
    expect(p.healthRyczalt).toBeNull()
    expect(healthRyczaltAmounts(p)).toMatchObject({ amounts: null, simulated: false })
  })
  it('symulacja jest wyraźnie oznaczona', () => {
    const r = healthRyczaltAmounts(pitParams(2027), { simulate: true })
    expect(r.simulated).toBe(true)
    expect(r.amounts).toEqual(pitParams(2026).healthRyczalt)
    expect(r.note).toContain('SYMULACJA')
    expect(zusParams(2027).healthRyczaltSimulated).toBe(true)
    expect(ownerHealth('ryczalt', 0, 0, 70_000, pitParams(2027))).toBe(830.58)
  })
  it('mechanizm: kwoty z wynagrodzenia GUS odtwarzają oficjalne kwoty 2025 i 2026', () => {
    expect(healthRyczaltFromWage(8549.18)).toEqual(pitParams(2025).healthRyczalt)
    expect(healthRyczaltFromWage(9228.64)).toEqual(pitParams(2026).healthRyczalt)
  })
  it('ponowne przeliczenie po publikacji parametru: kwoty oficjalne, bez symulacji', () => {
    const p = withHealthRyczaltWage(pitParams(2027), 10_000)
    const r = healthRyczaltAmounts(p, { simulate: true })
    expect(r.simulated).toBe(false)
    expect(r.amounts).toEqual({ upTo60k: 540, upTo300k: 900, above300k: 1620 })
    expect(p.pending ?? []).not.toContain('healthRyczalt')
    expect(ownerHealth('ryczalt', 0, 0, 70_000, p)).toBe(900)
  })
  it('rok bez parametrów (2028): kwoty tylko jako symulacja', () => {
    expect(healthRyczaltAmounts(pitParams(2028), { simulate: true }).simulated).toBe(true)
  })
})

describe('blokada pliku KEDU przy parametrach niepotwierdzonych', () => {
  it('ryczałt 2027 bez komunikatu GUS: blokada; po publikacji: brak blokady', async () => {
    const { keduParamBlockers } = await import('@/lib/zus/param-blockers')
    const p27 = pitParams(2027)
    expect(keduParamBlockers({ year: 2027, ownerForm: 'ryczalt', params: p27, fpUsed: false })[0]).toContain(
      'SYMULACJA',
    )
    expect(
      keduParamBlockers({
        year: 2027,
        ownerForm: 'ryczalt',
        params: withHealthRyczaltWage(p27, 10_000),
        fpUsed: false,
      }),
    ).toEqual([])
    expect(keduParamBlockers({ year: 2027, ownerForm: 'skala', params: p27, fpUsed: false })).toEqual([])
  })
  it('FP 2027 przed publikacją ustawy budżetowej: blokada tylko gdy w deklaracji jest FP', async () => {
    const { keduParamBlockers } = await import('@/lib/zus/param-blockers')
    const p27 = pitParams(2027)
    expect(keduParamBlockers({ year: 2027, ownerForm: 'skala', params: p27, fpUsed: true })[0]).toContain(
      'ustawa budżetowa na 2027 r. nie jest jeszcze opublikowana',
    )
  })
  it('grudzień 2026 (plik robiony w styczniu 2027): bez blokad', async () => {
    const { keduParamBlockers } = await import('@/lib/zus/param-blockers')
    expect(keduParamBlockers({ year: 2026, ownerForm: 'ryczalt', params: pitParams(2026), fpUsed: true })).toEqual([])
  })
})

describe('ewidencja przychodów – podział zapisów (lib/ryczalt/book-split)', () => {
  const parties = [
    {
      id: 'p1',
      counterparty_nip: '5250001009',
      counterparty_name: 'Moja Spółka sp. z o.o.',
      related: true,
      basis_code: 'udzial_25',
      basis_note: 'udział 60%',
      valid_from: '2027-04-01',
      valid_to: null,
    },
  ]
  const rows = [
    { key: 'sale:1', date: '2027-01-31', nip: 'PL 525-000-10-09', amount: 50_000, rate: 8.5 },
    { key: 'sale:2', date: '2027-03-31', nip: '5250001009', amount: 50_000, rate: 8.5 },
    { key: 'sale:3', date: '2027-04-30', nip: '5250001009', amount: 50_000, rate: 8.5 },
    { key: 'sale:4', date: '2027-05-31', nip: '1111111111', amount: 10_000, rate: 8.5 },
  ]
  it('rok sprzed 2027: brak podziału – księga bez zmian', async () => {
    const { splitBookRevenue } = await import('@/lib/ryczalt/book-split')
    expect(splitBookRevenue(rows, { year: 2026, defaultKind: 'pkt4', parties })).toBeNull()
  })
  it('bez rodzaju przychodu: każdy zapis wg swojej stawki (jak dotąd)', async () => {
    const { splitBookRevenue } = await import('@/lib/ryczalt/book-split')
    const r = splitBookRevenue(rows, { year: 2027, defaultKind: null, parties })!
    expect(r.result.byRate).toEqual({ '8.5': 160_000 })
  })
  it('najem: NIP z listy, powiązanie od kwietnia, podstawa w zapisie, jeden próg dla wszystkich najemców', async () => {
    const { splitBookRevenue, normNip } = await import('@/lib/ryczalt/book-split')
    expect(normNip('PL 525-000-10-09')).toBe('5250001009')
    const r = splitBookRevenue(rows, { year: 2027, defaultKind: 'pkt4', parties })!
    expect(r.byKey.get('sale:2')?.related).toBe(false)
    expect(r.byKey.get('sale:3')?.related).toBe(true)
    expect(r.byKey.get('sale:3')?.relatedBasis).toContain('udział 60%')
    expect(r.byKey.get('sale:3')?.parts).toEqual([{ rate: 15, amount: 50_000, rule: 'RYCZ-PKT4-POWIAZANY-15' }])
    expect(r.byKey.get('sale:4')?.parts).toEqual([{ rate: 12.5, amount: 10_000, rule: 'RYCZ-PKT4-PROG' }])
    expect(r.result.byRate).toEqual({ '8.5': 100_000, '15': 50_000, '12.5': 10_000 })
  })
  it('ręczne oznaczenie w zapisie ma pierwszeństwo przed listą', async () => {
    const { splitBookRevenue } = await import('@/lib/ryczalt/book-split')
    const r = splitBookRevenue(
      [{ key: 'man:1', date: '2027-02-01', nip: null, amount: 120_000, rate: 8.5, kind: 'pkt4', related: true }],
      { year: 2027, defaultKind: null, parties: [] },
    )!
    expect(r.result.byRate).toEqual({ '8.5': 100_000, '15': 20_000 })
    expect(r.byKey.get('man:1')?.relatedBasis).toBe('oznaczone ręcznie w zapisie')
  })
  it('JPK_EWP i CSV: zapis podzielony na stawki daje osobne wiersze', async () => {
    const { ewpLines } = await import('@/lib/kpir/jpk')
    const row = {
      key: 'sale:9',
      excluded: false,
      k7: 120_000,
      k8: 0,
      rate: 8.5,
      rateParts: [
        { rate: 8.5, amount: 100_000, rule: 'RYCZ-PKT4-PROG' },
        { rate: 15, amount: 20_000, rule: 'RYCZ-PKT4-POWIAZANY-15' },
      ],
    }
    const plain = { key: 'sale:8', excluded: false, k7: 500, k8: 0, rate: 8.5, rateParts: null }
    const lines = ewpLines({ rows: [row, plain] } as never)
    expect(lines.map(l => [l.amount, l.rate])).toEqual([
      [100_000, 8.5],
      [20_000, 15],
      [500, 8.5],
    ])
  })
})

describe('PIT-28 najmu prywatnego z kwot rocznych', () => {
  it('2026: bez zmian – 8,5% / 12,5%, powiązanie bez znaczenia', async () => {
    const { privateRentalRates } = await import('@/lib/ryczalt/pkt4')
    expect(privateRentalRates({ year: 2026, revenue: 150_000, relatedRevenue: 150_000 }).byRate).toEqual({
      '8.5': 100_000,
      '12.5': 50_000,
    })
  })
  it('małżonkowie z oświadczeniem: próg 200 000 zł', async () => {
    const { privateRentalRates } = await import('@/lib/ryczalt/pkt4')
    expect(privateRentalRates({ year: 2027, revenue: 200_000.01, spouseDeclaration: true }).byRate).toEqual({
      '8.5': 200_000,
      '12.5': 0.01,
    })
  })
  it('mieszany ponad próg bez historii wpłat: bez założeń – wymagany podział nadwyżki', async () => {
    const { privateRentalRates } = await import('@/lib/ryczalt/pkt4')
    const r = privateRentalRates({ year: 2027, revenue: 130_000, relatedRevenue: 50_000 })
    expect(r.needsSplit).toBe(true)
    expect(r.byRate).toEqual({ '8.5': 100_000 })
    expect(r.splitRange).toEqual({ min: 0, max: 30_000 })
    expect(r.blockers[0]).toContain('podaj, ile z nadwyżki')
    expect(r.rulesUsed).toContain('RYCZ-MIESZANE-ROCZNE')
  })
  it('mieszany ponad próg z podanym podziałem: 15% od powiązanego, reszta 12,5%', async () => {
    const { privateRentalRates } = await import('@/lib/ryczalt/pkt4')
    const r = privateRentalRates({ year: 2027, revenue: 130_000, relatedRevenue: 50_000, aboveRelated: 8_000 })
    expect(r.needsSplit).toBe(false)
    expect(r.byRate).toEqual({ '8.5': 100_000, '15': 8_000, '12.5': 22_000 })
    // poza zakresem: nadwyżka od powiązanego nie może przekroczyć jego przychodu ani dać ujemnej reszty
    const bad = privateRentalRates({ year: 2027, revenue: 130_000, relatedRevenue: 5_000, aboveRelated: 6_000 })
    expect(bad.needsSplit).toBe(true)
    expect(bad.blockers[0]).toContain('od 0.00 do 5000.00')
  })
  it('znak towarowy podmiotowi powiązanemu: 17% całości poza progiem', async () => {
    const { privateRentalRates } = await import('@/lib/ryczalt/pkt4')
    expect(privateRentalRates({ year: 2027, revenue: 140_000, ipRelatedRevenue: 60_000 }).byRate).toEqual({
      '8.5': 80_000,
      '17': 60_000,
    })
  })
})
