import { describe, expect, it } from 'vitest'
import { quoteOriginal } from '@/lib/email/inbound'
import { defaultCompanyLines, shortCompanyName, signatureHtml, signatureText } from '@/lib/email/signature'

const sig = {
  enabled: true,
  full_name: 'Andrzej Demchuk',
  phone: '733 987 008',
  company_lines:
    'FACHOWCY Sp. z o.o.\n80-283 Gdańsk\nul. Potokowa 2\ntel. +48 502 108 820\nNIP: 604-022-65-58\nKRS: 0000926966',
  show_logo: true,
  theme: 'dark' as const,
}

describe('stopki maili', () => {
  it('skraca formę prawną i składa dane firmy', () => {
    expect(shortCompanyName('FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ')).toBe('FACHOWCY Sp. z o.o.')
    expect(
      defaultCompanyLines({
        name: 'FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ',
        postal_code: '80-283',
        city: 'Gdańsk',
        street: 'Potokowa 2',
        nip: '6040226558',
        krs: '0000926966',
      }),
    ).toBe('FACHOWCY Sp. z o.o.\n80-283 Gdańsk\nul. Potokowa 2\nКод: 6040226558\nKRS: 0000926966')
    // Dane z GUS wielkimi literami, adres z miastem i kodem po przecinku
    expect(
      defaultCompanyLines({
        name: 'FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ',
        address: 'POTOKOWA 2, GDAŃSK, 80-283',
        city: 'GDAŃSK',
        postal_code: '80-283',
      }),
    ).toBe('FACHOWCY Sp. z o.o.\n80-283 Gdańsk\nul. Potokowa 2')
    expect(
      defaultCompanyLines({ street: 'ALEJA 3 MAJA 6/20', city: 'PIOTRKÓW TRYBUNALSKI', postal_code: '97-300' }),
    ).toBe('97-300 Piotrków Trybunalski\nAleja 3 Maja 6/20')
  })

  it('cytat oryginału pod odpowiedzią', () => {
    const q = quoteOriginal({
      from: 'jan@firma.pl',
      subject: 'PD: Przychody 2026',
      body: 'Dzień dobry,\nw załączniku <plik>',
      at: '2026-12-01T21:58:00Z',
    })
    expect(q.text).toContain('1 грудня 2026')
    expect(q.text).toContain('jan@firma.pl пише:\n> Dzień dobry,\n> w załączniku <plik>')
    expect(q.html).toContain('&lt;plik&gt;')
    expect(q.html).toContain('border-left')
  })

  it('HTML: logo, dane, klikalny telefon, escapowanie', () => {
    const html = signatureHtml({ ...sig, full_name: 'Jan <b>' }, 'https://x/logo')
    expect(html).toContain('src="https://x/logo"')
    expect(html).toContain('Jan &lt;b&gt;')
    expect(html).toContain('href="tel:+48502108820"')
    expect(html).toContain('tel: <a href="tel:733987008"')
    expect(html).toContain('#1e1e1e')
    expect(signatureHtml({ ...sig, show_logo: false }, 'https://x/logo')).not.toContain('<img')
  })

  it('wersja tekstowa', () => {
    expect(signatureText(sig).split('\n').slice(0, 4)).toEqual([
      '--',
      'Andrzej Demchuk',
      'tel: 733 987 008',
      'FACHOWCY Sp. z o.o.',
    ])
  })
})

describe('telefon w stopce', () => {
  it('formatuje numery', async () => {
    const { formatPhone } = await import('@/lib/email/signature')
    expect(formatPhone('+48725568766')).toBe('+48 725 568 766')
    expect(formatPhone('733987008')).toBe('733 987 008')
    expect(formatPhone('+49 30 1234')).toBe('+49 30 1234')
  })
})
