import { describe, expect, it } from 'vitest'
import { pendingToday, shouldContinue, warsawDay } from '@/lib/ksef/cron-queue'

describe('pendingToday', () => {
  // 26.11.2026 06:00 w Polsce = 05:00 UTC
  const now = new Date('2026-11-26T05:00:00Z')

  it('zostawia firmy niepobrane dziś (czas polski), w tej samej kolejności', () => {
    const rows = [
      { id: 'a', last_auto_sync_at: null },
      { id: 'b', last_auto_sync_at: '2026-11-25T05:01:00Z' },
      { id: 'c', last_auto_sync_at: '2026-11-26T05:00:30Z' },
      // 23:30 UTC 25.11 to już 00:30 26.11 w Polsce — dziś pobrana
      { id: 'd', last_auto_sync_at: '2026-11-25T23:30:00Z' },
      // 21:30 UTC 25.11 to 23:30 25.11 w Kijowie — wczoraj
      { id: 'e', last_auto_sync_at: '2026-11-25T21:30:00Z' },
    ]
    expect(pendingToday(rows, now).map(r => r.id)).toEqual(['a', 'b', 'e'])
  })

  it('warsawDay liczy dzień w strefie polskiej', () => {
    expect(warsawDay(new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-02')
  })
})

describe('shouldContinue', () => {
  it('kontynuuje, gdy zostały firmy i partia coś zrobiła', () => {
    expect(shouldContinue({ left: 10, processed: 5, hop: 0, maxHops: 30 })).toBe(true)
  })
  it('kończy, gdy nic nie zostało', () => {
    expect(shouldContinue({ left: 0, processed: 5, hop: 0, maxHops: 30 })).toBe(false)
  })
  it('kończy, gdy partia nic nie obsłużyła (brak postępu)', () => {
    expect(shouldContinue({ left: 3, processed: 0, hop: 2, maxHops: 30 })).toBe(false)
  })
  it('kończy po limicie partii', () => {
    expect(shouldContinue({ left: 3, processed: 5, hop: 29, maxHops: 30 })).toBe(false)
  })
})
