import { describe, it, expect } from 'vitest'
import {
  anonymizeLevelTwo,
  cleanSettings,
  commissionAmount,
  commissionBase,
  commissionStatusFor,
  detectAbuse,
  invoiceDeductions,
  normalizeCode,
  parseSettings,
  randomCode,
} from '@/lib/referral-program/core'

describe('program polecający – obliczenia', () => {
  it('domyślnie 5% / 3,5% / 1,5%, bez rabatu dla poleconego', () => {
    const s = parseSettings(null)
    expect(s.l1Pct).toBe(5)
    expect(s.l2Pct).toBe(3.5)
    expect(s.l3Pct).toBe(1.5)
    expect(s.discountPct).toBe(0)
  })

  it('prowizja od pełnej kwoty, przed odliczeniem własnych prowizji poleconego', () => {
    // Faktura 1000 zł netto, polecony odliczył 300 zł swoich prowizji → na fakturze 700 netto
    const base = commissionBase(700, 300)
    expect(base).toBe(1000)
    expect(commissionAmount(base, 7)).toBe(70)
    expect(commissionAmount(base, 1)).toBe(10)
  })

  it('odliczenie z salda najwyżej do zera, nadwyżka zostaje', () => {
    expect(invoiceDeductions(200, 0, 350)).toEqual({ discount: 0, credit: 200 })
    expect(invoiceDeductions(200, 0, 50)).toEqual({ discount: 0, credit: 50 })
    expect(invoiceDeductions(200, 0, 0)).toEqual({ discount: 0, credit: 0 })
  })

  it('prowizja tylko od opłaconej, nieanulowanej faktury', () => {
    expect(commissionStatusFor({ status: 'issued', payment_status: 'paid' })).toBe('accrued')
    expect(commissionStatusFor({ status: 'issued', payment_status: 'partial' })).toBe('reversed')
    expect(commissionStatusFor({ status: 'cancelled', payment_status: 'paid' })).toBe('reversed')
    expect(commissionStatusFor({ status: 'draft', payment_status: 'paid' })).toBeNull()
    // Faktura wyzerowana prowizjami poleconego: nie ma czego płacić, prowizja w górę łańcucha się należy
    expect(commissionStatusFor({ status: 'issued', payment_status: 'unpaid' }, true)).toBe('accrued')
    expect(commissionStatusFor({ status: 'cancelled', payment_status: 'unpaid' }, true)).toBe('reversed')
  })

  it('blokada nadużyć: samopolecenie, ten sam NIP, NIP już polecony', () => {
    const base = {
      referrerUserId: 'u1',
      referredUserId: 'u2',
      referredNip: '123-456-32-18',
      referrerNips: [],
      alreadyReferredNip: false,
      codeBlocked: false,
    }
    expect(detectAbuse(base)).toBeNull()
    expect(detectAbuse({ ...base, referredUserId: 'u1' })).toBe('self')
    expect(detectAbuse({ ...base, referrerNips: ['1234563218'] })).toBe('same_nip')
    expect(detectAbuse({ ...base, alreadyReferredNip: true })).toBe('nip_already_referred')
    expect(detectAbuse({ ...base, codeBlocked: true })).toBe('code_blocked')
  })

  it('poziom 2 bez danych: tylko rodzaj i kwota, bez innych pól', () => {
    const rows = anonymizeLevelTwo([
      { kind: 'company', amount: 5 },
      { kind: 'office', amount: 12.345 },
    ] as { kind: string; amount: number }[])
    expect(rows).toEqual([
      { kind: 'office', amount: 12.35 },
      { kind: 'company', amount: 5 },
    ])
    expect(Object.keys(rows[0]).sort()).toEqual(['amount', 'kind'])
  })

  it('kody i ustawienia', () => {
    expect(normalizeCode(' ab3k9mxz ')).toBe('AB3K9MXZ')
    expect(normalizeCode('x')).toBeNull()
    expect(randomCode()).toMatch(/^[A-Z2-9]{8}$/)
    expect(cleanSettings({ l1Pct: '7', l2Pct: '1', startDate: '2026-12-01' })).toMatchObject({
      l1Pct: 7,
      l2Pct: 1,
      discountPct: 0,
    })
    expect('error' in (cleanSettings({ l1Pct: 80, l2Pct: 1, startDate: '2026-12-01' }) as object)).toBe(true)
  })
})

describe('program polecający – trzeci poziom', () => {
  it('poziom 3 ustawiany przez superadmina (0 = wyłączony)', () => {
    expect(parseSettings({ l3Pct: 0 }).l3Pct).toBe(0)
    expect(parseSettings({ l1Pct: 5, l2Pct: 3.5, l3Pct: 1.5 }).l3Pct).toBe(1.5)
    const s = cleanSettings({ l1Pct: '5', l2Pct: '3,5', l3Pct: '1,5', startDate: '2026-12-01' })
    expect('error' in s ? null : [s.l1Pct, s.l2Pct, s.l3Pct]).toEqual([5, 3.5, 1.5])
    expect(cleanSettings({ l1Pct: 5, l2Pct: 1, l3Pct: 60, startDate: '2026-12-01' })).toHaveProperty('error')
  })

  it('drzewko 100 zł: 5% + 3,5% + 1,5% = najwyżej 10 zł od jednej faktury', () => {
    expect(commissionAmount(100, 5) + commissionAmount(100, 3.5) + commissionAmount(100, 1.5)).toBe(10)
  })
})
