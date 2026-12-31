import { describe, it, expect } from 'vitest'
import {
  elixirLine,
  elixirTitle,
  validateTransfer,
  validateBatch,
  elixirEncodingFor,
  elixirBlobParts,
  toIso88592,
  ELIXIR_MAX,
  type ElixirTransfer,
} from '@/lib/bank/elixir'

const PKO = '12102010260000000000000001'
const MBANK = '12114020040000000000000002'
const base: ElixirTransfer = {
  date: '2026-12-08',
  amount: 1230,
  fromAccount: PKO,
  fromName: 'Firma Sp. z o.o.',
  toAccount: MBANK,
  toName: 'Dostawca',
  title: 'FV 1/12/2026',
}

describe('Elixir-O', () => {
  it('zwykły przelew ma klasyfikację 51', () => {
    const l = elixirLine(base)
    expect(l.startsWith('110,20261208,123000,10201026,0,')).toBe(true)
    expect(l.endsWith('"51"')).toBe(true)
  })

  it('MPP: kod 53 i opis /VAT/IDC/INV/TXT/', () => {
    const t: ElixirTransfer = {
      ...base,
      kind: 'mpp',
      mpp: { vat: 230, nip: '526-000-12-46', invoice: 'FV 1/12/2026' },
      title: 'zaplata',
    }
    expect(elixirTitle(t).replace(/\|/g, '')).toBe('/VAT/230,00/IDC/5260001246/INV/FV 1/12/2026/TXT/zaplata')
    expect(
      elixirTitle(t)
        .split('|')
        .every(x => x.length <= 35),
    ).toBe(true)
    expect(elixirLine(t).endsWith('"53"')).toBe(true)
    expect(validateTransfer(t)).toBeNull()
    expect(validateTransfer({ ...t, mpp: { ...t.mpp!, vat: 2000 } })).toMatch(/VAT/)
    expect(validateTransfer({ ...t, mpp: { ...t.mpp!, nip: '123' } })).toMatch(/NIP/)
  })

  it('US: kod 71 i opis /TI/OKR/SFP/TXT/', () => {
    const t: ElixirTransfer = {
      ...base,
      kind: 'tax',
      title: '',
      tax: { idType: 'N', id: '5260001246', period: '26M11', form: 'VAT7' },
    }
    expect(elixirTitle(t).replace(/\|/g, '')).toBe('/TI/N5260001246/OKR/26M11/SFP/VAT7/TXT/')
    expect(elixirLine(t).endsWith('"71"')).toBe(true)
    expect(validateTransfer(t)).toBeNull()
    expect(validateTransfer({ ...t, tax: { ...t.tax!, form: '' } })).toMatch(/formularza/)
  })

  it('limit 5000 przelewów w paczce', () => {
    expect(validateBatch([])).toMatch(/pusta/)
    expect(validateBatch(Array(ELIXIR_MAX).fill(base))).toBeNull()
    expect(validateBatch(Array(ELIXIR_MAX + 1).fill(base))).toMatch(/5000/)
  })

  it('kodowanie: PKO → ISO-8859-2, inne → Windows-1250', () => {
    expect(elixirEncodingFor(PKO)).toBe('iso-8859-2')
    expect(elixirEncodingFor(MBANK)).toBe('windows-1250')
    expect(Array.from(toIso88592('ąśźĄŚŹ'))).toEqual([0xb1, 0xb6, 0xbc, 0xa1, 0xa6, 0xac])
    const pko = elixirBlobParts([{ ...base, toName: 'Łąka' }])
    expect(pko.type).toBe('text/plain;charset=iso-8859-2')
    expect(Array.from(pko.bytes)).toContain(0xb1)
    const other = elixirBlobParts([{ ...base, fromAccount: MBANK, toAccount: PKO, toName: 'Łąka' }])
    expect(other.type).toBe('text/plain;charset=windows-1250')
    expect(Array.from(other.bytes)).toContain(0xb9)
  })
})
