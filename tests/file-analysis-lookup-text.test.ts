import { describe, expect, test } from 'vitest'
import { runPlan } from '@/lib/file-analysis/engine'
import { stepLabel, FA_LABELS } from '@/lib/file-analysis/texts'
import { planSchema, type DataTable, type Plan } from '@/lib/file-analysis/types'

// Wyłącznie dane fikcyjne. Układ jak u klientki: u góry płace brutto wg nazwisk,
// niżej wiersze ZUS, w których nazwisko jest tylko w opisie.
const sheet: DataTable = {
  id: 'T1',
  name: 'place.xlsx – Arkusz1',
  columns: ['Opis', 'Kwota'],
  rows: [
    ['Kowalski Jan', 8000],
    ['Nowak Anna', 6500],
    ['Wiśniewska Ewa', 5000],
    ['Razem płace', 19500],
    ['ZUS pracodawcy – Jan Kowalski 11/2026', 1648],
    ['Składki ZUS KOWALSKI JAN (pracownik)', 1096.8],
    ['ZUS Nowak A.', 1339],
    ['ZUS – Zieliński Piotr', 500],
    ['Razem ZUS', 4583.8],
  ],
}

const plan = (steps: Plan['steps']): Plan => planSchema.parse({ start: 'T1', steps, explanation: '', title: 't' })

describe('lookup po nazwisku w opisie (match "text")', () => {
  const steps: Plan['steps'] = [
    {
      op: 'filter',
      all: [
        { col: 'Opis', op: 'contains', value: 'ZUS' },
        { col: 'Opis', op: 'not_contains', value: 'Razem' },
      ],
    },
    { op: 'save', as: 'ZUS' },
    { op: 'use', table: 'T1' },
    {
      op: 'filter',
      all: [
        { col: 'Opis', op: 'not_contains', value: 'ZUS' },
        { col: 'Opis', op: 'not_contains', value: 'Razem' },
      ],
    },
    { op: 'lookup', from: 'ZUS', keys: [{ a: 'Opis', b: 'Opis' }], cols: ['Kwota'], match: 'text' },
    {
      op: 'rename',
      map: [
        { from: 'Opis', to: 'Osoba' },
        { from: 'Kwota', to: 'Brutto' },
        { from: 'Kwota (2)', to: 'ZUS' },
      ],
    },
    { op: 'total' },
  ]

  test('każda osoba z brutto i sumą ZUS; nazwisko w dowolnej kolejności, wielkości liter i bez polskich znaków', () => {
    const r = runPlan(plan(steps), [sheet], FA_LABELS)
    const s = r.sheets[0]
    expect(s.columns).toEqual(['Osoba', 'Brutto', 'ZUS'])
    expect(s.rows).toEqual([
      ['Kowalski Jan', 8000, 2744.8],
      ['Nowak Anna', 6500, 1339], // samo nazwisko wystarcza, gdy jest jedna Nowak
      ['Wiśniewska Ewa', 5000, null],
      [FA_LABELS.total, 19500, 4083.8],
    ])
    // ZUS Zielińskiego nie pasuje do nikogo – zgłoszone, nie dopisane po cichu
    expect(r.warnings).toContain('lookup_unused:1')
    expect(r.warnings).toContain('lookup:1')
  })

  test('wiersz pasujący do kilku osób nie jest przypisany nikomu', () => {
    const t: DataTable = {
      ...sheet,
      rows: [
        ['Kowalski Jan', 8000],
        ['Kowalski Piotr', 7000],
        ['ZUS Kowalski', 100],
        ['ZUS Kowalski Piotr', 200],
      ],
    }
    const r = runPlan(plan(steps.slice(0, 5)), [t], FA_LABELS)
    expect(r.sheets[0].rows.map(x => x[2])).toEqual([null, 200])
    expect(r.warnings).toContain('lookup_ambiguous:1')
  })

  test('dotychczasowy lookup bez zmian, fn "sum" sumuje dokładne dopasowania', () => {
    const t: DataTable[] = [
      { id: 'T1', name: 'a', columns: ['Nr'], rows: [['A'], ['B']] },
      {
        id: 'T2',
        name: 'b',
        columns: ['Nr', 'Kwota'],
        rows: [
          ['A', 1],
          ['A', 2],
          ['b', 5],
        ],
      },
    ]
    const first = runPlan(
      {
        start: 'T1',
        steps: [{ op: 'lookup', from: 'T2', keys: [{ a: 'Nr', b: 'Nr' }], cols: ['Kwota'] }],
        explanation: '',
        title: 't',
      },
      t,
      FA_LABELS,
    )
    expect(first.sheets[0].rows).toEqual([
      ['A', 1],
      ['B', 5],
    ])
    const sum = runPlan(
      {
        start: 'T1',
        steps: [{ op: 'lookup', from: 'T2', keys: [{ a: 'Nr', b: 'Nr' }], cols: ['Kwota'], fn: 'sum' }],
        explanation: '',
        title: 't',
      },
      t,
      FA_LABELS,
    )
    expect(sum.sheets[0].rows).toEqual([
      ['A', 3],
      ['B', 5],
    ])
  })

  test('opis kroku dla sprawdzenia', () => {
    expect(stepLabel(steps[4], id => id)).toContain('Opis')
  })
})
