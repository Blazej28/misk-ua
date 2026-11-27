import { describe, expect, it } from 'vitest'
import { clampDays, isSuperAdminCommand, maskPhone, stripSuperAdminPrefix } from '@/lib/whatsapp/superadmin-core'

describe('tryb SA na WhatsAppie', () => {
  it('rozpoznaje przedrostek SA jako osobne słowo', () => {
    for (const t of ['SA ile firm', 'sa: lista firm', 'Sa, kto się logował', 'SA', '  SA-statystyki', 'SA\nfirmy']) {
      expect(isSuperAdminCommand(t)).toBe(true)
    }
    for (const t of ['Sałatka', 'Sam wyślę', 'SAP faktura', 'Saldo VAT', 'Kasa SA', '', null]) {
      expect(isSuperAdminCommand(t)).toBe(false)
    }
  })
  it('usuwa przedrostek z pytania', () => {
    expect(stripSuperAdminPrefix('SA: ile firm?')).toBe('ile firm?')
    expect(stripSuperAdminPrefix('sa  kto dziś')).toBe('kto dziś')
    expect(stripSuperAdminPrefix('SA')).toBe('')
  })
  it('maskuje numer telefonu', () => {
    expect(maskPhone('+48600123456')).toBe('*** *** 456')
    expect(maskPhone(null)).toBe('—')
    expect(maskPhone('123')).toBe('***')
  })
  it('ogranicza okres w dniach', () => {
    expect(clampDays(undefined)).toBe(7)
    expect(clampDays(0)).toBe(7)
    expect(clampDays(30)).toBe(30)
    expect(clampDays(9999)).toBe(365)
  })
})
