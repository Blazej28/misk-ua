import { describe, expect, it } from 'vitest'
import {
  addStat,
  billCategory,
  messageLimitHit,
  metaCategory,
  parseBillingSettings,
  pickRate,
  planForMode,
  quote,
  recipientCountry,
  settle,
  shouldWarnLow,
  smsSegments,
  type RateRow,
  type StatRow,
} from '@/lib/comm-billing/core'

const rate = (p: Partial<RateRow>): RateRow => ({
  id: Math.random().toString(36).slice(2),
  plan: 'business_plus',
  channel: 'whatsapp',
  country: 'PL',
  category: 'utility',
  provider_cost: 0.0122,
  cost_currency: 'USD',
  client_price: 0.15,
  margin_pct: null,
  valid_from: '2026-01-01',
  valid_to: null,
  active: true,
  ...p,
})
const fx = { USD: 3.65, EUR: 4.25, PLN: 1 }
const at = new Date('2026-12-09T10:00:00Z')

describe('comm-billing core (28E)', () => {
  it('wariant z trybu nadawcy', () => {
    expect(planForMode('misk')).toBe('business_plus')
    expect(planForMode('own')).toBe('business')
    expect(planForMode('manual')).toBe('basic')
  })

  it('kraj odbiorcy z numeru', () => {
    expect(recipientCountry('+48600100200')).toBe('PL')
    expect(recipientCountry('+421900123456')).toBe('SK')
    expect(recipientCountry('+380501234567')).toBe('UA')
    expect(recipientCountry('+999')).toBe('*')
  })

  it('kategoria: SMS, okno 24 h = obsługa, szablon = użytkowy / marketing', () => {
    expect(billCategory('sms', 'api')).toBe('sms')
    expect(billCategory('whatsapp', 'api')).toBe('service')
    expect(billCategory('whatsapp', 'api_template', 'notification')).toBe('utility')
    expect(billCategory('whatsapp', 'api_template', 'marketing')).toBe('marketing')
    expect(metaCategory('marketing_lite')).toBe('marketing')
    expect(metaCategory('authentication_international')).toBe('authentication')
    expect(metaCategory('xyz')).toBeNull()
  })

  it('części SMS: GSM 160/153, polskie znaki 70/67', () => {
    expect(smsSegments('a'.repeat(160))).toBe(1)
    expect(smsSegments('a'.repeat(161))).toBe(2)
    expect(smsSegments('ą'.repeat(70))).toBe(1)
    expect(smsSegments('ą'.repeat(71))).toBe(2)
    expect(smsSegments('ą'.repeat(135))).toBe(3)
  })

  it('wybór stawki: wariant+kraj przed ogólnymi, daty obowiązywania, nieaktywne pomijane', () => {
    const rates = [
      rate({ plan: '*', country: '*', client_price: 1 }),
      rate({ country: '*', client_price: 0.5 }),
      rate({ client_price: 0.2, valid_from: '2026-01-01' }),
      rate({ client_price: 0.3, valid_from: '2026-12-01' }),
      rate({ client_price: 9, valid_from: '2027-01-01' }),
      rate({ client_price: 8, active: false, valid_from: '2026-12-05' }),
    ]
    expect(
      pickRate(rates, { plan: 'business_plus', channel: 'whatsapp', category: 'utility', country: 'PL', at })
        ?.client_price,
    ).toBe(0.3)
    expect(
      pickRate(rates, { plan: 'business_plus', channel: 'whatsapp', category: 'utility', country: 'SK', at })
        ?.client_price,
    ).toBe(0.5)
    expect(
      pickRate(rates, { plan: 'business', channel: 'whatsapp', category: 'utility', country: 'SK', at })?.client_price,
    ).toBe(1)
    expect(pickRate(rates, { plan: 'business', channel: 'sms', category: 'sms', country: 'PL', at })).toBeNull()
  })

  it('wycena: cena stała, marża %, brak stawki', () => {
    const q = quote([rate({ channel: 'sms', category: 'sms', provider_cost: 0.0457, client_price: 0.28 })], fx, {
      plan: 'business_plus',
      channel: 'sms',
      category: 'sms',
      country: 'PL',
      units: 2,
      at,
    })
    expect(q?.price).toBe(0.56)
    expect(q?.providerCost).toBe(0.0914)
    const m = quote([rate({ client_price: null, margin_pct: 100 })], fx, {
      plan: 'business_plus',
      channel: 'whatsapp',
      category: 'utility',
      country: 'PL',
      units: 1,
      at,
    })
    expect(m?.price).toBeCloseTo(0.0122 * 3.65 * 2, 4)
    // Business Plus bez stawki: nie wysyłamy automatycznie (MiSK nie dopłaca)
    expect(
      quote([], fx, { plan: 'business_plus', channel: 'whatsapp', category: 'utility', country: 'PL', units: 1, at }),
    ).toBeNull()
    // Business bez stawki: 0 (firma płaci dostawcy sama)
    expect(
      quote([], fx, { plan: 'business', channel: 'whatsapp', category: 'utility', country: 'PL', units: 1, at })?.price,
    ).toBe(0)
    // Marża bez kursu waluty – brak ceny
    expect(
      quote([rate({ client_price: null, margin_pct: 50, cost_currency: 'GBP' })], fx, {
        plan: 'business_plus',
        channel: 'whatsapp',
        category: 'utility',
        country: 'PL',
        units: 1,
        at,
      }),
    ).toBeNull()
  })

  it('rozliczenie: zwrot przy błędzie, korekta kategorii', () => {
    expect(settle({ hold: 0.3, status: 'failed' })).toEqual({ price: 0, diff: 0.3 })
    expect(settle({ hold: 0.15, status: 'delivered', finalPrice: 0.05 })).toEqual({ price: 0.05, diff: 0.1 })
    expect(settle({ hold: 0.15, status: 'delivered', finalPrice: 0.3 })).toEqual({ price: 0.3, diff: -0.15 })
    expect(settle({ hold: 0.15, status: 'delivered' })).toEqual({ price: 0.15, diff: 0 })
  })

  it('limity masowej wysyłki i ostrzeżenie o niskim saldzie', () => {
    expect(messageLimitHit({ hourly_messages: 10, daily_messages: 0 }, 10, 10)).toBe('hourly_messages')
    expect(messageLimitHit({ hourly_messages: 0, daily_messages: 100 }, 5, 100)).toBe('daily_messages')
    expect(messageLimitHit({ hourly_messages: 0, daily_messages: 0 }, 999, 999)).toBeNull()
    const now = new Date('2026-12-09T12:00:00Z')
    expect(shouldWarnLow(5, 10, null, now)).toBe(true)
    expect(shouldWarnLow(15, 10, null, now)).toBe(false)
    expect(shouldWarnLow(5, 0, null, now)).toBe(false)
    expect(shouldWarnLow(5, 10, '2026-12-09T01:00:00Z', now)).toBe(false)
    expect(shouldWarnLow(5, 10, '2026-12-08T01:00:00Z', now)).toBe(true)
  })

  it('ustawienia: domyślnie wyłączone, kurs waluty wersji = 1', () => {
    const s = parseBillingSettings('{"enabled":true,"fx":{"USD":"3,7","xx":5}}', 'PLN')
    expect(s.enabled).toBe(true)
    expect(s.fx).toEqual({ PLN: 1, USD: 3.7 })
    expect(parseBillingSettings(null, 'EUR').enabled).toBe(false)
    expect(parseBillingSettings('zły json', 'UAH').fx).toEqual({ UAH: 1 })
  })

  it('statystyka: marża = przychód + pakiety − koszt', () => {
    const m = new Map<string, StatRow>()
    addStat(m, 'a', { messages: 1, revenue: 0.3, cost: 0.13 })
    addStat(m, 'a', { packages: 39 })
    expect(m.get('a')).toMatchObject({ messages: 1, revenue: 0.3, packages: 39, cost: 0.13, margin: 39.17 })
  })
})
