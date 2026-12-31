import { describe, expect, it } from 'vitest'
import { advanceBreakdown, calcInvoice, subtractBreakdown, sumBreakdown, type CalcFrom } from '@/lib/invoicing/calc'
import { fxSettlement } from '@/lib/invoicing/fx-settlement'
import { round2 } from '@/lib/utils'
import {
  chance,
  divRoundHalfAway,
  findCounterexample,
  int,
  pick,
  seedFromEnv,
  shrinkArray,
  toCents,
  type Rng,
} from './fuzz-helpers'

/**
 * niezmienniki faktury liczone NIEZALEŻNIE (BigInt, grosze),
 * nie funkcją testowaną. Art. 106e ust. 10 ustawy o VAT: podatek od sumy wartości w stawce; zaokrąglenie
 * połówki groszy w górę (od zera). Kwoty skrajne: ułamki groszy, ujemne (korekty, rabaty), do 10^11 zł.
 */

const SEED = seedFromEnv(20261216)

const RATE_PCT: Record<string, number> = {
  '23': 23,
  '8': 8,
  '5': 5,
  '0 KR': 0,
  '0 WDT': 0,
  '0 EX': 0,
  zw: 0,
  'np I': 0,
  'np II': 0,
  oo: 0,
  marza: 0,
  '22': 22,
  '7': 7,
  '4': 4,
  '3': 3,
  'OSS 19': 19,
  'OSS 27': 27,
  'OSS 8.5': 8.5,
}
const RATES = Object.keys(RATE_PCT)

interface GenItem {
  /** ilość × 1000 (do 3 miejsc po przecinku) */
  q1000: bigint
  /** cena w groszach */
  pCents: bigint
  disc: number
  vat_rate: string
}

function genItems(r: Rng): GenItem[] {
  const n = int(r, 1, 12)
  const big = chance(r, 0.15)
  return Array.from({ length: n }, () => ({
    q1000: BigInt(pick(r, [1000, 500, 1250, 333, 1, 1_000_000, int(r, 1, 100_000)])),
    pCents: BigInt(
      big ? int(r, -1e6, 1e6) * 100_000 : pick(r, [1, 5, 99, 100, 12345, -500, int(r, -1_000_000, 100_000_000)]),
    ),
    disc: pick(r, [0, 0, 0, 5, 10, 33, 100]),
    vat_rate: pick(r, RATES),
  }))
}

const toInput = (it: GenItem) => ({
  quantity: (Number(it.q1000) / 1000).toString(),
  unit_price: (Number(it.pCents) / 100).toFixed(2),
  discount_pct: it.disc,
  vat_rate: it.vat_rate,
})

/** Wartość pozycji w groszach: q × p × (100 − rabat)/100, zaokrąglona połówką od zera. */
const baseCents = (it: GenItem) =>
  divRoundHalfAway(it.q1000 * it.pCents * BigInt(100 - it.disc), BigInt(1000) * BigInt(100))
/** Podatek w groszach dla stawki z ułamkiem (8,5%): procent × 10. */
const vatFromNet = (net: bigint, pct: number) => divRoundHalfAway(net * BigInt(Math.round(pct * 10)), BigInt(1000))
const vatFromGross = (gross: bigint, pct: number) =>
  divRoundHalfAway(gross * BigInt(Math.round(pct * 10)), BigInt(1000) + BigInt(Math.round(pct * 10)))

function reference(items: GenItem[], from: CalcFrom) {
  const groups = new Map<string, bigint>()
  for (const it of items) groups.set(it.vat_rate, (groups.get(it.vat_rate) ?? BigInt(0)) + baseCents(it))
  const rows = new Map<string, { net: bigint; vat: bigint; gross: bigint }>()
  for (const [rate, sum] of groups) {
    const pct = RATE_PCT[rate]
    if (from === 'net') {
      const vat = vatFromNet(sum, pct)
      rows.set(rate, { net: sum, vat, gross: sum + vat })
    } else {
      const vat = vatFromGross(sum, pct)
      rows.set(rate, { net: sum - vat, vat, gross: sum })
    }
  }
  return rows
}

describe('calcInvoice – właściwości względem niezależnej arytmetyki groszowej', () => {
  for (const from of ['net', 'gross'] as const) {
    it(`od ${from === 'net' ? 'netto' : 'brutto'}: 4000 faktur, seed ${SEED}`, () => {
      const ce = findCounterexample({
        seed: SEED + (from === 'net' ? 0 : 7),
        runs: 4000,
        gen: genItems,
        prop: items => {
          const c = calcInvoice(items.map(toInput), from)
          const ref = reference(items, from)
          for (const row of c.breakdown) {
            const code = row.rate === 'OSS 8.5' ? 'OSS 8.5' : row.rate
            const e = ref.get(code)
            if (!e) return `nieoczekiwana stawka ${row.rate}`
            if (toCents(row.net) !== e.net) return `${row.rate} netto ${row.net} ≠ ${e.net}`
            if (toCents(row.vat) !== e.vat) return `${row.rate} VAT ${row.vat} ≠ ${e.vat}`
            if (toCents(row.gross) !== e.gross) return `${row.rate} brutto ${row.gross} ≠ ${e.gross}`
          }
          if (c.breakdown.length !== ref.size) return 'liczba stawek'
          // pozycje: netto + VAT = brutto, suma pozycji w stawce = wiersz stawki
          for (const it of c.items) if (toCents(it.net) + toCents(it.vat) !== toCents(it.gross)) return 'pozycja n+v≠b'
          const tot = { net: BigInt(0), vat: BigInt(0), gross: BigInt(0) }
          for (const r of ref.values()) {
            tot.net += r.net
            tot.vat += r.vat
            tot.gross += r.gross
          }
          if (
            toCents(c.net_total) !== tot.net ||
            toCents(c.vat_total) !== tot.vat ||
            toCents(c.gross_total) !== tot.gross
          )
            return `sumy dokumentu ${c.net_total}/${c.vat_total}/${c.gross_total}`
          const itemsVat = c.items.reduce((s, x) => s + toCents(x.vat), BigInt(0))
          if (itemsVat !== tot.vat) return `suma VAT pozycji ${itemsVat} ≠ ${tot.vat}`
          return true
        },
        shrink: shrinkArray,
      })
      expect(
        ce,
        ce
          ? `seed ${ce.seed} run ${ce.run}: ${ce.message}\nminimalny: ${JSON.stringify(ce.minimal, (_, v) => (typeof v === 'bigint' ? v.toString() : v))}`
          : '',
      ).toBeNull()
    })
  }

  it(`waluty (EUR/USD/CHF/GBP/JPY/HUF): VAT w PLN = zaokrąglenie(VAT × kurs) w każdej stawce, suma = vat_total_pln; seed ${SEED + 2}`, () => {
    // kurs z 4–6 miejscami (JPY 0,0265, HUF 0,010812 – waluty bez groszy / z małym kursem)
    const ce = findCounterexample({
      seed: SEED + 2,
      runs: 2000,
      gen: r => ({
        items: genItems(r),
        rate1e6: BigInt(pick(r, [4_321_500, 3_987_600, 26_500, 10_812, 5_012_300, 4_500_000])),
      }),
      prop: ({ items, rate1e6 }) => {
        const c = calcInvoice(items.map(toInput), 'net', Number(rate1e6) / 1e6)
        let sum = BigInt(0)
        for (const row of c.breakdown) {
          const e = divRoundHalfAway(toCents(row.vat) * rate1e6, BigInt(1_000_000))
          if (toCents(row.vat_pln ?? NaN) !== e) return `${row.rate}: vat_pln ${row.vat_pln} ≠ ${e}`
          sum += e
        }
        return toCents(c.vat_total_pln ?? NaN) === sum ? true : `vat_total_pln ${c.vat_total_pln} ≠ ${sum}`
      },
    })
    expect(ce, ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}` : '').toBeNull()
  })

  it(`korekta: przed + (po − przed) = po w każdej stawce; zaliczki sumują się do kwoty zaliczki; seed ${SEED + 3}`, () => {
    const ce = findCounterexample({
      seed: SEED + 3,
      runs: 2000,
      gen: r => ({ before: genItems(r), after: genItems(r), adv: int(r, 1, 50_000_000) }),
      prop: ({ before, after, adv }) => {
        const b = calcInvoice(before.map(toInput), 'net', 4.3)
        const a = calcInvoice(after.map(toInput), 'net', 4.3)
        const diff = subtractBreakdown(a.breakdown, b.breakdown, true)
        for (const row of a.breakdown) {
          const d = diff.find(x => x.rate === row.rate)!
          const p = b.breakdown.find(x => x.rate === row.rate)
          for (const k of ['net', 'vat', 'gross', 'vat_pln'] as const)
            if (toCents((p?.[k] as number) ?? 0) + toCents(d[k] as number) !== toCents(row[k] as number))
              return `${row.rate}.${k}: przed ${p?.[k]} + różnica ${d[k]} ≠ po ${row[k]}`
        }
        const positive = a.breakdown.filter(x => x.gross > 0)
        const orderGross = positive.reduce((s, x) => s + x.gross, 0)
        if (orderGross <= 0) return true
        const advance = Math.min(adv / 100, orderGross)
        const rows = advanceBreakdown(positive, advance)
        const s = sumBreakdown(rows)
        if (toCents(s.gross) !== toCents(advance)) return `zaliczka ${s.gross} ≠ ${advance}`
        for (const x of rows) if (toCents(x.net) + toCents(x.vat) !== toCents(x.gross)) return 'zaliczka n+v≠b'
        return true
      },
    })
    expect(ce, ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}` : '').toBeNull()
  })

  it('przykłady policzone ręcznie (art. 106e ust. 10 – podatek od sumy w stawce)', () => {
    // 3 × 0,33 zł netto 23%: suma 0,99 → VAT 0,2277 → 0,23 (nie 3 × 0,08 = 0,24)
    const a = calcInvoice(
      [0, 1, 2].map(() => ({ quantity: 1, unit_price: 0.33, vat_rate: '23' })),
      'net',
    )
    expect([a.net_total, a.vat_total, a.gross_total]).toEqual([0.99, 0.23, 1.22])
    // od brutto: 100 zł brutto 8% → VAT 100 × 8/108 = 7,4074 → 7,41; netto 92,59
    const b = calcInvoice([{ quantity: 1, unit_price: 100, vat_rate: '8' }], 'gross')
    expect([b.net_total, b.vat_total, b.gross_total]).toEqual([92.59, 7.41, 100])
    // połówka grosza: 0,50 zł netto 5% = 0,025 → 0,03
    expect(calcInvoice([{ quantity: 1, unit_price: 0.5, vat_rate: '5' }], 'net').vat_total).toBe(0.03)
    // korekta in minus: −0,50 × 5% = −0,025 → −0,03 (połówka od zera)
    expect(calcInvoice([{ quantity: 1, unit_price: -0.5, vat_rate: '5' }], 'net').vat_total).toBe(-0.03)
    // EUR po kursie 4,2654: VAT 23 EUR → 98,1042 → 98,10 zł
    expect(calcInvoice([{ quantity: 1, unit_price: 100, vat_rate: '23' }], 'net', 4.2654).vat_total_pln).toBe(98.1)
    // JPY 10 000 po 0,0265: VAT 2300 JPY → 60,95 zł
    expect(calcInvoice([{ quantity: 1, unit_price: 10000, vat_rate: '23' }], 'net', 0.0265).vat_total_pln).toBe(60.95)
  })
})

describe('połówka grosza w iloczynie (float gubił ją w ~12% przypadków)', () => {
  it('VAT 25 EUR × 4,2654 = 106,635 → 106,64 zł (było 106,63); 1 × 0,10 zł z rabatem 65% = 0,035 → 0,04 (było 0,03)', () => {
    const eur = calcInvoice([{ quantity: 1, unit_price: 108.7, vat_rate: '23' }], 'net', 4.2654)
    // 108,70 × 23% = 25,001 → 25,00 EUR; 25,00 × 4,2654 = 106,635 → 106,64
    expect(eur.vat_total).toBe(25)
    expect(eur.vat_total_pln).toBe(106.64)
    expect(calcInvoice([{ quantity: 1, unit_price: 0.1, discount_pct: 65, vat_rate: 'zw' }], 'net').net_total).toBe(
      0.04,
    )
    expect(calcInvoice([{ quantity: 3, unit_price: 0.3, discount_pct: 5, vat_rate: 'zw' }], 'net').net_total).toBe(0.86)
  })
  it('VAT od brutto 4% (taxi): 0,13 zł brutto → VAT 0,005 → 0,01, netto 0,12', () => {
    const r = calcInvoice([{ quantity: 1, unit_price: 0.13, vat_rate: '4' }], 'gross')
    expect([r.net_total, r.vat_total, r.gross_total]).toEqual([0.12, 0.01, 0.13])
  })
  it('różnice kursowe: 25 EUR po 4,2654 = 106,64 zł', () => {
    const s = fxSettlement(4.2654, [{ amount: 25, payment_date: '2026-03-02', exchange_rate: 4.3654 }])
    // 25 × 4,3654 = 109,135 → 109,14; różnica 109,14 − 106,64 = 2,50
    expect(s.rows[0]).toMatchObject({ invoice_home_amount: 106.64, home_amount: 109.14, diff: 2.5 })
  })
  it('round2 dla kwot ≥ 10^19 nie daje NaN', () => {
    expect(round2(1e19)).toBe(1e19)
    expect(round2(-1e21)).toBe(-1e21)
  })
})
