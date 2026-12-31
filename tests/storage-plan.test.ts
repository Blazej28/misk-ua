import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_STORAGE_BILLING,
  parseStorageBilling,
  storageBilledIn,
  storageBillingFromSetting,
  countCharge,
  storageCharge,
  whatsappCharge,
} from '@/lib/billing/storage-plan'
import { fullGbMonthUsd, paidReplies, unitCostRows } from '@/lib/billing/unit-costs'

const GB = 1024 ** 3
const s = { pack_gb: 10, pack_price: 7 }

describe('dopłata za przestrzeń', () => {
  it('w limicie nic, ponad limit każda rozpoczęta paczka', () => {
    expect(storageCharge(10 * GB, 10, s)).toMatchObject({ packs: 0, amount: 0 })
    expect(storageCharge(10 * GB + 1, 10, s)).toMatchObject({ packs: 1, amount: 7 })
    expect(storageCharge(20 * GB, 10, s)).toMatchObject({ packs: 1, amount: 7 })
    expect(storageCharge(35 * GB, 10, s)).toMatchObject({ packs: 3, amount: 21 })
  })
  it.skipIf(IS_UA)('domyślnie od grudnia 2026, wyłączona nie działa', () => {
    expect(storageBilledIn(DEFAULT_STORAGE_BILLING, '2026-11')).toBe(false)
    expect(storageBilledIn(DEFAULT_STORAGE_BILLING, '2026-12')).toBe(true)
    expect(storageBilledIn({ ...DEFAULT_STORAGE_BILLING, enabled: false }, '2027-06')).toBe(false)
  })
  it('formularz: przecinek w cenie, odrzuca zły miesiąc i paczkę 0 GB', () => {
    const wa = {
      wa_price: '0,1',
      wa_marketing_price: '0,3',
      question_price: '1,98',
      doc_price: '0,18',
      photo_price: '0,01',
    }
    const f = { enabled: true, from_month: '2027-02', pack_gb: '10', pack_price: '7,5', ...wa }
    expect(parseStorageBilling(f)).toEqual({
      enabled: true,
      from_month: '2027-02',
      pack_gb: 10,
      pack_price: 7.5,
      wa_price: 0.1,
      wa_marketing_price: 0.3,
      question_price: 1.98,
      doc_price: 0.18,
      photo_price: 0.01,
    })
    expect(parseStorageBilling({ ...f, wa_price: '' })).toHaveProperty('error')
    expect(parseStorageBilling({ ...f, from_month: '2027-13' })).toHaveProperty('error')
    expect(parseStorageBilling({ ...f, pack_gb: 0 })).toHaveProperty('error')
    expect(parseStorageBilling({ ...f, pack_price: '' })).toHaveProperty('error')
  })
  it('uszkodzone ustawienie = domyślne', () => {
    expect(storageBillingFromSetting('{zle')).toEqual(DEFAULT_STORAGE_BILLING)
    expect(storageBillingFromSetting(null)).toEqual(DEFAULT_STORAGE_BILLING)
  })
  it('cena paczki to co najmniej dwukrotność kosztu (marża 100%) przy kursie 4,142', () => {
    const cost = fullGbMonthUsd() * 4.142 * DEFAULT_STORAGE_BILLING.pack_gb
    expect(DEFAULT_STORAGE_BILLING.pack_price).toBeGreaterThanOrEqual(cost * 2)
  })
})

describe('dopłata za WhatsApp i pytania', () => {
  const p = DEFAULT_STORAGE_BILLING
  it('odpowiedzi i powiadomienia w limicie pakietu, potem każda płatna; marketing od pierwszej', () => {
    expect(whatsappCharge({ conversation: 60, notification: 40, marketing: 0 }, 100, p).amount).toBe(0)
    expect(whatsappCharge({ conversation: 63, notification: 42, marketing: 1 }, 100, p)).toMatchObject({
      over: 5,
      amount: 0.8,
    })
  })
  it('pytania do MiSKi: w limicie nic, potem 50 pytań za 99 zł', () => {
    expect(countCharge(30, 30, p.question_price).amount).toBe(0)
    expect(countCharge(80, 30, p.question_price)).toMatchObject({ over: 50, amount: 99 })
  })
})

describe('koszty jednostkowe', () => {
  it('cena dokumentu i zdjęcia to co najmniej dwukrotność kosztu przy kursie 4,142', () => {
    const cost = Object.fromEntries(unitCostRows(4.142, { app: null, whatsapp: null }).map(r => [r.key, r.cost ?? 0]))
    expect(DEFAULT_STORAGE_BILLING.doc_price).toBeGreaterThanOrEqual(cost.document * 2)
    expect(DEFAULT_STORAGE_BILLING.photo_price).toBeGreaterThanOrEqual(cost.photo * 2)
  })
  it('Meta liczy odpowiedzi dopiero od 1001. w miesiącu', () => {
    expect(paidReplies(1000)).toBe(0)
    expect(paidReplies(1200)).toBe(200)
  })
  it('przelicza po kursie i pokazuje brak pomiaru zamiast zera', () => {
    const rows = Object.fromEntries(
      unitCostRows(4, { app: { avg_usd: 0.17, count: 18 }, whatsapp: null }).map(r => [r.key, r.cost]),
    )
    expect(rows).toMatchObject({ miska_app: 0.68, miska_wa: null, wa_in: 0, wa_reply: 0.0488, wa_marketing: 0.1464 })
  })
})
