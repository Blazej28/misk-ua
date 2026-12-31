import { describe, it, expect } from 'vitest'
import { ksefDeadlineInfo, ksefSendDeadline } from '@/lib/ksef/offline-deadline'

const row = (o: Partial<Parameters<typeof ksefDeadlineInfo>[0]> = {}) => ({
  source: 'app',
  status: 'issued',
  kind: 'VAT',
  ksef_status: 'not_sent',
  issue_date: '2026-11-27',
  ...o,
})

describe('termin KSeF offline', () => {
  it('następny dzień roboczy', () => {
    expect(ksefSendDeadline('2026-11-26')).toBe('2026-11-27') // czwartek → piątek
    expect(ksefSendDeadline('2026-11-27')).toBe('2026-11-30') // piątek → poniedziałek
    expect(ksefSendDeadline('2026-11-10')).toBe('2026-11-11') // UA: brak polskich świąt w kalendarzu
  })
  it('liczy dni i po terminie', () => {
    expect(ksefDeadlineInfo(row(), '2026-11-30')).toEqual({ deadline: '2026-11-30', daysLeft: 0, overdue: false })
    expect(ksefDeadlineInfo(row(), '2026-12-01')?.overdue).toBe(true)
  })
  it('pomija przyjęte, szkice, proformy i faktury spoza aplikacji', () => {
    expect(ksefDeadlineInfo(row({ ksef_status: 'accepted' }), '2026-12-01')).toBeNull()
    expect(ksefDeadlineInfo(row({ status: 'draft' }), '2026-12-01')).toBeNull()
    expect(ksefDeadlineInfo(row({ kind: 'PRO' }), '2026-12-01')).toBeNull()
    expect(ksefDeadlineInfo(row({ source: 'ksef' }), '2026-12-01')).toBeNull()
  })
})
