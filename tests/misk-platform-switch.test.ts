import { describe, it, expect } from 'vitest'
import { isPlatformProgramPath, platformRouteAction } from '@/lib/platform/misk-company'
import { needsClientModeFor } from '@/lib/view-mode'

const misk = { id: 'misk-platform', is_platform: true }
const dop = { id: 'dop', is_platform: false }

describe('ekrany firmy MiSK a przełącznik firm', () => {
  it('przełączenie z MiSK na inną firmę na ekranie programu wychodzi z ekranu', () => {
    expect(platformRouteAction('misk-platform', dop, [misk, dop])).toBe('leave')
  })
  it('wejście z linku przy innej firmie przełącza na MiSK', () => {
    expect(platformRouteAction(null, dop, [misk, dop])).toBe('switch')
  })
  it('bez firmy MiSK na liście ekran programu się nie pokazuje', () => {
    expect(platformRouteAction(null, dop, [dop])).toBe('block')
  })
  it('wybrana firma MiSK albo firmy jeszcze się ładują: ekran działa', () => {
    expect(platformRouteAction(null, misk, [misk, dop])).toBe('ok')
    expect(platformRouteAction(null, null, [])).toBe('ok')
  })
  it('rozpoznaje ekrany programu', () => {
    expect(isPlatformProgramPath('/misk/obsluga')).toBe(true)
    expect(isPlatformProgramPath('/misk')).toBe(true)
    expect(isPlatformProgramPath('/miskowe')).toBe(false)
    expect(isPlatformProgramPath('/client')).toBe(false)
  })
})

describe('„Moi klienci”: kliknięcie kafelka własnej firmy w Trybie księgowej', () => {
  const ksiegowa = { role: 'accountant', accountant_company_ids: ['dop'] }
  it('własna firma spoza klientów biura przechodzi do Trybu użytkownika', () => {
    expect(needsClientModeFor('goldfish', 'accountant', [{ id: 'dop' }], ksiegowa)).toBe(true)
  })
  it('klient biura zostaje w Trybie księgowej', () => {
    expect(needsClientModeFor('dop', 'accountant', [{ id: 'dop' }], ksiegowa)).toBe(false)
  })
  it('w Trybie użytkownika nic się nie zmienia', () => {
    expect(needsClientModeFor('goldfish', 'client', [{ id: 'dop' }], ksiegowa)).toBe(false)
  })
})
