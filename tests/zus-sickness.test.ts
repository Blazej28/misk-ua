import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { KEDU_XSD, xsdErrors } from './helpers/xsd'
import { benefitBase, clipToMonth, employerDaysLimit, splitSickLeave } from '@/lib/hr/sickness'
import {
  buildDraEmployer,
  buildKedu,
  buildRca,
  buildRsa,
  employerTotals,
  workerContributions,
  type DraEmployerInput,
} from '@/lib/zus/kedu'
import { collectSickness } from '@/lib/zus/sickness-data'
import { collectRcaPersons } from '@/lib/zus/employer-data'

describe('Zwolnienie lekarskie: podział i kwoty', () => {
  it('podstawa: średnia minus 13,71%', () => {
    expect(benefitBase([6000, 6000, 0])).toBe(5177.4)
  })

  it('limit 33 dni, a 14 dni od roku po 50. urodzinach', () => {
    expect(employerDaysLimit('1976-05-01', 2026)).toBe(33)
    expect(employerDaysLimit('1975-05-01', 2026)).toBe(14)
    expect(employerDaysLimit(null, 2026)).toBe(33)
  })

  it('przekroczenie limitu: część 331 płatnika i zasiłek 313 z ZUS', () => {
    const parts = splitSickLeave({
      from: '2026-11-20',
      to: '2026-12-09',
      cause: 'standard',
      base: 3000,
      usedDays: 25,
      limit: 33,
      paysBenefits: false,
    })
    expect(parts).toEqual([
      { code: '331', from: '2026-11-20', to: '2026-11-27', days: 8, rate: 80, amount: 640, paidBy: 'payer' },
      { code: '313', from: '2026-11-28', to: '2026-12-09', days: 12, rate: 80, amount: 960, paidBy: 'zus' },
    ])
  })

  it('ciąża 100%, wypadek przy pracy od razu 314, kod C bez 5 pierwszych dni', () => {
    expect(
      splitSickLeave({
        from: '2026-03-01',
        to: '2026-03-10',
        cause: 'pregnancy',
        base: 3000,
        usedDays: 0,
        limit: 33,
        paysBenefits: false,
      })[0].amount,
    ).toBe(1000)
    const acc = splitSickLeave({
      from: '2026-03-01',
      to: '2026-03-10',
      cause: 'work_accident',
      base: 3000,
      usedDays: 0,
      limit: 33,
      paysBenefits: true,
    })
    expect(acc).toEqual([
      { code: '314', from: '2026-03-01', to: '2026-03-10', days: 10, rate: 100, amount: 1000, paidBy: 'payer' },
    ])
    expect(
      splitSickLeave({
        from: '2026-03-01',
        to: '2026-03-10',
        cause: 'standard',
        base: 3000,
        usedDays: 0,
        limit: 33,
        paysBenefits: false,
        letter: 'C',
      })[0].amount,
    ).toBe(400)
  })

  it('okres przycięty do miesiąca', () => {
    expect(clipToMonth('2026-11-28', '2026-12-09', '2026-11')).toEqual({ from: '2026-11-28', to: '2026-11-30' })
    expect(clipToMonth('2026-11-28', '2026-12-09', '2026-10')).toBeNull()
  })
})

function fake(tables: Record<string, unknown[]>): SupabaseClient {
  const q = (t: string) => {
    const chain: Record<string, unknown> = {}
    const filters: ((r: Record<string, unknown>) => boolean)[] = []
    chain.select = () => chain
    chain.eq = (c: string, v: unknown) => (filters.push(r => r[c] === v), chain)
    chain.neq = () => chain
    chain.order = () => chain
    chain.range = () => chain
    chain.in = (c: string, v: unknown[]) => (filters.push(r => v.includes(r[c])), chain)
    chain.gte = (c: string, v: string) => (filters.push(r => String(r[c] ?? '') >= v), chain)
    chain.lt = (c: string, v: string) => (filters.push(r => String(r[c] ?? '') < v && r[c] != null), chain)
    chain.not = (c: string) => (filters.push(r => r[c] != null), chain)
    chain.or = () => (filters.push(r => r.paid_by == null || r.paid_by === 'zus'), chain)
    chain.then = (res: (v: { data: unknown[] }) => unknown) =>
      Promise.resolve({
        data: (tables[t] ?? []).filter(r => filters.every(f => f(r as Record<string, unknown>))),
      }).then(res)
    return chain
  }
  return { from: (t: string) => q(t) } as unknown as SupabaseClient
}

const EMP = '11111111-1111-4111-8111-111111111111'
const absences = [
  {
    company_id: 'c1',
    employee_id: EMP,
    rsa_code: '331',
    start_date: '2026-11-20',
    end_date: '2026-11-27',
    days_count: 8,
    amount: 640,
    paid_by: 'payer',
    paid_on: '2026-12-10',
    status: 'approved',
  },
  {
    company_id: 'c1',
    employee_id: EMP,
    rsa_code: '313',
    start_date: '2026-11-28',
    end_date: '2026-12-09',
    days_count: 12,
    amount: 960,
    paid_by: 'zus',
    paid_on: null,
    status: 'approved',
  },
  {
    company_id: 'c1',
    employee_id: EMP,
    rsa_code: '111',
    start_date: '2026-12-20',
    end_date: '2026-12-22',
    days_count: 3,
    amount: null,
    paid_by: null,
    paid_on: null,
    status: 'approved',
  },
]
const employees = [{ id: EMP, first_name: 'Ewa', last_name: 'Lis', pesel: '85021512345' }]

describe('RSA z Nieobecności', () => {
  it('grudzień: 331 wypłacone w grudniu z kwotą, zasiłek ZUS przycięty, urlop bezpłatny', async () => {
    const r = await collectSickness(fake({ absences, employees }), 'c1', '2026-12')
    expect(r.sickPay).toEqual([{ pesel: '85021512345', lastName: 'Lis', firstName: 'Ewa', amount: 640 }])
    expect(r.entries.map(e => [e.code, e.from, e.to, e.days ?? null, e.amount ?? null])).toEqual([
      ['331', '2026-11-20', '2026-11-27', 8, 640],
      ['313', '2026-12-01', '2026-12-09', null, null],
      ['111', '2026-12-20', '2026-12-22', null, null],
    ])
  })

  it('wynagrodzenie chorobowe w RCA tylko w zdrowotnej (osoba bez wypłaty z list płac)', async () => {
    const r = await collectRcaPersons(fake({}), 'c1', '2026-12', {
      accidentRatePct: 1.67,
      minWage: 4806,
      sickPay: [{ pesel: '85021512345', lastName: 'Lis', firstName: 'Ewa', amount: 640 }],
    })
    expect(r.persons).toHaveLength(1)
    expect(r.persons[0]).toMatchObject({
      titleCode: '0110',
      pensionBase: 0,
      healthBase: 640,
      health: 57.6,
      sickPay: 640,
    })
  })

  it('DRA blok V, RSA i plik zgodny ze schematem KEDU 5.7', async () => {
    const r = await collectSickness(fake({ absences, employees }), 'c1', '2026-12')
    const worker = {
      lastName: 'Lis',
      firstName: 'Ewa',
      pesel: '85021512345',
      titleCode: '0110',
      workTime: { num: 1, den: 1 },
      ...workerContributions({ kind: 'employee', base: 3000, sickness: true, accidentRatePct: 1.67, minWage: 4806 }),
    }
    const input: DraEmployerInput = {
      month: '2026-12',
      dueDay: 15,
      payer: { nip: '1234563218', shortName: 'Spółka', regon: '123456785' },
      accidentRatePct: 1.67,
      persons: [worker],
      filledOn: '2027-01-05',
      benefits: { sickness: 960, accident: 0 },
      rsa: r.entries,
    }
    const t = employerTotals(input)
    expect(t.deduct).toBe(960)
    expect(t.toPay).toBeCloseTo(t.social + t.health + t.fp + t.fgsp - 960, 2)
    const dra = buildDraEmployer(input, 1)
    expect(dra).toContain('<V><p1>960.00</p1><p5>960.00</p5></V>')
    const rsa = buildRsa({ month: input.month, payer: input.payer, entries: r.entries, filledOn: input.filledOn }, 3)
    expect(rsa).toContain(
      '<B><p1><p1>0110</p1><p2>0</p2><p3>0</p3></p1><p2>331</p2><p3>2026-11-20</p3><p4>2026-11-27</p4><p5>8</p5><p6>640.00</p6></B>',
    )
    expect(rsa).toContain('<p2>313</p2><p3>2026-12-01</p3><p4>2026-12-09</p4></B>')
    const res = xsdErrors(buildKedu([dra, buildRca(input, 2), rsa]), KEDU_XSD)
    expect(res).toBeNull()
  })
})

import { benefitPart, waitingPeriodEnd } from '@/lib/hr/sickness'
import { cleanPeriods } from '@/lib/hr/insurance-history'

describe('Okres wyczekiwania i zasiłki', () => {
  it('30 dni od zatrudnienia, z wcześniejszymi okresami przy przerwie do 30 dni', () => {
    expect(waitingPeriodEnd({ start: '2026-12-01', periods: [] })).toBe('2026-12-31')
    // 20 dni wcześniej, przerwa 10 dni – brakuje 10 dni
    expect(waitingPeriodEnd({ start: '2026-12-01', periods: [{ from: '2026-11-01', to: '2026-11-20' }] })).toBe(
      '2026-12-11',
    )
    // przerwa ponad 30 dni – wcześniejszy okres się nie liczy
    expect(waitingPeriodEnd({ start: '2026-12-01', periods: [{ from: '2026-01-01', to: '2026-10-15' }] })).toBe(
      '2026-12-31',
    )
    // długi wcześniejszy okres bez przerwy – spełniony
    expect(waitingPeriodEnd({ start: '2026-12-01', periods: [{ from: '2020-01-01', to: '2026-11-30' }] })).toBeNull()
    expect(waitingPeriodEnd({ start: '2026-12-01', periods: [], exempt: true })).toBeNull()
  })

  it('L4 w okresie wyczekiwania: dni bez świadczenia z kodem 151, potem 331', () => {
    const parts = splitSickLeave({
      from: '2026-12-20',
      to: '2027-01-05',
      cause: 'standard',
      base: 3000,
      usedDays: 0,
      limit: 33,
      paysBenefits: false,
      paidFrom: '2026-12-31',
    })
    expect(parts.map(p => [p.code, p.from, p.to, p.paidBy])).toEqual([
      ['151', '2026-12-20', '2026-12-30', null],
      ['331', '2026-12-31', '2026-12-31', 'payer'],
      // od 1 stycznia nowy limit dni
      ['331', '2027-01-01', '2027-01-05', 'payer'],
    ])
    // wypadek w drodze – bez okresu wyczekiwania
    expect(
      splitSickLeave({
        from: '2026-12-20',
        to: '2026-12-22',
        cause: 'commute_accident',
        base: 3000,
        usedDays: 0,
        limit: 33,
        paysBenefits: false,
        paidFrom: '2026-12-31',
      })[0].code,
    ).toBe('331')
  })

  it('zasiłek macierzyński: płaci ZUS albo płatnik', () => {
    expect(
      benefitPart({ code: '311', from: '2026-12-01', to: '2026-12-30', base: 3000, rate: 100, paysBenefits: false }),
    ).toMatchObject({ days: 30, amount: 3000, paidBy: 'zus' })
    expect(
      benefitPart({ code: '319', from: '2026-12-01', to: '2026-12-10', base: 3000, rate: 70, paysBenefits: true }),
    ).toMatchObject({ amount: 700, paidBy: 'payer' })
  })

  it('okresy z pliku: porządek i bez błędnych', () => {
    expect(
      cleanPeriods([
        { from: '2020-05-01', to: '2021-01-31', payer: ' A ' },
        { from: '2019-01-01', to: '2018-01-01' },
        { from: null, to: null },
        { from: '2020-05-01', to: '2021-01-31' },
      ]),
    ).toEqual([{ from: '2020-05-01', to: '2021-01-31', payer: 'A' }])
  })
})
