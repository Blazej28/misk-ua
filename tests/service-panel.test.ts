import { describe, expect, it } from 'vitest'
import {
  packageReferralItems,
  marginReport,
  promoAmount,
  packageCharge,
  effectivePackage,
  officeClientCounts,
  officeLinks,
  independentAccountants,
  companyMailDomain,
  type MarginInput,
} from '@/lib/service-panel/core'

describe('obsługa programu: biuro obsługujące firmę', () => {
  const rows = [
    { user_id: 'anna', company_id: 'biuro', role: 'company_owner' },
    { user_id: 'anna', company_id: 'k1', role: 'accountant' },
    { user_id: 'anna', company_id: 'k2', role: 'accountant' },
    { user_id: 'ola', company_id: 'biuro', role: 'employee' },
    { user_id: 'ola', company_id: 'k3', role: 'accountant' }, // pracownica biura bez roli właściciela/admina
    { user_id: 'jan', company_id: 'k1', role: 'company_owner' },
    { user_id: 'jan', company_id: 'jan-firma', role: 'accountant' }, // sam sobie księgowym: ta sama firma? nie – inna
    { user_id: 'ewa', company_id: 'sama', role: 'company_owner' },
    { user_id: 'ewa', company_id: 'sama', role: 'accountant' },
  ]
  it('łączy klienta z biurem właściciela lub administratora', () => {
    const l = officeLinks(rows)
    expect(l.get('k1')).toEqual(['biuro'])
    expect(l.get('k2')).toEqual(['biuro'])
    expect(l.get('k3')).toBeUndefined()
    expect(l.get('jan-firma')).toEqual(['k1'])
    expect(l.get('sama')).toBeUndefined() // firma nie jest biurem samej siebie
  })
  it('liczy klientów biura tylko wśród podanych firm', () => {
    const c = officeClientCounts(officeLinks(rows), new Set(['k1', 'biuro']))
    expect(c.get('biuro')).toBe(1)
  })
})

describe('obsługa programu: księgowa bez firmy biura w MiSK', () => {
  it('pokazuje księgową, która ma tylko role „Księgowa”, z jej firmami', () => {
    const rows = [
      { user_id: 'aga', company_id: 'k1', role: 'accountant' },
      { user_id: 'aga', company_id: 'k2', role: 'accountant' },
      { user_id: 'ola', company_id: 'biuro', role: 'employee' },
      { user_id: 'ola', company_id: 'k3', role: 'accountant' },
      { user_id: 'anna', company_id: 'biuro', role: 'company_owner' },
      { user_id: 'anna', company_id: 'k1', role: 'accountant' },
    ]
    const m = independentAccountants(rows)
    expect([...m.keys()]).toEqual(['aga'])
    expect(m.get('aga')).toEqual(['k1', 'k2'])
  })
  it('podaje tylko firmową domenę e-maila', () => {
    expect(companyMailDomain('a@KsiegowoscBiuro.pl')).toBe('ksiegowoscbiuro.pl')
    expect(companyMailDomain('a@gmail.com')).toBeNull()
    expect(companyMailDomain(null)).toBeNull()
  })
})

describe('obsługa programu: koszty i marże', () => {
  const GB = 1024 ** 3
  const input: MarginInput = {
    qty: {
      subscription: 10,
      sales_invoices: 100,
      ksef_invoices: 0,
      cost_invoices: 0,
      whatsapp_in: 10,
      whatsapp_out: 10,
      whatsapp_notification: 10,
      whatsapp_marketing: 0,
      ai_tokens: 2_000_000,
      storage_bytes: 10 * GB,
    },
    pricing: {
      subscription_price: 49,
      sales_invoice_price: 0.5,
      ksef_invoice_price: 0.2,
      cost_invoice_price: 0.8,
      whatsapp_in_price: 0.05,
      whatsapp_out_price: 0.05,
      whatsapp_notification_price: 0.15,
      whatsapp_marketing_price: 0.3,
      ai_1k_tokens_price: 0.03,
      storage_gb_price: 2,
    },
    ai_cost_pln: 30,
    messages_cost_pln: 5,
    messages_count: 20,
    stored_bytes: 10 * GB,
    model: {
      usd_pln: 4,
      storage_usd_gb_month: 0.125,
      backup_factor: 2,
      server_copies: 2,
      invoice_kb: 0,
      archive_years: 5,
      wa_out_direct_pln: 0.1,
    },
    fixed_pln: 400,
  }
  it('liczy przychód, koszt jednostkowy i marżę każdej pozycji', () => {
    const r = marginReport(input)
    const by = Object.fromEntries(r.lines.map(l => [l.key, l]))
    expect(by.subscription.revenue).toBe(490)
    expect(by.ai.revenue).toBe(60) // 2000 tys. × 0,03
    expect(by.ai.cost).toBe(30)
    expect(by.ai.unit_cost).toBe(0.015)
    expect(by.ai.margin_pct).toBe(50)
    expect(by.whatsapp.cost).toBe(1) // 10 powiadomień × 0,10
    expect(by.messages.cost).toBe(5)
    expect(by.messages.margin_pct).toBeNull()
  })
  it('dane liczy we wszystkich kopiach: kopie zapasowe × serwery', () => {
    const r = marginReport(input)
    expect(r.copies).toBe(4)
    expect(r.gb_month_cost).toBe(2) // 0,125 USD × 4 грн × 4 kopie
    const st = r.lines.find(l => l.key === 'storage')!
    expect(st.cost).toBe(20)
    expect(st.revenue).toBe(20)
  })
  it('odejmuje koszty stałe od marży całości', () => {
    const r = marginReport(input)
    expect(r.margin).toBeCloseTo(r.revenue - r.direct_cost - 400, 2)
  })
})

describe('obsługa programu: promocja na start', () => {
  const promo = { code: 'start-2027', free_until: '2027-03-15', discount_pct: 50, discount_until: '2027-12-31' }
  it('przed free_until 0 грн, potem rabat do discount_until, potem pełna kwota', () => {
    expect(promoAmount(100, '2026-12', promo)).toBe(0)
    expect(promoAmount(100, '2027-03', promo)).toBe(0)
    expect(promoAmount(100, '2027-04', promo)).toBe(50)
    expect(promoAmount(99.99, '2027-12', promo)).toBe(50)
    expect(promoAmount(100, '2028-01', promo)).toBe(100)
  })
  it('bez promocji kwota bez zmian', () => {
    expect(promoAmount(100, '2027-01', null)).toBe(100)
  })
})

describe('obsługa programu: kwota za pakiet', () => {
  const pkg = { code: 'firma_plus', name: 'Firma Plus', price_net: 149, yearly_months: 10 }
  const cp = {
    package_code: 'firma_plus',
    price_override: null,
    discount_pct: 0,
    billing_period: 'month' as const,
    office_pays: false,
    since: '2026-12-01',
    note: null,
  }
  const promo = { code: 'start-2027', free_until: '2027-03-15', discount_pct: 50, discount_until: '2027-12-31' }

  it('cena z cennika, przed datą rozpoczęcia bez faktury', () => {
    expect(packageCharge('2026-12', pkg, cp, null).amount).toBe(149)
    expect(packageCharge('2026-11', pkg, cp, null).billed).toBe(false)
  })
  it('promocja: 0 грн, potem 50%, łączy się z rabatem indywidualnym', () => {
    expect(packageCharge('2027-02', pkg, cp, promo).amount).toBe(0)
    expect(packageCharge('2027-04', pkg, cp, promo).amount).toBe(74.5)
    const r = packageCharge('2027-04', pkg, { ...cp, discount_pct: 10 }, promo)
    expect(r.discount_pct).toBe(55)
    expect(r.amount).toBe(67.05)
    expect(packageCharge('2028-01', pkg, cp, promo).amount).toBe(149)
  })
  it('cena indywidualna i płatność roczna tylko w miesiącu rozpoczęcia', () => {
    expect(packageCharge('2027-01', pkg, { ...cp, price_override: 99 }, null).amount).toBe(99)
    const y = { ...cp, billing_period: 'year' as const }
    expect(packageCharge('2026-12', pkg, y, null)).toMatchObject({ billed: true, months: 10, amount: 1490 })
    expect(packageCharge('2027-01', pkg, y, null).billed).toBe(false)
    expect(packageCharge('2027-12', pkg, y, null).billed).toBe(true)
  })
})

describe('obsługa programu: pakiet obowiązujący dziś', () => {
  const promo = { free_until: '2027-03-15' }
  it('w okresie próbnym najwyższy pakiet, potem wybrany albo 0 грн', () => {
    expect(effectivePackage('2026-12-16', null, promo)).toMatchObject({ code: 'firma_pro', trial_until: '2027-03-15' })
    expect(effectivePackage('2027-03-15', null, promo).code).toBe('start')
    const cp = { package_code: 'firma', since: '2027-03-15' }
    expect(effectivePackage('2027-01-10', cp, promo)).toMatchObject({ code: 'firma_pro', chosen: 'firma' })
    expect(effectivePackage('2027-03-20', cp, promo).code).toBe('firma')
    expect(effectivePackage('2027-03-20', null, null).code).toBe('start')
  })
})

describe('packageReferralItems – program polecający na fakturze za pakiet', () => {
  const names = { discount: 'Rabat', credit: 'Prowizje' }
  it('bez rabatu i salda nic nie odejmuje', () => {
    expect(packageReferralItems(249, { discountPct: 0, credit: null }, names)).toEqual({
      items: [],
      lines: [],
      deducted: 0,
    })
  })
  it('najpierw rabat, potem saldo prowizji, razem najwyżej do zera', () => {
    const r = packageReferralItems(100, { discountPct: 10, credit: { codeId: 'c1', balance: 500 } }, names)
    expect(r.items.map(i => i.unit_price)).toEqual([-10, -90])
    expect(r.lines).toEqual([
      { kind: 'discount', codeId: null, amountNet: 10, currency: 'UAH' },
      { kind: 'credit', codeId: 'c1', amountNet: 90, currency: 'UAH' },
    ])
    expect(r.deducted).toBe(100)
  })
  it('saldo mniejsze niż faktura odejmuje tylko saldo', () => {
    const r = packageReferralItems(149, { discountPct: 0, credit: { codeId: 'c1', balance: 12.45 } }, names)
    expect(r.items).toHaveLength(1)
    expect(r.deducted).toBe(12.45)
  })
})
