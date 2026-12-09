import { describe, expect, it } from 'vitest'
import { buyerNipFromNote, otherOwnCompanyForDocument, parseCompanyMoveReply } from '@/lib/documents/company-nip-core'

const fachowcy = { id: 'f', name: 'FACHOWCY SP. Z O.O.', nip: '6040226558' }
const dopieszczanie = { id: 'd', name: 'DOPIESZCZANIE WNĘTRZ', nip: '771-260-07-40' }

describe('dokument dla innej firmy osoby', () => {
  it('paragon z NIP nabywcy innej firmy osoby → ta firma', () => {
    const m = otherOwnCompanyForDocument({ buyer: '7712600740', seller: '7822564643' }, fachowcy, [fachowcy, dopieszczanie])
    expect(m?.id).toBe('d')
    expect(m?.party).toBe('buyer')
    expect(m?.nip).toBe('7712600740')
  })
  it('NIP aktywnej firmy jest na dokumencie → bez pytania (np. zakup od własnej drugiej firmy)', () => {
    expect(otherOwnCompanyForDocument({ buyer: '6040226558', seller: '7712600740' }, fachowcy, [fachowcy, dopieszczanie])).toBeNull()
  })
  it('obcy NIP nabywcy → bez propozycji', () => {
    expect(otherOwnCompanyForDocument({ buyer: '1234567890' }, fachowcy, [fachowcy, dopieszczanie])).toBeNull()
  })
  it('faktura sprzedaży innej firmy osoby (sprzedawca) → ta firma', () => {
    expect(otherOwnCompanyForDocument({ buyer: '1234567890', seller: '7712600740' }, fachowcy, [fachowcy, dopieszczanie])?.party).toBe('seller')
  })
  it('brak NIP-ów → null', () => {
    expect(otherOwnCompanyForDocument({ buyer: null }, fachowcy, [fachowcy, dopieszczanie])).toBeNull()
  })
  it('NIP nabywcy z notatki weryfikacji', () => {
    expect(buyerNipFromNote('Na dokumencie jest NIP nabywcy 7712600740, inny niż NIP firmy')).toBe('7712600740')
    expect(buyerNipFromNote('Paragon bez NIP firmy')).toBeNull()
  })
  it('odpowiedzi tak / nie', () => {
    expect(parseCompanyMoveReply('tak')).toBe('yes')
    expect(parseCompanyMoveReply('так')).toBe('yes')
    expect(parseCompanyMoveReply('ні')).toBe('no')
    expect(parseCompanyMoveReply('przenies.')).toBe('yes')
    expect(parseCompanyMoveReply('nie')).toBe('no')
    expect(parseCompanyMoveReply('zostaw')).toBe('no')
    expect(parseCompanyMoveReply('tak wystaw')).toBeNull()
  })
})

describe('identyfikatory 8–10 cyfr (IČO / ЄДРПОУ)', () => {
  it('kod 8 cyfr innej firmy osoby (regon/IČO) → ta firma', () => {
    const a = { id: 'a', name: 'A', nip: '2020123456', regon: '12345678' }
    const b = { id: 'b', name: 'B', nip: '2020999999', regon: '87654321' }
    expect(otherOwnCompanyForDocument({ buyer: '87654321' }, a, [a, b])?.id).toBe('b')
    expect(otherOwnCompanyForDocument({ buyer: '87654321', seller: '12345678' }, a, [a, b])).toBeNull()
    expect(otherOwnCompanyForDocument({ buyer: 'SK2020999999' }, a, [a, b])?.id).toBe('b')
  })
})
