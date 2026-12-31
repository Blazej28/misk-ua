import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hasTaxIdLength, isValidUaCompanyCode, isValidUaTaxId, taxIdsInText } from '@/lib/country/ua/ids'
import { UA_DEMO_DATA } from '@/lib/country/ua/demo-data'
import { buildInvoice, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import { isPublicApi } from '@/lib/auth/api-access'
import { normalizePkd } from '@/lib/tax-forms'

const EDRPOU = '41001236'
const RNOKPP = '3123456789'

describe('коди компаній UA', () => {
  it('ЄДРПОУ і РНОКПП з контрольною цифрою', () => {
    expect(isValidUaCompanyCode(EDRPOU)).toBe(true)
    expect(isValidUaCompanyCode('4100 1236')).toBe(true)
    expect(isValidUaCompanyCode(RNOKPP)).toBe(true)
    expect(isValidUaCompanyCode('41001237')).toBe(false)
    expect(isValidUaCompanyCode('410012')).toBe(false)
    expect(isValidUaCompanyCode('')).toBe(false)
  })
  it('ІПН – лише для контрагента, не код компанії', () => {
    expect(isValidUaTaxId('410012326597')).toBe(true)
    expect(isValidUaCompanyCode('410012326597')).toBe(false)
    expect(hasTaxIdLength('410012326597')).toBe(true)
  })
  it('код у призначенні платежу, а не дата', () => {
    expect(taxIdsInText(`Оплата за рахунком 5, код ${EDRPOU}`)).toEqual([EDRPOU])
    expect(taxIdsInText('Оплата від 22.12.2026, рах. 22122026')).toEqual([])
    expect(taxIdsInText(`ФОП ${RNOKPP}`)).toEqual([RNOKPP])
  })
  it('перевірка коду доступна гостю під час реєстрації', () => {
    expect(isPublicApi('POST', '/api/auth/check-nip')).toBe(true)
  })
})

describe('рахунок українському покупцю', () => {
  const input = (over: Partial<InvoiceInput>): InvoiceInput =>
    ({
      company_id: 'c',
      kind: 'VAT',
      issue_date: '2026-12-23',
      sale_date: '2026-12-23',
      buyer_name: 'ТОВ «Покупець»',
      buyer_id_type: 'NIP',
      buyer_nip: EDRPOU,
      currency: 'UAH',
      items: [{ name: 'Послуга', unit: 'шт', quantity: 1, unit_price: 100, vat_rate: '20' }],
      ...over,
    }) as unknown as InvoiceInput
  it.each([EDRPOU, RNOKPP, '410012326597'])('код %s приймається, країна UA', code => {
    const r = buildInvoice(input({ buyer_nip: code }), true)
    expect('errors' in r ? r.errors : []).toEqual([])
    if (!('errors' in r)) expect(r.row).toMatchObject({ buyer_nip: code, buyer_country: 'UA' })
  })
  it('неправильний код відхиляється', () => {
    const r = buildInvoice(input({ buyer_nip: '41001237' }), true)
    expect('errors' in r && r.errors.join()).toContain('ЄДРПОУ')
  })
})

describe('КВЕД', () => {
  // Умова з бази (scripts/282): демо не запускалося, бо база вимагала польський код з літерою
  const sql = readFileSync('scripts/282-kved-demo.sql', 'utf8')
  const re = new RegExp(sql.match(/pkd_main ~ '(\^\[0-9\]\{2\}\\\.\[0-9\]\{2\}\$)'\)/)![1])
  it.each(Object.entries(UA_DEMO_DATA))('демо %s має код, який приймає база', (_, ds) => {
    expect(ds.company.pkd_main).toMatch(re)
    expect(normalizePkd(ds.company.pkd_main)).toBe(ds.company.pkd_main)
  })
})
