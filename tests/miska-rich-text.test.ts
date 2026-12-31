import { describe, it, expect } from 'vitest'
import { parseMiskaLine, whatsappLinks } from '@/lib/si-msk/rich-text'

describe('linki w odpowiedziach MiSKi', () => {
  it('goły link do szkicu faktury → link w aplikacji', () => {
    const p = parseMiskaLine(
      'Sprawdź szkic i wystaw go przyciskiem „Wystaw”: https://mojasuperksiegowa.pl/invoices/sales/8ef5?firma=company-1',
    )
    expect(p[1]).toEqual({
      kind: 'link',
      text: 'https://mojasuperksiegowa.pl/invoices/sales/8ef5?firma=company-1',
      href: '/invoices/sales/8ef5?firma=company-1',
      internal: true,
    })
  })
  it('link w formacie [tekst](adres) i pogrubienie', () => {
    const p = parseMiskaLine(
      '1. HOSSA – **brutto 30 413,74 zł** – [otwórz szkic](https://mojasuperksiegowa.pl/invoices/sales/abc)',
    )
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

describe('gołe ścieżki ekranów i linki na WhatsAppie', () => {
  it('ścieżka ekranu w tekście jest klikalna w aplikacji', () => {
    const p = parseMiskaLine('Ustawienia → Integracje → KSeF (/integrations/ksef).')
    expect(p).toContainEqual({ kind: 'link', text: '/integrations/ksef', href: '/integrations/ksef', internal: true })
    expect(p.at(-1)).toEqual({ kind: 'text', text: ').' })
  })
  it('ścieżka z parametrem', () => {
    expect(parseMiskaLine('Zakładka: /invoices/bank?filter=uncovered')).toContainEqual({
      kind: 'link',
      text: '/invoices/bank?filter=uncovered',
      href: '/invoices/bank?filter=uncovered',
      internal: true,
    })
  })
  it('daty, ułamki i nieznane ścieżki zostają tekstem', () => {
    for (const t of ['faktura 12/2026', 'stawka 1/2 etatu', 'plik /tmp/x', 'a/invoices'])
      expect(parseMiskaLine(t).every(x => x.kind !== 'link')).toBe(true)
  })
  it('WhatsApp: [tekst](adres) → tekst: pełny adres, ścieżka → pełny adres', () => {
    expect(
      whatsappLinks(
        'Otwórz [Integracje KSeF](https://mojasuperksiegowa.pl/integrations/ksef).',
        'https://mojasuperksiegowa.pl',
      ),
    ).toBe('Otwórz Integracje KSeF: https://mojasuperksiegowa.pl/integrations/ksef.')
    expect(whatsappLinks('Wejdź w /invoices/bank?filter=uncovered i dopasuj.', 'https://mojasuperksiegowa.pl/')).toBe(
      'Wejdź w https://mojasuperksiegowa.pl/invoices/bank?filter=uncovered i dopasuj.',
    )
    expect(whatsappLinks('[szkic](/invoices/sales/abc)', 'https://x.pl')).toBe('szkic: https://x.pl/invoices/sales/abc')
    expect(whatsappLinks('Faktura 12/2026 i https://mojasuperksiegowa.pl/client', 'https://mojasuperksiegowa.pl')).toBe(
      'Faktura 12/2026 i https://mojasuperksiegowa.pl/client',
    )
  })
})
