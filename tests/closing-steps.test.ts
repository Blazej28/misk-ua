import { describe, expect, it } from 'vitest'
import { closingBlockers, closingSteps, nextStep, stepsProgress, type StepFacts } from '@/lib/closing/steps-core'

const base: StepFacts = {
  openMissing: 0,
  czuwanie: 0,
  unbooked: 0,
  photosPending: 0,
  unreadDocs: 0,
  bankTotal: 10,
  bankUncovered: 0,
  bankNeeded: false,
  bankHidden: 0,
  bankStatements: true,
  vatPayer: true,
  jpkGenerated: true,
  jpkSent: true,
  jpkUpo: true,
  obligations: 3,
  obligationsSent: 3,
  closed: true,
}

describe('zamknięcie miesiąca krok po kroku', () => {
  it('wszystko zrobione', () => {
    const s = closingSteps(base, '2026-11')
    expect(s.every(x => x.state === 'done')).toBe(true)
    expect(stepsProgress(s)).toEqual({ done: 6, total: 6 })
    expect(nextStep(s)).toBeNull()
  })

  it('Dalej prowadzi do pierwszego niezrobionego kroku', () => {
    const s = closingSteps({ ...base, unbooked: 4, bankUncovered: 2, closed: false }, '2026-11')
    const n = nextStep(s)!
    expect(n.key).toBe('booked')
    expect(n.href).toBe('/ksef')
    expect(n.detail).toContain('4 рахунки')
    expect(stepsProgress(s)).toEqual({ done: 3, total: 6 })
  })

  it('braki prowadzą do listy braków za ten miesiąc', () => {
    const s = closingSteps({ ...base, openMissing: 5 }, '2026-11')
    expect(nextStep(s)?.href).toBe('/braki?month=2026-11')
    expect(s[0].detail).toContain('5 позицій')
  })

  it('bez VAT i bez banku kroki nie dotyczą i nie liczą się', () => {
    const s = closingSteps({ ...base, vatPayer: false, bankTotal: 0, bankUncovered: 0 }, '2026-11')
    expect(s.find(x => x.key === 'jpk')?.state).toBe('na')
    expect(s.find(x => x.key === 'bank')?.state).toBe('na')
    expect(stepsProgress(s)).toEqual({ done: 4, total: 4 })
  })

  it('JPK zapisany bez wysyłki i część kwot wysłana = w toku', () => {
    const s = closingSteps({ ...base, jpkSent: false, jpkUpo: false, obligationsSent: 1 }, '2026-11')
    expect(s.find(x => x.key === 'jpk')?.state).toBe('partial')
    expect(s.find(x => x.key === 'amounts')?.detail).toBe('Надіслано 1 з 3')
  })

  const state = (f: Partial<StepFacts>, key: string) =>
    closingSteps({ ...base, closed: false, ...f }, '2026-11').find(x => x.key === key)!

  it('UX-07: 2 zdjęcia do sprawdzenia i brak wyciągu → dokumenty, księgowanie i zamknięcie nie są zielone', () => {
    const f = { photosPending: 2, bankTotal: 0, bankNeeded: true, bankStatements: false }
    expect(state(f, 'docs')).toMatchObject({ state: 'todo', detail: 'Фото на перевірку: 2' })
    expect(state(f, 'booked').state).toBe('blocked')
    expect(state(f, 'bank')).toMatchObject({ state: 'unknown', detail: 'Немає виписки та операцій за цей місяць' })
    expect(state(f, 'close')).toMatchObject({
      state: 'blocked',
      detail: 'Спочатку: усі документи, рахунки проведено, банк зіставлено',
    })
  })

  it('UX-07: awaria zapytań to „nie wiadomo”, nie pusta baza', () => {
    const nothing = Object.fromEntries(Object.keys(base).map(k => [k, null])) as unknown as StepFacts
    const s = closingSteps({ ...nothing, bankHidden: 0 }, '2026-11')
    expect(s.every(x => x.state === 'unknown')).toBe(true)
    expect(stepsProgress(s)).toEqual({ done: 0, total: 6 })
    expect(closingBlockers(s).map(b => b.key)).toEqual(['docs', 'booked', 'bank'])
  })

  it('bank: rachunki ukryte przed księgową i wyciąg bez operacji', () => {
    const needed = { bankTotal: 0, bankNeeded: true }
    expect(state({ ...needed, bankHidden: 1 }, 'bank').state).toBe('blocked')
    expect(state({ ...needed, bankStatements: true }, 'bank').state).toBe('done')
    expect(state({ bankNeeded: true, bankHidden: 1 }, 'bank').state).toBe('partial')
    expect(state({ bankTotal: 0, bankNeeded: null }, 'bank').state).toBe('unknown')
    expect(state({ bankTotal: 0 }, 'bank').state).toBe('na')
  })

  it('JPK i kwoty dla klienta nie blokują zamknięcia', () => {
    const s = closingSteps({ ...base, jpkUpo: false, obligations: 0, closed: false }, '2026-11')
    expect(closingBlockers(s)).toEqual([])
    expect(s.find(x => x.key === 'close')?.state).toBe('todo')
  })
})
