import { describe, it, expect } from 'vitest'
import { mentionsAttachment } from '@/lib/whatsapp/attachment-wait'
import { formatPhotoDraft } from '@/lib/invoicing/invoice-photo-core'

describe('mentionsAttachment', () => {
  it('tekst o zdjęciu / pliku czeka na plik', () => {
    expect(mentionsAttachment('Wystaw fakture na podstawie tego zdjecia. Jest to faktura sprzedażowa')).toBe(true)
    expect(mentionsAttachment('w załączniku faktura')).toBe(true)
    expect(mentionsAttachment('przesyłam skan')).toBe(true)
    expect(mentionsAttachment('wysyłam PDF')).toBe(true)
  })
  it('zwykłe pytanie – bez czekania', () => {
    expect(mentionsAttachment('ile mam do zapłaty VAT za listopad?')).toBe(false)
    expect(mentionsAttachment('A w kupcach?')).toBe(false)
  })
})

describe('formatPhotoDraft – nazwa nabywcy z rejestru', () => {
  const base = {
    number: '521/2026',
    buyerName: 'PIOTRKOWSKIE STOWARZYSZENIE',
    buyerNip: '7712345678',
    gross: 100,
    currency: 'PLN',
    issueDate: '2026-12-01',
    paymentMethod: null,
    paid: false,
    warnings: [],
    link: 'https://x',
  }
  it('dopisek, gdy nazwa wzięta z rejestru', () => {
    expect(formatPhotoDraft({ ...base, buyerFromRegistry: true })).toContain('(nazwa z rejestru po NIP)')
  })
  it('bez dopisku, gdy nazwa ze zdjęcia', () => {
    expect(formatPhotoDraft(base)).not.toContain('z rejestru')
  })
})
