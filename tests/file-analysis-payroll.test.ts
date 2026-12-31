import { describe, expect, test } from 'vitest'
import { runPlan } from '@/lib/file-analysis/engine'
import { briefOf, tableFromRows } from '@/lib/file-analysis/read'
import { FA_LABELS } from '@/lib/file-analysis/texts'
import { planRequestSchema, type Plan } from '@/lib/file-analysis/types'

// Wyłącznie dane fikcyjne: dwie „listy płac zbiorcze” po 40 kolumn i kilka tysięcy wierszy
const HEAD = [
  'Lp',
  'Numer dokumentu',
  'Nazwisko i imię',
  'Data wypłaty',
  ...Array.from({ length: 35 }, (_, i) => `Składnik ${i + 1}`),
  'Do wypłaty',
]

function payroll(n: number, change: (i: number) => number | null): unknown[][] {
  const rows: unknown[][] = [['Lista płac zbiorcza'], HEAD]
  for (let i = 1; i <= n; i++) {
    const amount = change(i)
    if (amount === null) continue
    rows.push([
      i,
      `LP/${String(i).padStart(5, '0')}/2026`,
      `PRACOWNIK ${i} z bardzo długim opisem stanowiska i działu, który ma więcej niż sześćdziesiąt znaków`,
      '10.01.2026',
      ...Array.from({ length: 35 }, (_, k) => (k + i) % 7),
      amount,
    ])
  }
  return rows
}

const t1 = tableFromRows(
  'T1',
  'Lista płac zbiorcza (sPrint) A.XLSX',
  payroll(4379, i => 1000 + i),
)!
// w B brakuje części dokumentów, a dla co 500. kwota jest inna
const t2 = tableFromRows(
  'T2',
  'Lista płac zbiorcza (sPrint) B.XLSX',
  payroll(4379, i => (i > 3185 ? null : i % 500 === 0 ? 1 + i : 1000 + i)),
)!

describe('Analiza plików: porównanie list płac', () => {
  test('zapytanie o plan przechodzi walidację z id firmy w formacie aplikacji', () => {
    const body = {
      company_id: 'company-1779530428120-lnm99bjn8',
      instruction:
        'Porównaj oba pliki po numerze dokumentu i kwocie. Pokaż, czego brakuje w którym pliku i gdzie kwoty się różnią.',
      tables: [briefOf(t1), briefOf(t2)],
      previous: null,
      error: null,
    }
    const parsed = planRequestSchema.safeParse(JSON.parse(JSON.stringify(body)))
    expect(parsed.success).toBe(true)
    expect(t1.columns).toHaveLength(40)
    expect(t2.rows).toHaveLength(3185)
  })

  test('porównanie po numerze dokumentu i kwocie', () => {
    const plan: Plan = {
      start: 'T1',
      steps: [
        {
          op: 'compare',
          with: 'T2',
          keys: [{ a: 'Numer dokumentu', b: 'Numer dokumentu' }],
          values: [{ a: 'Do wypłaty', b: 'Do wypłaty' }],
        },
      ],
      explanation: '',
      title: 'Różnice list płac',
    }
    const r = runPlan(plan, [t1, t2], FA_LABELS)
    expect(r.stats.statuses).toEqual({ [FA_LABELS.different]: 6, [FA_LABELS.onlyA]: 4379 - 3185 })
  })
})
