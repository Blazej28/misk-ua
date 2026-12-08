import { afterEach, describe, expect, it, vi } from 'vitest'
import { getNbuRate, CURRENCIES } from '@/lib/invoicing/nbu'
import { COMMON_VAT_RATES, getVatRate } from '@/lib/invoicing/vat'
import { amountInWords, formatMoney } from '@/lib/invoicing/calc'
import { DEFAULT_VAT, HOME_CURRENCY, currencyShort } from '@/lib/invoicing/home-currency'
import { IW_CURRENCY, IW_DEFAULT_VAT, IW_VAT_RATES, iwMoney } from '@/lib/invoicing/invoice-wa-texts'

afterEach(() => vi.unstubAllGlobals())

describe('MiSK Україна: faktury w hrywnach', () => {
  it('waluta UAH i ПДВ 20% domyślnie, bez polskich stawek w formularzu', () => {
    expect(HOME_CURRENCY).toBe('UAH')
    expect(DEFAULT_VAT).toBe('20')
    expect(CURRENCIES[0]).toBe('UAH')
    expect(COMMON_VAT_RATES.map(r => r.code)).toEqual(['20', '14', '7', '0', 'zw', 'np I', 'bez'])
    expect(getVatRate('nieznana').percent).toBe(20)
    expect(currencyShort('UAH')).toBe('грн')
    expect(currencyShort('EUR')).toBe('EUR')
  })

  it('WhatsApp wystawia w UAH z 20%', () => {
    expect(IW_CURRENCY).toBe('UAH')
    expect(IW_DEFAULT_VAT).toBe(20)
    expect(IW_VAT_RATES).not.toContain(23)
    expect(iwMoney(5000)).toBe('5 000,00 грн')
  })

  it('сума прописом', () => {
    expect(amountInWords(6150)).toBe('шість тисяч сто пʼятдесят гривень 00 копійок')
    expect(amountInWords(41.21)).toBe('сорок одна гривня 21 копійка')
    expect(formatMoney(10)).toContain('UAH')
  })

  it('kurs НБУ na dzień operacji', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify([{ r030: 978, txt: 'Євро', rate: 48.6123, cc: 'EUR', exchangedate: '08.12.2026' }])))
    vi.stubGlobal('fetch', fetchMock)
    const r = await getNbuRate('eur', '2026-12-08')
    expect(r).toEqual({ currency: 'EUR', rate: 48.6123, date: '2026-12-08', table: 'НБУ 08.12.2026' })
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('valcode=EUR&date=20261208')
    expect(await getNbuRate('UAH', '2026-12-08')).toMatchObject({ rate: 1 })
  })

  it('brak kursu НБУ to błąd', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]')))
    await expect(getNbuRate('XYZ', '2026-12-08')).rejects.toThrow('НБУ')
  })
})
