import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { senderAuthenticated } from '@/lib/email/inbound'

// nagłówek Authentication-Results może dopisać sam nadawca
const OUR = 'amazonses.com; spf=fail smtp.mailfrom=evil.example; dkim=none; dmarc=fail header.from=firma.pl'
const FAKE = 'mx.firma.pl; dmarc=pass header.from=firma.pl'

describe('senderAuthenticated', () => {
  it('prawdziwy pass dla domeny nadawcy', () => {
    const h = { 'Authentication-Results': 'amazonses.com; spf=pass; dkim=pass; dmarc=pass header.from=firma.pl' }
    expect(senderAuthenticated(h, 'jan@firma.pl')).toBe(true)
  })
  it('podrobiony pass nie przykrywa fail od serwera', () => {
    expect(senderAuthenticated({ 'authentication-results': [FAKE, OUR] }, 'jan@firma.pl')).toBe(false)
    expect(senderAuthenticated({ 'authentication-results': [OUR, FAKE] }, 'jan@firma.pl')).toBe(false)
  })
  it('pass dla innej domeny nie potwierdza nadawcy', () => {
    const h = { 'Authentication-Results': 'amazonses.com; dmarc=pass header.from=evil.example' }
    expect(senderAuthenticated(h, 'jan@firma.pl')).toBe(false)
  })
  it('brak nagłówków albo brak wyniku DMARC = niepotwierdzony', () => {
    expect(senderAuthenticated(null, 'jan@firma.pl')).toBe(false)
    expect(senderAuthenticated({ 'Authentication-Results': 'amazonses.com; spf=pass' }, 'jan@firma.pl')).toBe(false)
    expect(senderAuthenticated({ 'Authentication-Results': 'x; dmarc=pass header.from=firma.pl' }, '')).toBe(false)
  })
})
