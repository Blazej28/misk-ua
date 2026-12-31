import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { deviceCode, parseDevice } from '@/lib/auth/login-history'
import { signSession, verifySession } from '@/lib/auth/session-token'

describe('historia logowań – urządzenie', () => {
  it('rozpoznaje telefon, tablet i komputer', () => {
    expect(
      parseDevice(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
      ),
    ).toEqual({ kind: 'phone', browser: 'Safari' })
    expect(
      parseDevice('Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36'),
    ).toEqual({ kind: 'phone', browser: 'Chrome' })
    expect(
      parseDevice('Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 Chrome/120.0 Safari/537.36').kind,
    ).toBe('tablet')
    expect(
      parseDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 Edg/120.0'),
    ).toEqual({ kind: 'desktop', browser: 'Edge' })
    expect(deviceCode(null)).toBe('desktop|')
  })

  it('token sesji przenosi id wpisu historii (sid)', () => {
    const t = signSession({ uid: 'u1', role: 'client', exp: Date.now() + 60_000, sid: 'abc' }, 'x'.repeat(32))
    expect(verifySession(t, 'x'.repeat(32))?.sid).toBe('abc')
  })
})
