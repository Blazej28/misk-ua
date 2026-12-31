import { describe, expect, test } from 'vitest'
import { runPlan } from '@/lib/file-analysis/engine'
import { autoFlatten, briefOf, suggestBlocks, tableFromRows } from '@/lib/file-analysis/read'
import { fallbackPayrollCompare } from '@/lib/file-analysis/plan-ai'
import { FA_LABELS } from '@/lib/file-analysis/texts'
import { planSchema, type Plan } from '@/lib/file-analysis/types'

// Wyłącznie dane fikcyjne. Układ jak „Lista płac zbiorcza” z programu kadrowo-płacowego: blok kilku wierszy
// na listę, nazwisko nad listami danej osoby, „Podsumowanie:” po ostatniej liście osoby.
type Cells = Record<number, string | number>
const W = 40
const row = (c: Cells) => Array.from({ length: W }, (_, i) => c[i] ?? null)

interface Lista {
  nr: string
  elementy: [string, number][]
  e: number
  zal: number
  zdr: number
}

function block(lp: number, l: Lista): unknown[][] {
  const brutto = l.elementy.reduce((s, [, v]) => s + v, 0)
  const netto = Math.round((brutto - l.e - l.zal - l.zdr) * 100) / 100
  const el = l.elementy.map(([n, v]) => ({ 6: n, 9: v }))
  return [
    row({ ...el[0], 18: 'E', 21: l.e, 23: 'E', 27: l.e, 30: 'Zal.', 31: l.zal, 35: 'Suma:', 39: netto }),
    row({ 0: `${lp}.`, 1: l.nr }),
    row({ ...(el[1] ?? {}), 18: 'R', 21: 0, 23: 'R', 27: 0, 30: 'Zdr.', 31: l.zdr, 35: 'ROR:', 39: 0 }),
    row({ 6: 'Suma:', 9: brutto, 14: 0, 18: 'C', 21: 0, 23: 'W', 27: 0, 30: 'K', 31: 250, 35: 'Got.:', 39: netto }),
    row({ 23: 'FP', 27: 0, 30: 'U', 31: 0 }),
    row({ 18: 'FEP', 27: 0 }),
    row({ 18: l.e, 23: l.e, 35: 'Podpis' }),
    row({ 18: 'PPK P', 21: 0, 23: 'PPK P', 27: 0 }),
    row({ 18: 0, 23: 0 }),
    row({}),
  ]
}

function printout(people: { name: string; listy: Lista[] }[]): unknown[][] {
  const out: unknown[][] = [
    row({ 15: 'PRZYKŁADOWY ZAKŁAD' }),
    row({ 0: 'Lista płac zbiorcza' }),
    row({
      0: 'Lp.',
      1: 'Pracownik [Akronim]\nLista płac\nStawka *',
      6: 'Elementy wypłaty',
      9: 'Opodat.',
      14: 'Nieopodat.',
      18: 'Skł. ubezp.',
      23: 'Skł. płatnika',
      29: 'Zal. pod., Zdrow., Koszty,\nUlga pod.',
      34: 'Do wypłaty',
    }),
  ]
  let lp = 0
  for (const p of people) {
    out.push(row({ 1: p.name }), row({ 1: '5 000,00 PLN / mies.' }))
    for (const l of p.listy) out.push(...block(++lp, l))
    const sum = p.listy.reduce((s, l) => s + l.elementy.reduce((x, [, v]) => x + v, 0), 0)
    out.push(row({ 6: 'Podsumowanie:', 9: sum, 14: 0 }), row({ 34: 'Suma:', 39: sum }), row({ 34: 'Got.:', 39: sum }))
  }
  return out
}

const L1: Lista = {
  nr: 'E2/12/2025/*',
  elementy: [
    ['wynagr.zasad./m', 5000],
    ['wysługa', 500],
  ],
  e: 536.8,
  zal: 300,
  zdr: 420,
}
const L2: Lista = { nr: 'U/2026/04/*', elementy: [['zlecenie', 800]], e: 78.08, zal: 68, zdr: 63.89 }
const L3: Lista = { nr: 'E2/01/2026/*', elementy: [['wynagr.zasad./m', 4000]], e: 390.4, zal: 200, zdr: 330 }

const a = tableFromRows(
  'T1',
  'Lista A.XLSX',
  printout([
    { name: 'Kowalska Anna [KOWALSKA]', listy: [L1, L2] },
    { name: 'Nowak Jan [NOWAK]', listy: [L3] },
  ]),
)!
const b = tableFromRows(
  'T2',
  'Lista B.XLSX',
  printout([
    // inna kwota wysługi i zaliczki na pierwszej liście, brak listy zlecenia, Nowak bez zmian
    {
      name: 'Kowalska Anna [KOWALSKA]',
      listy: [
        {
          ...L1,
          elementy: [
            ['wynagr.zasad./m', 5000],
            ['wysługa', 450],
          ],
          zal: 290,
        },
      ],
    },
    { name: 'Nowak Jan [NOWAK]', listy: [L3] },
  ]),
)!

const PERSON = 'Pracownik [Akronim] Lista płac Stawka *'
const flatten = {
  op: 'blocks' as const,
  start: [{ col: 'Do wypłaty (AJ)', op: 'eq' as const, value: 'Suma:' }],
  stop: [{ col: 'Elementy wypłaty', op: 'eq' as const, value: 'Podsumowanie:' }],
  carry: [{ col: PERSON, as: 'Pracownik', when: { col: PERSON, op: 'contains' as const, value: '[' } }],
  fields: [{ col: PERSON, as: 'Lista płac', when: { col: 'Lp.', op: 'not_empty' as const } }],
}

describe('Analiza plików: wydruk blokowy listy płac', () => {
  test('nagłówek i kolumny jak w podglądzie', () => {
    expect(a.columns.slice(0, 2)).toEqual(['Lp.', PERSON])
    expect(a.columns[6]).toBe('Elementy wypłaty')
    expect(a.columns[35]).toBe('AJ')
  })

  test('spłaszczenie: jeden wiersz na listę, składniki jako kolumny', () => {
    const plan: Plan = {
      start: 'T1',
      steps: [{ ...flatten, start: [{ col: 'AJ', op: 'eq', value: 'Suma:' }] }],
      explanation: '',
      title: 't',
    }
    expect(planSchema.safeParse(plan).success).toBe(true)
    const s = runPlan(plan, [a, b], FA_LABELS).sheets[0]
    expect(s.rows).toHaveLength(3)
    const col = (n: string) => s.columns.indexOf(n)
    expect(s.columns).toEqual(
      expect.arrayContaining([
        'Pracownik',
        'Lista płac',
        'Elementy wypłaty: wynagr.zasad./m',
        'Elementy wypłaty: wysługa',
        'Elementy wypłaty: Suma',
        'Skł. ubezp.: E',
        'Skł. płatnika: E',
        'Zal.',
        'Zdr.',
        'K',
        'Do wypłaty: Suma',
        'Skł. ubezp.: razem (E–FEP)',
      ]),
    )
    const first = s.rows[0]
    expect(first[col('Pracownik')]).toBe('Kowalska Anna [KOWALSKA]')
    expect(first[col('Lista płac')]).toBe('E2/12/2025/*')
    expect(first[col('Elementy wypłaty: Suma')]).toBe(5500)
    expect(first[col('Zal.')]).toBe(300)
    // „Podsumowanie:” osoby nie wpada do ostatniej listy
    expect(s.rows[1][col('Elementy wypłaty: Suma')]).toBe(800)
    expect(s.rows[2][col('Pracownik')]).toBe('Nowak Jan [NOWAK]')
  })

  test('porównanie obu list po pracowniku i liście we wszystkich pozycjach', () => {
    const start = [{ col: 'AJ', op: 'eq' as const, value: 'Suma:' }]
    const plan: Plan = {
      start: 'T2',
      steps: [
        { ...flatten, start },
        { op: 'save', as: 'B' },
        { op: 'use', table: 'T1' },
        { ...flatten, start },
        {
          op: 'compare',
          with: 'B',
          keys: [
            { a: 'Pracownik', b: 'Pracownik' },
            { a: 'Lista płac', b: 'Lista płac' },
          ],
          all_values: true,
          long: true,
        },
      ],
      explanation: '',
      title: 't',
    }
    expect(planSchema.safeParse(plan).success).toBe(true)
    const s = runPlan(plan, [a, b], FA_LABELS).sheets[0]
    expect(s.columns).toEqual(['Pracownik', 'Lista płac', 'Pozycja', 'Plik A', 'Plik B', 'Різниця', 'Статус'])
    const diffs = s.rows.filter(r => r[6] === FA_LABELS.different).map(r => [r[2], r[5]])
    expect(diffs).toEqual(
      expect.arrayContaining([
        ['Elementy wypłaty: wysługa', 50],
        ['Elementy wypłaty: Suma', 50],
        ['Zal.', 10],
      ]),
    )
    expect(s.rows.some(r => r[1] === 'U/2026/04/*' && r[6] === FA_LABELS.onlyA)).toBe(true)
    expect(s.rows.some(r => r[0] === 'Nowak Jan [NOWAK]')).toBe(false)
  })

  test('opis tabeli dla AI pokazuje powtarzające się opisy (bez nazwisk)', () => {
    const many = tableFromRows(
      'T3',
      'Lista C.XLSX',
      printout(['A', 'B', 'C', 'D'].map(x => ({ name: `Osoba ${x} [OSOBA${x}]`, listy: [L1, L3] }))),
    )!
    const br = briefOf(many)
    expect(br.sample.length).toBeGreaterThan(30)
    const el = br.labels?.find(l => l.col === 'Elementy wypłaty')
    expect(el?.top.map(t => t[0])).toEqual(expect.arrayContaining(['Suma:', 'Podsumowanie:']))
    expect(JSON.stringify(br.labels)).not.toContain('OSOBAA')
    expect(br.blockStart).toEqual({ col: 'AJ', value: 'Suma:', count: 8 })
  })

  test('wydruk rozkładany od razu przy wczytaniu i porównanie bez pytań', () => {
    expect(suggestBlocks(a)).toMatchObject({
      start: [{ col: 'AJ', value: 'Suma:' }],
      stop: [{ col: 'Elementy wypłaty', value: 'Podsumowanie:' }],
      carry: [{ as: 'Pracownik' }],
      fields: [{ as: 'Lista płac' }],
    })
    const fa = autoFlatten(a, FA_LABELS)
    const fb = autoFlatten(b, FA_LABELS)
    expect(fa.flattened).toBe(3)
    expect(fa.columns.slice(0, 2)).toEqual(['Pracownik', 'Lista płac'])
    // zwykła tabela zostaje bez zmian
    const plain = tableFromRows('T9', 'x.csv', [
      ['Nr', 'Kwota'],
      ['FV/1', 10],
      ['FV/2', 20],
    ])!
    expect(autoFlatten(plain, FA_LABELS)).toBe(plain)

    const plan = fallbackPayrollCompare(
      [briefOf(fa), briefOf(fb)],
      'Porównaj oba pliki po numerze dokumentu i kwocie. Pokaż, czego brakuje w którym pliku i gdzie kwoty się różnią.',
    )!
    expect(planSchema.safeParse(plan).success).toBe(true)
    const s = runPlan(plan, [fa, fb], FA_LABELS).sheets[0]
    expect(s.rows.map(r => [r[1], r[2], r[5], r[6]])).toEqual(
      expect.arrayContaining([
        ['E2/12/2025/*', 'Elementy wypłaty: wysługa', 50, FA_LABELS.different],
        ['U/2026/04/*', FA_LABELS.wholeKey, null, FA_LABELS.onlyA],
      ]),
    )
    expect(fallbackPayrollCompare([briefOf(fa), briefOf(fb)], 'zsumuj składki')).toBeNull()
  })
})
