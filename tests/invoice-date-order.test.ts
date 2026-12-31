import { describe, it, expect } from 'vitest'
import { issueDateConflict, latestInSequence } from '@/lib/invoicing/numbering'
import { patternRegex } from '@/lib/invoicing/ksef-numbering'
import { parseProtocolReply, formatDraftForWhatsApp, type DraftSummary } from '@/lib/invoicing/protocol-core'
import { normalizeText } from '@/lib/whatsapp/router'

const rows = [
  { number: '4/11/2026', date: '2026-11-27' },
  { number: '5/11/2026', date: '2026-11-28' },
  { number: '1/12/2026', date: '2026-12-01' },
  { number: 'ADB/120', date: '2026-12-01' },
  { number: 'ADB/119', date: '2026-11-25' },
]

describe('kolejność dat faktur w numeracji', () => {
  it('numeracja od 1 co miesiąc: faktura z 30.11 po grudniowej jest w porządku', () => {
    const re = patternRegex('{NR}/{MM}/{RRRR}', 'monthly', '2026-11-30')
    const last = latestInSequence(rows, re)
    expect(last).toEqual({ number: '5/11/2026', date: '2026-11-28' })
    expect(issueDateConflict(last, '2026-11-30', '2026-12-01')).toBeNull()
  })
  it('numeracja ciągła przez miesiące: po grudniowej nie wystawimy z datą listopadową', () => {
    const re = patternRegex('{NR}/{MM}/{RRRR}', 'yearly', '2026-11-30')
    const last = latestInSequence(rows, re)
    expect(last).toEqual({ number: '1/12/2026', date: '2026-12-01' })
    const msg = issueDateConflict(last, '2026-11-30', '2026-12-01')!
    expect(msg).toContain('Не можна виставити рахунок з датою 30.11.2026')
    expect(msg).toContain('1/12/2026 з датою 01.12.2026')
  })
  it('numeracja bez miesiąca (Adbal): liczy się data ostatniej faktury', () => {
    const re = patternRegex('ADB/{NR}', 'never', '2026-11-30')
    const last = latestInSequence(rows, re)
    expect(last).toEqual({ number: 'ADB/120', date: '2026-12-01' })
    expect(issueDateConflict(last, '2026-11-30', '2026-12-03')).toContain(
      'датою 01.12.2026 (як останній) або сьогоднішньою (03.12.2026)',
    )
    expect(issueDateConflict(last, '2026-12-01', '2026-12-03')).toBeNull()
    expect(issueDateConflict(null, '2026-11-01', '2026-12-03')).toBeNull()
  })
  it('odpowiedź DATA WYSTAWIENIA zmienia datę wystawienia', () => {
    const p = (t: string) => parseProtocolReply(normalizeText(t), '2026-12-01')
    expect(p('DATA WYSTAWIENIA DZIŚ')).toEqual({ kind: 'issue_date', date: '2026-12-01' })
    expect(p('data wystawienia 30.11.2026')).toEqual({ kind: 'issue_date', date: '2026-11-30' })
    expect(p('DATA 30.11.2026')).toEqual({ kind: 'date', date: '2026-11-30' })
  })
  it('szkic na WhatsAppie pokazuje datę wystawienia', () => {
    const s: DraftSummary = {
      invoiceId: 'x',
      companyName: 'F',
      buyerName: 'B',
      buyerNip: null,
      items: [{ name: 'Tynki', unit: 'm2', quantity: 10, unit_price: 50, net: 500, vat_rate: '8' }],
      net: 500,
      vat: 40,
      gross: 540,
      currency: 'PLN',
      issueDate: '2026-11-30',
      saleDate: '2026-11-30',
      dueDate: null,
      dueDays: null,
      splitPayment: false,
      projectName: 'Leśna',
      projectHow: null,
      projectOptions: [],
      nextNumber: '6/11/2026',
      warnings: [],
      link: 'https://example.test/x',
    }
    expect(formatDraftForWhatsApp(s)).toContain('Дата виставлення 30.11.2026 · Дата продажу 30.11.2026')
  })
})
