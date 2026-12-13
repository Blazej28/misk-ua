import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))

import { maskedWho, parseClaimAnswer } from '@/lib/whatsapp/phone-claims'

describe('parseClaimAnswer (UA)', () => {
  it('rozpoznaje „ЦЕ Я” i „ЦЕ НЕ Я”', () => {
    expect(parseClaimAnswer('ЦЕ Я')).toBe('approve')
    expect(parseClaimAnswer(' це я. ')).toBe('approve')
    expect(parseClaimAnswer('Tse ya!')).toBe('approve')
    expect(parseClaimAnswer('это я')).toBe('approve')
    expect(parseClaimAnswer('Це не я!')).toBe('reject')
    expect(parseClaimAnswer('ЦЕ  НЕ  Я')).toBe('reject')
    expect(parseClaimAnswer('tse ne ya')).toBe('reject')
    expect(parseClaimAnswer('Это не я')).toBe('reject')
  })
  it('nie łapie zwykłych wiadomości', () => {
    expect(parseClaimAnswer('це я надсилаю рахунок')).toBeNull()
    expect(parseClaimAnswer('так')).toBeNull()
    expect(parseClaimAnswer('')).toBeNull()
  })
})

describe('maskedWho', () => {
  it('pokazuje imię i zakryty e-mail', () => {
    expect(maskedWho({ name: 'Олена Коваль', email: 'olena@firma.ua' })).toBe('Олена Коваль, o***@firma.ua')
    expect(maskedWho({ name: '', email: 'ola@x.ua' })).toBe('o***@x.ua')
    expect(maskedWho(null)).toBe('?')
  })
})
