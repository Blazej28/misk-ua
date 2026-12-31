import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { landingPath } from '@/lib/auth/landing'
import { ownAppPath } from '@/lib/own-app-path'

// Superadmin bez 2FA i bez żadnej firmy: musi trafić na ekran włączenia 2FA, a nie na „Dołącz do firmy” ani pusty panel.
describe('superadmin bez 2FA po zalogowaniu', () => {
  const u = { role: 'client', has_companies: false, superAdminNeeds2fa: true }
  it('trafia do /nimda, także jako protokolant', () => {
    expect(landingPath(u, null)).toBe('/nimda')
    expect(landingPath({ ...u, protocol_writer: true }, null)).toBe('/nimda')
    expect(ownAppPath(u)).toBe('/nimda')
  })
  it('zwykłe konto bez firmy dalej idzie do „Dołącz do firmy”', () => {
    expect(landingPath({ role: 'client', has_companies: false }, null)).toBe('/join')
  })
  it('logowanie zwraca tę samą rolę co sesja (nie surową rolę z bazy)', () => {
    const src = readFileSync('app/api/auth/login/route.ts', 'utf8')
    expect(src).toContain('superAdminLockedWithout2fa(dbUser.role, tf)')
    expect(src).toContain('superAdminNeeds2fa: true')
  })
})
