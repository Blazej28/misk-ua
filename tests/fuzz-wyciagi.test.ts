import { describe, expect, it } from 'vitest'
import { parseAmount, parseCsv, parseMt940, parseStatement } from '@/lib/bank/parse'
import {
  chance,
  findCounterexample,
  int,
  isCalendarDate,
  nastyString,
  pick,
  seedFromEnv,
  shrinkString,
  type Rng,
} from './fuzz-helpers'

/**
 * import wyciągów (CSV, MT940, camt.053).
 * Każda operacja z parsera ma istniejącą datę i skończoną kwotę w zakresie numeric(15,2) – inaczej zapis wywraca
 * się w bazie (500) albo w findExisting (RangeError: Invalid time value). Wiersz z datą, którego nie da się odczytać,
 * nie może zniknąć bez ostrzeżenia (brak operacji = zła kontrola salda i „bez pokrycia”).
 */

const SEED = seedFromEnv(20261216)
const MAX = 9_999_999_999_999.99

const DATES = [
  '2026-03-29',
  '29.03.2026',
  '2024-02-29',
  '29.02.2025',
  '31.04.2026',
  '2026-13-01',
  '99.99.2026',
  '2026/2/3',
  '20260331',
  '1.1.2026',
]
const AMOUNTS = [
  '100,00',
  '-1 234,56',
  '1.234,56',
  '−50,00',
  '50,00-',
  '(25,00)',
  '0,005',
  '1e400',
  'abc',
  '',
  '99999999999999999,99',
  '1,5',
  '-0,01',
]

function genCsv(r: Rng, withEmpty = true): string {
  const sep = pick(r, [';', ',', '\t'])
  const head = ['Data operacji', 'Tytuł', 'Nadawca/Odbiorca', 'Rachunek kontrahenta', 'Kwota', 'Waluta'].join(sep)
  const rows = Array.from({ length: int(r, 1, 15) }, () =>
    [
      pick(r, DATES),
      chance(r, 0.8) ? `"Przelew ${int(r, 1, 999)}"` : `"${nastyString(r, 3).replace(/"/g, '""')}"`,
      pick(r, ['Jan Kowalski', 'שלום', '😀', '']),
      pick(r, ['27114020040000300201355387', '', 'PL61 1090 1014 0000 0712 1981 2874']),
      `"${pick(r, withEmpty ? AMOUNTS : AMOUNTS.filter(a => a))}"`,
      pick(r, ['PLN', 'EUR', 'JPY', '', 'zł']),
    ].join(sep),
  )
  return [chance(r, 0.3) ? `Rachunek: PL61 1090 1014 0000 0712 1981 2874` : '', head, ...rows].join(
    pick(r, ['\n', '\r\n']),
  )
}

function genMt940(r: Rng): string {
  const lines = [':20:STMT', ':25:/PL61109010140000071219812874', ':28C:1/1', ':60F:C260301PLN1000,00']
  for (let i = 0; i < int(r, 1, 10); i++) {
    const d = pick(r, ['260329', '240229', '250229', '261399', '260431', '260101'])
    const e = pick(r, ['', '0329', '1301', '0102'])
    const a = pick(r, ['100,00', '0,01', '1234,5', '99999999999999999999,99', '5,'])
    lines.push(`:61:${d}${e}${pick(r, ['C', 'D', 'RC', 'RD'])}${a}NTRFNONREF//REF${i}`)
    lines.push(`:86:~20Tytul ${i}~27${pick(r, ['Firma', 'שלום'])}~38PL27114020040000300201355387`)
  }
  lines.push(':62F:C260331PLN0,00', '-')
  return lines.join('\n')
}

function genCamt(r: Rng): string {
  const entries = Array.from({ length: int(r, 1, 6) }, () => {
    const amt = pick(r, ['100.00', '0.01', 'abc', '', '1e400', '-5.00', '12,50'])
    const dt = pick(r, ['2026-03-29', '2026-02-30', '2026-13-01', '2026-03-29T23:30:00+01:00', ''])
    return `<Ntry><Amt Ccy="${pick(r, ['PLN', 'EUR'])}">${amt}</Amt><CdtDbtInd>${pick(r, ['CRDT', 'DBIT'])}</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>${dt}</Dt></BookgDt><AcctSvcrRef>R${int(r, 1, 9999)}</AcctSvcrRef></Ntry>`
  }).join('')
  return `<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>PL61109010140000071219812874</IBAN></Id></Acct>${entries}</Stmt></BkToCstmrStmt></Document>`
}

describe('wyciągi – fuzzing parserów (seed w nazwie testu)', () => {
  it(`2000 plików (CSV/MT940/camt/śmieci): brak wyjątku, data istnieje, kwota skończona i w zakresie; seed ${SEED}`, () => {
    const ce = findCounterexample({
      seed: SEED,
      runs: 2000,
      gen: r => pick(r, [genCsv, genMt940, genCamt, (x: Rng) => nastyString(x, 30)])(r),
      prop: text => {
        const p = parseStatement(text)
        for (const t of p.transactions) {
          if (!isCalendarDate(t.booking_date)) return `${p.format}: data ${t.booking_date}`
          if (!Number.isFinite(t.amount) || Math.abs(t.amount) > MAX || t.amount === 0)
            return `${p.format}: kwota ${t.amount}`
          if (!/^[A-Z]{3}$/.test(t.currency)) return `${p.format}: waluta ${t.currency}`
        }
        return true
      },
      shrink: shrinkString,
    })
    expect(
      ce,
      ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}\nminimalny plik: ${JSON.stringify(ce.minimal)}` : '',
    ).toBeNull()
  })

  it(`wiersz z datą, którego nie przyjęto, daje ostrzeżenie (żadna operacja nie znika po cichu); seed ${SEED + 1}`, () => {
    const ce = findCounterexample({
      seed: SEED + 1,
      runs: 1500,
      gen: r => genCsv(r, false), // pusta kwota to nie operacja – tu tylko wiersze z kwotą
      prop: text => {
        const p = parseCsv(text)
        if (!p.transactions.length) return true // cały plik odrzucony – komunikat i tak jest
        const dataRows = text
          .replace(/\r/g, '')
          .split('\n')
          .filter(l => /^\d{1,4}[-./]\d{1,2}[-./]\d{1,4}|^\d{8}\b/.test(l))
        const skipped = dataRows.length - p.transactions.length
        if (skipped > 0 && !p.warnings.some(w => /pomini|nieprawid|nieczyteln/i.test(w)))
          return `pominięto ${skipped} z ${dataRows.length} wierszy bez ostrzeżenia`
        return true
      },
    })
    expect(ce, ce ? `seed ${ce.seed} run ${ce.run}: ${ce.message}\n${JSON.stringify(ce.minimal)}` : '').toBeNull()
  })
})

describe('wyciągi – przypadki policzone ręcznie', () => {
  it('kwoty: minus z przodu, z tyłu, U+2212 i w nawiasie; separatory tysięcy', () => {
    expect(parseAmount('-1 234,56')).toBe(-1234.56)
    expect(parseAmount('1.234,56')).toBe(1234.56)
    expect(parseAmount('−50,00')).toBe(-50)
    expect(parseAmount('50,00-')).toBe(-50)
    expect(parseAmount('(25,00)')).toBe(-25)
    expect(parseAmount('1e400')).toBeNull()
    expect(parseAmount('abc')).toBeNull()
  })

  it('CSV: 29.02.2024 przyjęty, 29.02.2025 i 31.04.2026 odrzucone z ostrzeżeniem', () => {
    const p = parseCsv(
      [
        'Data operacji;Tytuł;Kwota',
        '29.02.2024;a;10,00',
        '29.02.2025;b;20,00',
        '31.04.2026;c;30,00',
        '01.03.2026;d;−40,00',
      ].join('\n'),
    )
    expect(p.transactions.map(t => [t.booking_date, t.amount])).toEqual([
      ['2024-02-29', 10],
      ['2026-03-01', -40],
    ])
    expect(p.warnings.join(' ')).toMatch(/2 /)
  })

  it('CSV: tytuł z enterem w cudzysłowie nie gubi operacji', () => {
    const p = parseCsv(
      [
        'Data operacji;Opis operacji;Kwota',
        '2026-03-02;"Zapłata za FV/1',
        'i FV/2";-100,00',
        '2026-03-03;"Wpłata";50,00',
      ].join('\n'),
    )
    expect(p.transactions.map(t => [t.booking_date, t.amount, t.title])).toEqual([
      ['2026-03-02', -100, 'Zapłata za FV/1 i FV/2'],
      ['2026-03-03', 50, 'Wpłata'],
    ])
  })

  it('MT940: data waluty 2026-13-99 i kwota ponad 10^13 – bez operacji z nieistniejącą datą/kwotą, z ostrzeżeniem', () => {
    const p = parseMt940(
      [
        ':20:X',
        ':25:/PL61109010140000071219812874',
        ':60F:C260301PLN0,00',
        ':61:2613991399C100,00NTRFNONREF',
        ':86:~20zla data',
        ':61:2603300330D99999999999999999999,99NTRFNONREF',
        ':86:~20za duza kwota',
        ':61:2603310331C12,34NTRFNONREF',
        ':86:~20dobra',
      ].join('\n'),
    )
    expect(p.transactions.map(t => [t.booking_date, t.amount, t.title])).toEqual([['2026-03-31', 12.34, 'dobra']])
    expect(p.warnings.length).toBeGreaterThan(0)
  })

  it('camt.053: kwota „abc” i data 2026-02-30 – pominięte z ostrzeżeniem, nie NaN w kwocie', () => {
    const p = parseStatement(
      '<Document><BkToCstmrStmt><Stmt><Ntry><Amt Ccy="EUR">abc</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-03-02</Dt></BookgDt></Ntry>' +
        '<Ntry><Amt Ccy="EUR">5.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-02-30</Dt></BookgDt></Ntry>' +
        '<Ntry><Amt Ccy="EUR">7.50</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-03-03</Dt></BookgDt></Ntry></Stmt></BkToCstmrStmt></Document>',
    )
    expect(p.transactions.map(t => [t.booking_date, t.amount, t.currency])).toEqual([['2026-03-03', -7.5, 'EUR']])
    expect(p.warnings.length).toBeGreaterThan(0)
  })
})
