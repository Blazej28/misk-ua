import { describe, expect, it } from 'vitest'
import { closingSteps, type StepFacts } from '@/lib/closing/steps-core'
import { mapLimit, readinessOf } from '@/lib/closing/readiness'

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

describe('readinessOf – gotowość zamknięcia miesiąca klienta', () => {
  it('wszystko zrobione i zamknięte → 100%, bez blokad', () => {
    const r = readinessOf(closingSteps(base, '2026-11'))
    expect(r).toMatchObject({ done: 6, total: 6, percent: 100, closed: true, blockers: [] })
  })
  it('braki, niezaksięgowane faktury i JPK bez UPO → blokady w kolejności zamykania', () => {
    const r = readinessOf(
      closingSteps({ ...base, openMissing: 2, unbooked: 5, jpkUpo: false, closed: false }, '2026-11'),
    )
    expect(r.closed).toBe(false)
    expect(r.blockers.map(b => b.key)).toEqual(['docs', 'booked', 'jpk', 'close'])
    expect(r.blockers.find(b => b.key === 'jpk')?.state).toBe('partial')
    expect(r.blockers[0].detail).toContain('2 позиції')
    expect(r).toMatchObject({ done: 2, total: 6, percent: 33 })
  })
  it('kroki „nie dotyczy” (bez VAT, bez banku) nie liczą się do procentu', () => {
    const r = readinessOf(closingSteps({ ...base, vatPayer: false, bankTotal: 0, closed: false }, '2026-11'))
    expect(r.total).toBe(4)
    expect(r.done).toBe(3)
    expect(r.percent).toBe(75)
  })
})

describe('mapLimit', () => {
  it('zachowuje kolejność wyników i nie przekracza limitu równoległych zadań', async () => {
    let running = 0
    let peak = 0
    const out = await mapLimit([5, 1, 4, 2, 3, 0, 6], 3, async n => {
      running++
      peak = Math.max(peak, running)
      await new Promise(r => setTimeout(r, n))
      running--
      return n * 2
    })
    expect(out).toEqual([10, 2, 8, 4, 6, 0, 12])
    expect(peak).toBeLessThanOrEqual(3)
  })
  it('pusta lista', async () => {
    expect(await mapLimit([], 4, async () => 1)).toEqual([])
  })
})
