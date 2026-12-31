import { describe, it, expect } from 'vitest'
import { correctedRef, correctionDelta } from '@/lib/bank/corrections'

describe('korekty faktur zakupowych', () => {
  it('czyta numer faktury korygowanej z XML', () => {
    const xml =
      '<Fa><RodzajFaktury>KOR</RodzajFaktury><DaneFaKorygowanej><NrFaKorygowanej>FS/25/05/2026</NrFaKorygowanej><NrKSeFFaKorygowanej>5771978605-20260513-4B7642800002-60</NrKSeFFaKorygowanej></DaneFaKorygowanej></Fa>'
    expect(correctedRef(xml)).toEqual({ number: 'FS/25/05/2026', ksef: '5771978605-20260513-4B7642800002-60' })
    expect(correctedRef('<Fa><RodzajFaktury>VAT</RodzajFaktury></Fa>')).toBeNull()
  })
  it('korekta do zera rozlicza całą fakturę', () => {
    expect(correctionDelta({ gross: 2029.5, paid_amount: 0 }, -2029.5)).toBe(2029.5)
  })
  it('korekta częściowa zmniejsza kwotę do zapłaty', () => {
    expect(correctionDelta({ gross: 1000, paid_amount: 0 }, -200)).toBe(200)
  })
  it('zapłacona faktura albo korekta in plus — nic', () => {
    expect(correctionDelta({ gross: 1000, paid_amount: 1000 }, -200)).toBeNull()
    expect(correctionDelta({ gross: 1000, paid_amount: 0 }, 200)).toBeNull()
  })
})
