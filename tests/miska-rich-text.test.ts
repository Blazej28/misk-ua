import { describe, it, expect } from 'vitest'
import { parseMiskaLine } from '@/lib/si-msk/rich-text'

describe('linki w odpowiedziach MiSKI', () => {
  it('goły link do szkicu faktury → link w aplikacji', () => {
    const p = parseMiskaLine('Sprawdź szkic i wystaw go przyciskiem „Wystaw”: https://mojasuperksiegowa.pl/invoices/sales/8ef5?firma=company-1')
    expect(p[1]).toEqual({ kind: 'link', text: 'https://mojasuperksiegowa.pl/invoices/sales/8ef5?firma=company-1', href: '/invoices/sales/8ef5?firma=company-1', internal: true })
  })
  it('link w formacie [tekst](adres) i pogrubienie', () => {
    const p = parseMiskaLine('1. HOSSA – **brutto 30 413,74 zł** – [otwórz szkic](https://mojasuperksiegowa.pl/invoices/sales/abc)')
    expect(p.find(x => x.kind === 'bold')).toEqual({ kind: 'bold', text: 'brutto 30 413,74 zł' })
    expect(p.at(-1)).toEqual({ kind: 'link', text: 'otwórz szkic', href: '/invoices/sales/abc', internal: true })
  })
  it('kropka po adresie nie wchodzi do linku, obce strony otwierają się w nowej karcie', () => {
    const p = parseMiskaLine('Zobacz https://www.gov.pl/web/kas.')
    expect(p[1]).toMatchObject({ kind: 'link', href: 'https://www.gov.pl/web/kas', internal: false })
    expect(p[2]).toEqual({ kind: 'text', text: '.' })
  })
  it('javascript: nie staje się linkiem', () => {
    expect(parseMiskaLine('[klik](javascript:alert(1))').every(x => x.kind !== 'link')).toBe(true)
  })
})
