import { describe, expect, it } from 'vitest'
import { absenceDays, cleanAbsenceInput, hasAbsenceIntent, parseAbsenceDates, rangeLabel } from '@/lib/absences/core'
import { ABSENCE_WORDS as W } from '@/lib/absences/texts'

const T = '2026-12-14'

describe('planowane nieobecności – tekst', () => {
  it('rozpoznaje zwroty w 1. osobie', () => {
    expect(hasAbsenceIntent('Мене не буде з 21 грудня по 04 січня', W)).toBe(true)
    expect(hasAbsenceIntent('Буду відсутня 23.12', W)).toBe(true)
    expect(hasAbsenceIntent('скільки ПДВ сплатити', W)).toBe(false)
  })
  it('daty słownie, przez Nowy Rok', () => {
    expect(parseAbsenceDates('мене не буде з 21 грудня по 04 січня', T, W)).toEqual({
      from: '2026-12-21',
      to: '2027-01-04',
    })
  })
  it('daty z kropkami i myślnikiem', () => {
    expect(parseAbsenceDates('мене не буде 21.12-4.01', T, W)).toEqual({ from: '2026-12-21', to: '2027-01-04' })
    expect(parseAbsenceDates('od 21.12.2026 do 04.01.2027', T, W)).toEqual({ from: '2026-12-21', to: '2027-01-04' })
  })
  it('sam dzień przed pełną datą', () => {
    expect(parseAbsenceDates('мене не буде з 21 по 28 грудня', T, W)).toEqual({
      from: '2026-12-21',
      to: '2026-12-28',
    })
    expect(parseAbsenceDates('мене не буде 28 - 3 січня', T, W)).toEqual({ from: '2026-12-28', to: '2027-01-03' })
  })
  it('jeden dzień', () => {
    expect(parseAbsenceDates('мене не буде 23 грудня', T, W)).toEqual({ from: '2026-12-23', to: '2026-12-23' })
  })
  it('bez dat', () => {
    expect(parseAbsenceDates('мене не буде завтра', T, W)).toBeNull()
    expect(parseAbsenceDates('мене не буде 3 дні', T, W)).toBeNull()
  })
  it('data sprzed ponad 2 miesięcy = przyszły rok', () => {
    expect(parseAbsenceDates('мене не буде 5.02', T, W)).toEqual({ from: '2027-02-05', to: '2027-02-05' })
    expect(parseAbsenceDates('мене не буде 1.12', T, W)).toEqual({ from: '2026-12-01', to: '2026-12-01' })
  })
})

describe('planowane nieobecności – pomocnicze', () => {
  it('etykieta okresu', () => {
    expect(rangeLabel('2026-12-21', '2027-01-04')).toBe('21.12.2026–04.01.2027')
    expect(rangeLabel('2026-12-21', '2026-12-28')).toBe('21.12–28.12')
    expect(rangeLabel('2026-12-23', '2026-12-23')).toBe('23.12')
  })
  it('dni nieobecności w siatce', () => {
    const m = absenceDays(
      [
        {
          id: '1',
          userId: null,
          personName: 'Agnieszka',
          from: '2026-12-30',
          to: '2027-01-02',
          note: null,
          source: 'form',
          createdBy: null,
        },
      ],
      '2026-12-01',
      '2026-12-31',
    )
    expect([...m.keys()]).toEqual(['2026-12-30', '2026-12-31'])
  })
  it('sprawdza dane', () => {
    expect(cleanAbsenceInput({ personName: ' ', from: '2026-12-21' })).toEqual({ ok: false, error: 'name' })
    expect(cleanAbsenceInput({ personName: 'A', from: '2026-12-21', to: '2026-12-20' })).toEqual({
      ok: false,
      error: 'order',
    })
    expect(cleanAbsenceInput({ personName: 'A', from: '2026-02-30' })).toEqual({ ok: false, error: 'dates' })
    expect(cleanAbsenceInput({ personName: 'A', from: '2026-12-21' })).toMatchObject({ ok: true, to: '2026-12-21' })
  })
})
