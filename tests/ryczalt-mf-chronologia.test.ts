import { describe, expect, it } from 'vitest'
import {
  SUBJECT_KIND,
  privateRentalRates,
  splitRyczaltRevenue,
  type RyczaltEntry,
  type RyczaltSplitResult,
  type StoredDecision,
} from '@/lib/ryczalt/pkt4'
import { splitBookRevenue } from '@/lib/ryczalt/book-split'
import { saleRevenueDate } from '@/lib/ryczalt/revenue-date'
import { confidenceFor, ruleStatus } from '@/lib/legal/rules'
import { computePitAdvances } from '@/lib/pit/advances'
import { computeAnnual } from '@/lib/pit/annual'
import { buildJpkEwp, ewpLines } from '@/lib/kpir/jpk'

// Ryczałt od 2027 r. – poprawki po stanowisku MF z 10.12.2026 r. (chronologia) i decyzji właściciela z 16.12.2026 r.

const rent = (
  id: string,
  date: string,
  amount: number,
  related = false,
  o: Partial<RyczaltEntry> = {},
): RyczaltEntry => ({
  id,
  date,
  amount,
  kind: 'pkt4',
  related,
  ...o,
})

/** Przykład MF: od stycznia do maja co miesiąc 8000 zł od powiązanego i 10 000 zł od niepowiązanego (razem 90 000). */
const janToMay = (source: 'business' | 'private' = 'private') =>
  [1, 2, 3, 4, 5].flatMap(m => {
    const d = `2027-0${m}-10`
    return [rent(`p${m}`, d, 8_000, true, { source }), rent(`n${m}`, `2027-0${m}-15`, 10_000, false, { source })]
  })

/** Podatek z linii podziału z danego miesiąca. */
const taxOfMonth = (r: RyczaltSplitResult, month: string) =>
  Math.round(
    r.lines
      .filter(l => l.date.startsWith(month))
      .flatMap(l => l.parts)
      .reduce((s, p) => s + (p.amount * p.rate) / 100, 0) * 100,
  ) / 100

const byMonth = (r: RyczaltSplitResult) => {
  const out: Record<number, Record<string, number>> = {}
  for (const l of r.lines) {
    const m = Number(l.date.slice(5, 7))
    out[m] ??= {}
    for (const p of l.parts) out[m][String(p.rate)] = Math.round(((out[m][String(p.rate)] ?? 0) + p.amount) * 100) / 100
  }
  return out
}

describe('przykład MF (10.12.2026): o stawce nadwyżki decyduje chronologia', () => {
  it('wariant A: najpierw 8000 zł od powiązanego, potem 10 000 zł od niepowiązanego – podatek za czerwiec 1850 zł', () => {
    const r = splitRyczaltRevenue(
      [
        ...janToMay(),
        rent('pA', '2027-06-10', 8_000, true, { source: 'private' }),
        rent('nA', '2027-06-15', 10_000, false, { source: 'private' }),
      ],
      { year: 2027 },
    )
    expect(taxOfMonth(r, '2027-06')).toBe(1850)
    expect(r.lines.find(l => l.id === 'pA')!.parts).toEqual([{ rate: 8.5, amount: 8_000, rule: 'RYCZ-PKT4-PROG' }])
    expect(r.lines.find(l => l.id === 'nA')!.parts).toEqual([
      { rate: 8.5, amount: 2_000, rule: 'RYCZ-PKT4-PROG' },
      { rate: 12.5, amount: 8_000, rule: 'RYCZ-PKT4-PROG' },
    ])
    expect(r.proposals).toEqual([])
    expect(r.blockers).toEqual([])
  })
  it('wariant B: najpierw 10 000 zł od niepowiązanego, potem 8000 zł od powiązanego – podatek za czerwiec 2050 zł', () => {
    const r = splitRyczaltRevenue(
      [
        ...janToMay(),
        rent('nB', '2027-06-10', 10_000, false, { source: 'private' }),
        rent('pB', '2027-06-15', 8_000, true, { source: 'private' }),
      ],
      { year: 2027 },
    )
    expect(taxOfMonth(r, '2027-06')).toBe(2050)
  })
  it('lipiec i kolejne miesiące: 8000 zł × 15% + 10 000 zł × 12,5% = 2450 zł', () => {
    const r = splitRyczaltRevenue(
      [
        ...janToMay(),
        rent('pA', '2027-06-10', 8_000, true, { source: 'private' }),
        rent('nA', '2027-06-15', 10_000, false, { source: 'private' }),
        rent('p7', '2027-07-10', 8_000, true, { source: 'private' }),
        rent('n7', '2027-07-15', 10_000, false, { source: 'private' }),
      ],
      { year: 2027 },
    )
    expect(taxOfMonth(r, '2027-07')).toBe(2450)
  })
  it('zaliczka miesięczna (moduł zaliczek PIT) zgodna z przykładem MF: czerwiec 1850 zł i 2050 zł', () => {
    for (const [order, expected] of [
      [['p', 'n'], 1850],
      [['n', 'p'], 2050],
    ] as const) {
      const june = order.map((k, i) =>
        rent(`${k}6`, `2027-06-1${i}`, k === 'p' ? 8_000 : 10_000, k === 'p', { source: 'business' }),
      )
      const r = splitRyczaltRevenue([...janToMay('business'), ...june], { year: 2027 })
      const months = Object.entries(byMonth(r)).map(([m, rates]) => ({
        month: Number(m),
        revenue: Object.values(rates).reduce((s, v) => s + v, 0),
        costs: 0,
        revenueByRate: rates,
        social: 0,
        health: 0,
      }))
      const res = computePitAdvances(2027, months, {
        form: 'ryczalt',
        period: 'monthly',
        share: 1,
        lossDeduction: 0,
        deductSocial: true,
      })
      expect(res.find(x => x.month === 6)!.advance).toBe(expected)
    }
  })
  it('wynik nie zależy od kolejności zapisów na wejściu (import historycznych dokumentów)', () => {
    const entries = [...janToMay(), rent('pA', '2027-06-10', 8_000, true), rent('nA', '2027-06-15', 10_000)]
    const a = splitRyczaltRevenue(entries, { year: 2027 })
    const b = splitRyczaltRevenue([...entries].reverse(), { year: 2027 })
    const c = splitRyczaltRevenue(
      [...entries].sort((x, y) => y.id.localeCompare(x.id)),
      { year: 2027 },
    )
    expect(b.byRate).toEqual(a.byRate)
    expect(c.byRate).toEqual(a.byRate)
    for (const l of a.lines) expect(b.lines.find(x => x.id === l.id)!.parts).toEqual(l.parts)
  })
  it('zmiana chronologii po korekcie daty przychodu: wpłata niepowiązanego przesunięta przed powiązaną – 2050 zł', () => {
    const before = splitRyczaltRevenue(
      [...janToMay('business'), rent('pA', '2027-06-10', 8_000, true), rent('nA', '2027-06-15', 10_000)],
      {
        year: 2027,
      },
    )
    const after = splitRyczaltRevenue(
      [...janToMay('business'), rent('pA', '2027-06-10', 8_000, true), rent('nA', '2027-06-05', 10_000)],
      {
        year: 2027,
      },
    )
    expect(taxOfMonth(before, '2027-06')).toBe(1850)
    expect(taxOfMonth(after, '2027-06')).toBe(2050)
  })
  it('korekta wcześniejszego miesiąca (marzec −5000 zł) przesuwa przekroczenie progu w czerwcu', () => {
    const r = splitRyczaltRevenue(
      [
        ...janToMay('business'),
        rent('kor', '2027-03-31', -5_000, false),
        rent('pA', '2027-06-10', 8_000, true),
        rent('nA', '2027-06-15', 10_000),
      ],
      { year: 2027 },
    )
    // narastająco 85 000 do maja: 8000 od powiązanego w progu, 10 000 od niepowiązanego: 7000 w progu, 3000 po 12,5%
    expect(r.lines.find(l => l.id === 'nA')!.parts).toEqual([
      { rate: 8.5, amount: 7_000, rule: 'RYCZ-PKT4-PROG' },
      { rate: 12.5, amount: 3_000, rule: 'RYCZ-PKT4-PROG' },
    ])
  })
})

describe('przychody z tego samego dnia przekraczające próg', () => {
  const sameDay = (decisions?: Record<string, StoredDecision>) =>
    splitRyczaltRevenue(
      [
        ...janToMay(),
        rent('pS', '2027-06-10', 8_000, true, { source: 'private' }),
        rent('nS', '2027-06-10', 10_000, false, { source: 'private' }),
      ],
      { year: 2027, decisions },
    )
  it('propozycja: nadwyżka proporcjonalnie, poziom pewności niski, blokada do decyzji księgowej', () => {
    const r = sameDay()
    expect(r.proposals).toHaveLength(1)
    const p = r.proposals[0]
    expect(p.key).toBe('jednoczesne:private:2027-06-10')
    expect(p.confidence).toBe('niski')
    expect(p.blocking).toBe(true)
    expect(p.amounts).toEqual({ related: 8_000, unrelated: 10_000, above: 8_000 })
    expect(p.doubts).toContain('kolejności')
    // 8000 nadwyżki: 8/18 od powiązanego (15%), 10/18 od niepowiązanego (12,5%)
    expect(r.lines.find(l => l.id === 'pS')!.parts.find(x => x.rate === 15)!.amount).toBe(3_555.56)
    expect(r.lines.find(l => l.id === 'nS')!.parts.find(x => x.rate === 12.5)!.amount).toBe(4_444.44)
    expect(r.blockers.map(b => b.date)).toEqual(['2027-06-10'])
    expect(r.rulesUsed).toContain('RYCZ-JEDNOCZESNE-PROPORCJA')
    expect(ruleStatus('RYCZ-JEDNOCZESNE-PROPORCJA')).toBe('INTERPRETATION_PENDING')
  })
  it('kolejności nie ustala id, import ani kontrahent: zamiana id i kolejności nic nie zmienia', () => {
    const a = sameDay()
    const b = splitRyczaltRevenue(
      [
        rent('nS', '2027-06-10', 10_000, false, { source: 'private' }),
        rent('pS', '2027-06-10', 8_000, true, { source: 'private' }),
        ...janToMay().reverse(),
      ],
      { year: 2027 },
    )
    expect(b.byRate).toEqual(a.byRate)
  })
  it('„Zatwierdź” zdejmuje blokadę, „Popraw” z kolejnością liczy jak przykład MF, „Odrzuć” i „Do konsultacji” – blokada zostaje', () => {
    const fp = sameDay().proposals[0].fingerprint
    const key = 'jednoczesne:private:2027-06-10'
    const ok = sameDay({ [key]: { decision: 'zatwierdz', fingerprint: fp } })
    expect(ok.blockers).toEqual([])
    expect(ok.proposals[0].blocking).toBe(false)
    const relFirst = sameDay({ [key]: { decision: 'popraw', fingerprint: fp, order: 'powiazane_najpierw' } })
    expect(taxOfMonth(relFirst, '2027-06')).toBe(1850)
    const unrelFirst = sameDay({ [key]: { decision: 'popraw', fingerprint: fp, order: 'niepowiazane_najpierw' } })
    expect(taxOfMonth(unrelFirst, '2027-06')).toBe(2050)
    expect(sameDay({ [key]: { decision: 'odrzuc', fingerprint: fp } }).blockers).toHaveLength(1)
    expect(sameDay({ [key]: { decision: 'konsultacja', fingerprint: fp } }).blockers).toHaveLength(1)
  })
  it('zmiana kwoty po decyzji unieważnia decyzję (odcisk danych)', () => {
    const fp = sameDay().proposals[0].fingerprint
    const r = splitRyczaltRevenue(
      [
        ...janToMay(),
        rent('pS', '2027-06-10', 9_000, true, { source: 'private' }),
        rent('nS', '2027-06-10', 10_000, false, { source: 'private' }),
      ],
      { year: 2027, decisions: { 'jednoczesne:private:2027-06-10': { decision: 'zatwierdz', fingerprint: fp } } },
    )
    expect(r.proposals[0].decision).toBeNull()
    expect(r.blockers).toHaveLength(1)
  })
  it('ten sam dzień, ale cała grupa ponad progiem albo w progu: kolejność bez znaczenia, bez propozycji', () => {
    const above = splitRyczaltRevenue(
      [rent('x', '2027-01-05', 120_000), rent('p', '2027-06-10', 8_000, true), rent('n', '2027-06-10', 10_000)],
      { year: 2027 },
    )
    expect(above.proposals).toEqual([])
    expect(above.byRate).toEqual({ '8.5': 100_000, '12.5': 30_000, '15': 8_000 })
    const below = splitRyczaltRevenue([rent('p', '2027-06-10', 8_000, true), rent('n', '2027-06-10', 10_000)], {
      year: 2027,
    })
    expect(below.proposals).toEqual([])
  })
  it('2026: ten sam dzień od powiązanego i niepowiązanego – stare reguły, bez propozycji i blokad', () => {
    const r = splitRyczaltRevenue(
      [rent('x', '2026-01-05', 90_000), rent('p', '2026-06-10', 8_000, true), rent('n', '2026-06-10', 10_000)],
      { year: 2026 },
    )
    expect(r.proposals).toEqual([])
    expect(r.byRate).toEqual({ '8.5': 100_000, '12.5': 8_000 })
  })
})

describe('progi, małżonkowie i IP', () => {
  it('przekroczenie progu o 0,01 zł przez przychód od powiązanego: 0,01 zł po 15%', () => {
    const r = splitRyczaltRevenue([rent('a', '2027-01-10', 99_999.99), rent('b', '2027-02-10', 0.02, true)], {
      year: 2027,
    })
    expect(r.byRate).toEqual({ '8.5': 100_000, '15': 0.01 })
  })
  it('próg małżeński 200 000 zł w najmie prywatnym (oświadczenie), działalność dalej 100 000 zł', () => {
    const r = splitRyczaltRevenue(
      [
        rent('a', '2027-01-10', 199_999.99, false, { source: 'private' }),
        rent('b', '2027-02-10', 0.02, true, { source: 'private' }),
      ],
      { year: 2027, spouseDeclaration: true },
    )
    expect(r.byRate).toEqual({ '8.5': 200_000, '15': 0.01 })
    expect(r.pkt4.private.threshold).toBe(200_000)
    expect(r.pkt4.business.threshold).toBe(100_000)
  })
  it('najem mieszany z IP: znak towarowy od powiązanego 17% w osobnym liczniku, poza progiem pkt 4', () => {
    const r = splitRyczaltRevenue(
      [
        rent('lokal', '2027-01-10', 95_000),
        rent('znak', '2027-02-10', 40_000, true, { kind: SUBJECT_KIND.TRADEMARK, subject: 'TRADEMARK' }),
        rent('lokal2', '2027-03-10', 10_000, true),
      ],
      { year: 2027 },
    )
    expect(r.byRate).toEqual({ '8.5': 100_000, '17': 40_000, '15': 5_000 })
    expect(r.ip17.business).toBe(40_000)
    expect(r.pkt4.business.total).toBe(105_000)
  })
})

describe('klasyfikacja przedmiotu umowy', () => {
  it('mapowanie 12 kategorii na mechanizm stawki', () => {
    expect(SUBJECT_KIND).toEqual({
      REAL_ESTATE: 'pkt4',
      MOVABLE_PROPERTY: 'pkt4',
      TRADEMARK: 'ip_lease',
      PATENT: 'ip_lease',
      INDUSTRIAL_PROPERTY: 'ip_lease',
      KNOW_HOW: 'ip_lease',
      OTHER_IP: 'ip_lease',
      COPYRIGHT: 'ip_copyright',
      SOFTWARE_COPYRIGHT: 'ip_copyright',
      SAAS_SERVICE: 'service',
      MIXED_IP: 'review',
      REQUIRES_REVIEW: 'review',
    })
  })
  it('prawa autorskie, oprogramowanie i SaaS: bez stawki ręcznej – blokada, nigdy automatyczne 8,5%', () => {
    for (const subject of ['COPYRIGHT', 'SOFTWARE_COPYRIGHT', 'SAAS_SERVICE'] as const) {
      const r = splitRyczaltRevenue(
        [
          rent('x', '2027-03-10', 10_000, true, {
            kind: SUBJECT_KIND[subject],
            subject,
            rate: 8.5,
            rateExplicit: false,
          }),
        ],
        { year: 2027, defaultRate: 8.5 },
      )
      expect(r.byRate, subject).toEqual({})
      expect(r.blockers[0].text, subject).toContain('nie jest ustawiana automatycznie')
    }
  })
  it('umowa mieszana i „do weryfikacji”: brak stawki i blokada', () => {
    const r = splitRyczaltRevenue([rent('x', '2027-03-10', 10_000, true, { kind: 'review', subject: 'MIXED_IP' })], {
      year: 2027,
    })
    expect(r.byRate).toEqual({})
    expect(r.blockers[0].text).toContain('umowa mieszana')
  })
  it('know-how, inna IP, oprogramowanie i SaaS oznaczają regułę roboczej interpretacji', () => {
    const r = splitRyczaltRevenue([rent('x', '2027-03-10', 10_000, true, { kind: 'ip_lease', subject: 'KNOW_HOW' })], {
      year: 2027,
    })
    expect(r.byRate).toEqual({ '17': 10_000 })
    expect(r.rulesUsed).toContain('RYCZ-PRZEDMIOT-INTERPRETACJA')
    expect(ruleStatus('RYCZ-PRZEDMIOT-INTERPRETACJA')).toBe('INTERPRETATION_PENDING')
  })
  it('ewidencja: przedmiot w zapisie > domyślny; stawka domyślna nie jest „ręczna”', () => {
    const r = splitBookRevenue(
      [
        { key: 'sale:1', date: '2027-02-01', nip: null, amount: 5_000, rate: 8.5, subject: 'COPYRIGHT' },
        {
          key: 'sale:2',
          date: '2027-02-02',
          nip: null,
          amount: 5_000,
          rate: 12,
          rateExplicit: true,
          subject: 'COPYRIGHT',
        },
        { key: 'sale:3', date: '2027-02-03', nip: null, amount: 50_000, rate: 8.5 },
      ],
      { year: 2027, defaultKind: null, defaultSubject: 'REAL_ESTATE', parties: [] },
    )!
    expect(r.byKey.get('sale:1')!.blocked).toContain('nie jest ustawiana automatycznie')
    expect(r.byKey.get('sale:2')!.parts).toEqual([{ rate: 12, amount: 5_000, rule: 'RYCZ-STAWKA-ZAPISU' }])
    expect(r.byKey.get('sale:3')!.subject).toBe('REAL_ESTATE')
    expect(r.byKey.get('sale:3')!.kind).toBe('pkt4')
  })
})

describe('data uzyskania przychodu (nie data wprowadzenia do systemu)', () => {
  const inv = (o: Partial<Parameters<typeof saleRevenueDate>[0]> = {}) => ({
    kind: 'VAT',
    issue_date: '2027-06-20',
    sale_date: '2027-06-15',
    paid_at: null,
    payment_status: 'unpaid',
    ...o,
  })
  it('wykonanie usługi przed fakturą: data wykonania (art. 14 ust. 1c)', () => {
    expect(saleRevenueDate(inv(), { cashMethod: false }).date).toBe('2027-06-15')
  })
  it('zapłata przed fakturą, bez daty wykonania: data zapłaty (art. 14 ust. 1c pkt 2)', () => {
    const r = saleRevenueDate(
      inv({ sale_date: null, issue_date: '2027-06-30', paid_at: '2027-06-12', payment_status: 'paid' }),
      { cashMethod: false },
    )
    expect(r.date).toBe('2027-06-12')
    expect(r.note).toContain('art. 14 ust. 1c pkt 2')
  })
  it('wykonanie przed zapłatą i fakturą: data wykonania', () => {
    const r = saleRevenueDate(
      inv({ sale_date: '2027-06-10', issue_date: '2027-06-30', paid_at: '2027-06-12', payment_status: 'paid' }),
      { cashMethod: false },
    )
    expect(r.date).toBe('2027-06-10')
  })
  it('zapłata w poprzednim okresie przed wykonaniem to zaliczka (art. 14 ust. 3 pkt 1) – nie zmienia daty przychodu', () => {
    const r = saleRevenueDate(inv({ paid_at: '2027-05-20', payment_status: 'paid' }), { cashMethod: false })
    expect(r.date).toBe('2027-06-15')
  })
  it('faktura korygująca: data faktury korygującej (art. 14 ust. 1m)', () => {
    const r = saleRevenueDate(inv({ kind: 'KOR', sale_date: '2027-03-01', issue_date: '2027-06-20' }), {
      cashMethod: false,
    })
    expect(r.date).toBe('2027-06-20')
  })
  it('metoda kasowa: data zapłaty; bez zapłaty – oznaczenie braku przychodu', () => {
    expect(saleRevenueDate(inv({ paid_at: '2027-07-02', payment_status: 'paid' }), { cashMethod: true }).date).toBe(
      '2027-07-02',
    )
    expect(saleRevenueDate(inv(), { cashMethod: true }).unpaidCash).toBe(true)
  })
})

describe('spójność modułów: ewidencja, JPK_EWP, PIT-28, zaliczki', () => {
  const row = (o: Record<string, unknown>) => ({
    key: 'sale:1',
    excluded: false,
    k7: 1000,
    k8: 0,
    rate: 8.5,
    rateParts: null,
    date: '2027-06-30',
    doc: 'FV/1',
    ksef: null,
    nip: null,
    country: null,
    notes: null,
    ...o,
  })
  const subject = { nip: '5250001009', fullName: 'Test', taxOffice: '1471', kasowyPit: false } as never
  it('JPK_EWP: data wpisu (K_2) z dokumentu, data przychodu (K_3) po zmianie', () => {
    const xml = buildJpkEwp(
      { year: 2027, rows: [row({ entryDate: '2027-06-01' })], ryczalt: { blockers: [] } } as never,
      subject,
    ).xml
    expect(xml).toContain('<K_2>2027-06-01</K_2><K_3>2027-06-30</K_3>')
  })
  it('JPK_EWP nie powstaje, gdy są braki (decyzja księgowej, brak stawki) – bez podstawiania 8,5%', () => {
    expect(() =>
      buildJpkEwp(
        {
          year: 2027,
          rows: [row({})],
          ryczalt: { blockers: [{ date: '2027-06-10', text: 'czeka na decyzję' }] },
        } as never,
        subject,
      ),
    ).toThrow(/nie można wysłać/)
    expect(() =>
      buildJpkEwp({ year: 2027, rows: [row({ rate: null, rateParts: [] })], ryczalt: null } as never, subject),
    ).toThrow(/nie ma stawki/)
  })
  it('wiersze JPK_EWP sumują się do przychodu wg stawek z podziału', () => {
    const r = splitRyczaltRevenue(
      [...janToMay('business'), rent('pA', '2027-06-10', 8_000, true), rent('nA', '2027-06-15', 10_000)],
      {
        year: 2027,
      },
    )
    const rows = r.lines.map(l =>
      row({ key: l.id, k7: l.parts.reduce((s, p) => s + p.amount, 0), rateParts: l.parts, rate: l.parts[0].rate }),
    )
    const sums: Record<string, number> = {}
    for (const x of ewpLines({ rows } as never))
      sums[String(x.rate)] = Math.round(((sums[String(x.rate)] ?? 0) + x.amount) * 100) / 100
    expect(sums).toEqual(r.byRate)
  })
  it('suma miesięcy = rok: zaliczki miesięczne i PIT-28 z tych samych stawek', () => {
    const r = splitRyczaltRevenue(
      [
        ...janToMay(),
        rent('pA', '2027-06-10', 8_000, true),
        rent('nA', '2027-06-15', 10_000),
        rent('p7', '2027-07-10', 8_000, true),
      ],
      { year: 2027 },
    )
    const months = byMonth(r)
    const sum: Record<string, number> = {}
    for (const m of Object.values(months))
      for (const [k, v] of Object.entries(m)) sum[k] = Math.round(((sum[k] ?? 0) + v) * 100) / 100
    expect(sum).toEqual(r.byRate)
  })
  it('PIT-28: brak podziału nadwyżki – zeznanie nie powstaje (błąd zamiast zgadywania)', () => {
    const pr = privateRentalRates({ year: 2027, revenue: 130_000, relatedRevenue: 50_000 })
    expect(() =>
      computeAnnual({
        form: 'PIT-28',
        year: 2027,
        business: {
          revenue: 130_000,
          costs: 0,
          revenueByRate: pr.byRate,
          rateBlockers: pr.blockers,
          social: 0,
          health: 0,
          advancesPaid: 0,
        },
        employment: [],
        deductions: {},
        children: [],
      } as never),
    ).toThrow(/podaj, ile z nadwyżki/)
  })
})

describe('poziom pewności z reguł i danych, nie z deklaracji modelu', () => {
  it('VERIFIED → wysoki; stanowisko MF lub interpretacja → średni; brak danych albo wartość tymczasowa → niski', () => {
    expect(confidenceFor(['RYCZ-PKT4-PROG', 'RYCZ-PKT4-POWIAZANY-15'])).toBe('wysoki')
    expect(confidenceFor(['RYCZ-PKT4-POWIAZANY-15', 'RYCZ-MIESZANE-KOLEJNOSC'])).toBe('średni')
    expect(confidenceFor(['RYCZ-IP17-POZA-PROGIEM'])).toBe('średni')
    expect(confidenceFor(['RYCZ-PKT4-PROG'], false)).toBe('niski')
    expect(confidenceFor(['FP-FS-2027'])).toBe('niski')
    expect(confidenceFor(['NIEZNANA'])).toBe('niski')
  })
})

describe('poprawki po niezależnym audycie', () => {
  it('korekta in minus cofa nadwyżkę po stawce, po której nadwyżka powstała (nie po stawce korekty)', () => {
    // 95 000 od niepowiązanego, 10 000 od powiązanego (5000 ponad próg po 15%), korekta −6000 od niepowiązanego
    const r = splitRyczaltRevenue(
      [rent('a', '2027-01-10', 95_000), rent('b', '2027-02-10', 10_000, true), rent('k', '2027-03-10', -6_000)],
      { year: 2027 },
    )
    expect(r.byRate).toEqual({ '8.5': 99_000 })
    expect(r.lines.find(l => l.id === 'k')!.parts).toEqual([
      { rate: 8.5, amount: -1_000, rule: 'RYCZ-PKT4-PROG' },
      { rate: 15, amount: -5_000, rule: 'RYCZ-PKT4-POWIAZANY-15' },
    ])
  })
  it('korekty z tego samego dnia nie tworzą ujemnych stawek, których nie było', () => {
    const r = splitRyczaltRevenue(
      [rent('a', '2027-01-10', 120_000), rent('k1', '2027-03-10', -1_000, true), rent('k2', '2027-03-10', -1_000)],
      { year: 2027 },
    )
    expect(r.byRate).toEqual({ '8.5': 100_000, '12.5': 18_000 })
    for (const v of Object.values(r.byRate)) expect(v).toBeGreaterThanOrEqual(0)
  })
  it('2026: korekta in minus jak dotąd (12,5%)', () => {
    const r = splitRyczaltRevenue([rent('a', '2026-01-10', 120_000, true), rent('k', '2026-03-10', -30_000, true)], {
      year: 2026,
    })
    expect(r.byRate).toEqual({ '8.5': 90_000 })
  })
  it('PIT-28: część IP nie może przekroczyć przychodu', () => {
    expect(privateRentalRates({ year: 2027, revenue: 5_000, ipRelatedRevenue: 10_000 }).byRate).toEqual({ '17': 5_000 })
  })
  it('zmiana wcześniejszego zapisu (przychód narastająco przed grupą) unieważnia decyzję', () => {
    const base = [rent('p', '2027-06-10', 8_000, true), rent('n', '2027-06-10', 10_000)]
    const a = splitRyczaltRevenue([rent('x', '2027-01-10', 90_000), ...base], { year: 2027 })
    const fp = a.proposals[0].fingerprint
    const b = splitRyczaltRevenue([rent('x', '2027-01-10', 92_000), ...base], {
      year: 2027,
      decisions: { [a.proposals[0].key]: { decision: 'zatwierdz', fingerprint: fp } },
    })
    expect(b.proposals[0].decision).toBeNull()
    expect(b.blockers.map(x => x.type)).toEqual(['proposal'])
  })
  it('blokady mają rodzaj: propozycja nie ukrywa braku stawki z tego samego dnia', () => {
    const r = splitRyczaltRevenue(
      [
        rent('x', '2027-01-10', 90_000),
        rent('p', '2027-06-10', 8_000, true),
        rent('n', '2027-06-10', 10_000),
        rent('c', '2027-06-10', 1_000, true, { kind: 'ip_copyright', subject: 'COPYRIGHT' }),
      ],
      { year: 2027 },
    )
    expect(r.blockers.map(b => b.type).sort()).toEqual(['proposal', 'rate'])
  })
  it('metoda kasowa: faktura korygująca w dacie korekty, bez blokady za brak zapłaty', () => {
    const r = saleRevenueDate(
      { kind: 'KOR', issue_date: '2027-06-20', sale_date: '2027-03-01', paid_at: null, payment_status: 'unpaid' },
      { cashMethod: true },
    )
    expect(r).toMatchObject({ date: '2027-06-20', unpaidCash: false })
  })
})
