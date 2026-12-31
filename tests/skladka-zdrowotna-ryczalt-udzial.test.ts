/**
 * Niezależne przeliczenie z ustaw (kwoty w groszach) porównane z programem: płace, ZUS, zaliczki, składka zdrowotna.
 */
import { describe, expect, it } from 'vitest'
import { calculatePayroll } from '@/lib/hr/payroll-engine'
import { PAYROLL_DEFAULTS } from '@/lib/hr/payroll-params'
import { computePitYear } from '@/lib/kpir/settlement'
import type { KpirBook } from '@/lib/kpir/book'
import { socialZus, zusParams } from '@/lib/settlement/zus'
import { computePitAdvances } from '@/lib/pit/advances'
import { annualHealth } from '@/lib/pit/annual'
import { pitParams } from '@/lib/pit/params'

let seed = 20261224
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648)
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1))
/** grosze × stawka w setnych procenta, zaokrąglenie połówki w górę */
const g = (gr: number, bp: number) => Math.floor((gr * bp * 2 + 10000) / 20000)
const zl = (gr: number) => Math.floor((gr + 50) / 100)
const Y: Record<number, { min: number; cap: number }> = {
  2026: { min: 480600, cap: 28260000 },
  2027: { min: 495000, cap: 30099000 },
}

describe('wyrocznia: umowa o pracę, pełny miesiąc', () => {
  for (const year of [2026, 2027])
    it(`${year}: 3000 losowych pensji`, () => {
      const p = PAYROLL_DEFAULTS[year]
      const bad: unknown[] = []
      for (let i = 0; i < 3000; i++) {
        const gross = int(Y[year].min, 4500000)
        const f = { pit2: rnd() < 0.7, ppk: rnd() < 0.4, el: rnd() < 0.3, young: rnd() < 0.25 }
        const ytdS = rnd() < 0.3 ? int(20000000, 32000000) : 0
        const ytdT = rnd() < 0.3 ? int(9000000, 15000000) : 0
        const ytdY = f.young && rnd() < 0.5 ? int(5000000, 8552800) : 0
        const r = calculatePayroll({
          month: `${year}-03`,
          employee: {
            id: 'a',
            name: 'A',
            birthDate: f.young ? `${year - 22}-05-05` : '1985-05-05',
            pesel: null,
            pit2: f.pit2,
            ppk: f.ppk,
            elevatedCosts: f.el,
            youthRelief: f.young,
            student: false,
            voluntarySickness: false,
            fpRelief: false,
          },
          contract: {
            id: 'c',
            type: 'employment_contract',
            salary: gross / 100,
            salaryType: 'monthly',
            hoursPerWeek: 40,
            startDate: '2020-01-01',
            endDate: null,
          },
          absences: [],
          ytd: { socialBase: ytdS / 100, taxBase: Math.floor(ytdT / 100), youthExempt: ytdY / 100 },
          params: p,
        })
        const cb = Math.min(gross, Math.max(0, Y[year].cap - ytdS))
        const soc = g(cb, 976) + g(cb, 150) + g(gross, 245)
        const kup = f.el ? 30000 : 25000
        const ppkP = f.ppk ? g(gross, 150) : 0
        const tax = gross + ppkP
        let zdr = g(gross - soc, 900)
        const lim = Math.max(0, Math.round((zl(tax - soc - kup) * 17 * 100) / 100) - (f.pit2 ? 4376 : 0))
        zdr = Math.min(zdr, lim)
        const ex = f.young ? Math.min(tax, Math.max(0, 8552800 - ytdY)) : 0
        const left = tax - ex
        let pit = 0
        if (left > 0) {
          const s2 = Math.round((soc * left) / tax)
          const base = zl(Math.max(0, left - s2 - kup))
          const low = Math.max(0, Math.min(base, 120000 - Math.floor(ytdT / 100)))
          pit = Math.max(0, zl(low * 12 + (base - low) * 32 - (f.pit2 ? 30000 : 0)))
        }
        const net = gross - soc - zdr - pit * 100 - (f.ppk ? g(gross, 200) : 0)
        const er = g(cb, 976) + g(cb, 650) + g(gross, 167) + g(gross, 245) + g(gross, 10) + ppkP
        const got = [r.socialEmployee, r.health, r.pit, r.net, r.employerCost].map(x => Math.round(x * 100))
        const want = [soc, zdr, pit * 100, net, er]
        if (got.some((x, k) => x !== want[k])) bad.push({ gross, f, ytdS, ytdT, ytdY, got, want })
      }
      if (bad.length) console.log('PLACE', year, bad.length, JSON.stringify(bad.slice(0, 3)))
      expect(bad.length).toBe(0)
    })
})

describe('wyrocznia: właściciel', () => {
  it('składki społeczne 2026 i 2027 (kwoty z komunikatów)', () => {
    for (const [y, b, m] of [
      [2026, 565200, 480600],
      [2026, 144180, 480600],
      [2027, 601980, 495000],
      [2027, 148500, 495000],
    ]) {
      const r = socialZus({ variant: b > 200000 ? 'duzy' : 'preferencyjny', sickness: true } as never, zusParams(y))
      const want = g(b, 1952) + g(b, 800) + g(b, 245) + g(b, 167) + (b >= m ? g(b, 245) : 0)
      expect(Math.round(r.social * 100)).toBe(want)
    }
  })
  for (const form of ['skala', 'liniowy'] as const)
    it(`zaliczki ${form}: 500 losowych lat`, () => {
      const bad: unknown[] = []
      for (let i = 0; i < 500; i++) {
        const p = pitParams(2026)
        const ms = Array.from({ length: 12 }, (_, k) => {
          const revenue = int(0, 6000000)
          return {
            month: k + 1,
            revenue: revenue / 100,
            costs: int(0, 3000000) / 100,
            social: 1926.76,
            health: int(31496, 300000) / 100,
          }
        })
        const r = computePitAdvances(2026, ms, {
          form,
          period: 'monthly',
          share: 1,
          lossDeduction: 0,
          deductSocial: true,
        })
        let inc = 0,
          soc = 0,
          h = 0,
          paid = 0
        ms.forEach((m, k) => {
          inc += Math.round(m.revenue * 100) - Math.round(m.costs * 100)
          soc += 192676
          h += Math.round(m.health * 100)
          const base = Math.max(0, zl(inc - soc - (form === 'liniowy' ? Math.min(h, 1410000) : 0)))
          const t =
            form === 'liniowy'
              ? zl(base * 19)
              : Math.max(0, zl(base <= 120000 ? base * 12 - 360000 : 1080000 + (base - 120000) * 32))
          const adv = Math.max(0, t - paid)
          paid += adv
          if (adv !== r[k].advance) bad.push({ i, k, adv, got: r[k].advance })
        })
        void p
      }
      if (bad.length) console.log(form, bad.length, JSON.stringify(bad.slice(0, 4)))
      expect(bad.length).toBe(0)
    })
})

const book = (o: { form: string; perMonth: number; share?: number; sickness?: boolean; variant?: string }) =>
  ({
    ready: true,
    year: 2026,
    company: { tax_form: o.form },
    businessStart: '2020-01-01',
    settings: {
      zus_variant: o.variant ?? 'duzy',
      zus_sickness: !!o.sickness,
      zus_base_override: null,
      zus_accident_rate: 1.67,
      income_share: o.share ?? 100,
      settlement_period: 'monthly',
      loss_deduction: 0,
      zus_deduct: true,
    },
    months: Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      revenue: o.perMonth,
      costs: 0,
      byRate: { '8.5': o.perMonth },
    })),
  }) as unknown as KpirBook

describe('ryczałt i spółka cywilna (ustalenia rundy 24.12)', () => {
  // 5652 zł: 1103,27 + 452,16 + 94,39 (bez chorobowego) = 1649,82 zł składek społecznych miesięcznie, FP 138,47 zł
  it('próg zdrowotnej: 6 250 zł miesięcznie, 75 000 zł rocznie minus 19 797,84 zł składek = 55 202,16 zł, próg 60 000 nieprzekroczony', () => {
    const y = computePitYear(book({ form: 'ryczalt', perMonth: 6250 }))
    expect(y.months.map(m => m.health)).toEqual(Array(12).fill(498.35))
  })
  it('rok: 310 000 zł przychodu i 19 797,84 zł składek = 290 202,16 zł, czyli środkowy próg', () => {
    expect(annualHealth('ryczalt', 0, 19_797.84, 310_000, 0, 2026).due).toBe(9966.96)
  })
  it('Fundusz Pracy nie pomniejsza przychodu na ryczałcie', () => {
    const y = computePitYear(book({ form: 'ryczalt', perMonth: 10_000 }))
    expect(y.periods[11].socialCum).toBe(19_797.84)
    expect(computePitYear(book({ form: 'skala', perMonth: 10_000 })).periods[11].socialCum).toBe(21_459.48)
  })
  it('spółka cywilna 50%: zdrowotna wspólnika od jego udziału', () => {
    const y = computePitYear(book({ form: 'skala', perMonth: 40_000, share: 50 }))
    expect(y.months[5].health).toBe(Math.round((20_000 - 1788.29) * 9) / 100)
  })
})

describe('dobrowolne chorobowe: podstawa najwyżej 250% prognozowanego wynagrodzenia', () => {
  it('przedsiębiorca z podstawą 30 000 zł', () => {
    expect(socialZus({ variant: 'duzy', sickness: true, baseOverride: 30_000 }, zusParams(2026)).chorobowa).toBe(576.98)
    expect(socialZus({ variant: 'duzy', sickness: true, baseOverride: 30_000 }, zusParams(2027)).chorobowa).toBe(614.52)
  })
  it('zlecenie 30 000 zł z dobrowolnym chorobowym', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: {
        id: 'a',
        name: 'A',
        birthDate: '1985-05-05',
        pesel: null,
        pit2: false,
        ppk: false,
        elevatedCosts: false,
        youthRelief: false,
        student: false,
        voluntarySickness: true,
        fpRelief: false,
      },
      contract: {
        id: 'c',
        type: 'civil_law',
        salary: 30_000,
        salaryType: 'monthly',
        hoursPerWeek: 40,
        startDate: '2020-01-01',
        endDate: null,
      },
      absences: [],
      ytd: { socialBase: 0, taxBase: 0, youthExempt: 0 },
      params: PAYROLL_DEFAULTS[2026],
    })
    expect(r.breakdown.employee.sickness).toBe(576.98)
  })
})
