import { describe, expect, it } from 'vitest'
import { envConcurrency, runPool } from '@/lib/cron/pool'

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

describe('runPool', () => {
  it('nie przekracza limitu równoległości i obsługuje wszystko', async () => {
    let active = 0
    let peak = 0
    const res = await runPool([1, 2, 3, 4, 5, 6, 7], 3, async n => {
      active++
      peak = Math.max(peak, active)
      await sleep(5)
      active--
      return n * 2
    })
    expect(peak).toBe(3)
    expect(res.map(r => r.value).sort((a, b) => a! - b!)).toEqual([2, 4, 6, 8, 10, 12, 14])
  })

  it('wyjątek jednego zadania nie zatrzymuje reszty', async () => {
    const res = await runPool([1, 2, 3], 2, async n => {
      if (n === 2) throw new Error('x')
      return n
    })
    expect(res).toHaveLength(3)
    expect(res.find(r => r.item === 2)?.error).toBeInstanceOf(Error)
  })

  it('canStart=false wstrzymuje nowe zadania', async () => {
    let started = 0
    const res = await runPool(
      [1, 2, 3, 4, 5],
      2,
      async () => {
        started++
        await sleep(1)
      },
      () => started < 3,
    )
    expect(res).toHaveLength(3)
  })

  it('pusta lista', async () => {
    expect(await runPool([], 4, async () => 1)).toEqual([])
  })
})

describe('envConcurrency', () => {
  it('czyta i ogranicza wartość', () => {
    process.env.X_CONC = '40'
    expect(envConcurrency('X_CONC', 4)).toBe(16)
    process.env.X_CONC = 'abc'
    expect(envConcurrency('X_CONC', 4)).toBe(4)
    delete process.env.X_CONC
  })
})
