import { describe, it, expect } from 'vitest'
import { applyHardRules, normalizeText } from '@/lib/intent-matcher'

// Wiadomości ZUS / VAT / CIT / PPE muszą trafić do właściwej operacji, nie do powitania
describe('słowa kluczowe podatków w WhatsApp', () => {
  it.each([
    ['ZUS', 'zus_amount_query'],
    ['Ile mam ZUS?', 'zus_amount_query'],
    ['VAT', 'vat_amount_query'],
    ['vat za ten miesiąc', 'vat_amount_query'],
    ['CIT', 'cit_amount_query'],
    ['PPE', 'ppe_ppk_query'],
    ['PPK', 'ppe_ppk_query'],
    ['PIT', 'pit_amount_query'],
  ])('%s → %s', (msg, intent) => {
    expect(applyHardRules(normalizeText(msg))).toBe(intent)
  })
  it('powitanie nie uruchamia reguły podatkowej', () => {
    expect(applyHardRules(normalizeText('Dzień dobry'))).toBeNull()
  })
})
