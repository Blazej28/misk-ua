import { describe, expect, it } from 'vitest'
import { defaultCompanyLines, shortCompanyName, signatureHtml, signatureText } from '@/lib/email/signature'

const sig = {
  enabled: true,
  full_name: 'Andrzej Demchuk',
  phone: '733 987 008',
  company_lines: 'FACHOWCY Sp. z o.o.\n80-283 Gdańsk\nul. Potokowa 2\ntel. +48 502 108 820\nNIP: 604-022-65-58\nKRS: 0000926966',
  show_logo: true,
  theme: 'dark' as const,
}

describe('stopki maili', () => {
  it('skraca formę prawną i składa dane firmy', () => {
    expect(shortCompanyName('FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ')).toBe('FACHOWCY Sp. z o.o.')
    expect(
      defaultCompanyLines({ name: 'FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ', postal_code: '80-283', city: 'Gdańsk', street: 'Potokowa 2', nip: '6040226558', krs: '0000926966' }),
    ).toBe('FACHOWCY Sp. z o.o.\n80-283 Gdańsk\nul. Potokowa 2\nNIP: 604-022-65-58\nKRS: 0000926966')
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
    expect(signatureText(sig).split('\n').slice(0, 4)).toEqual(['--', 'Andrzej Demchuk', 'tel: 733 987 008', 'FACHOWCY Sp. z o.o.'])
  })
})
