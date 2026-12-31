import { describe, expect, it } from 'vitest'
import { accountingPolicyHtml } from '@/lib/gl/documentation'

describe('zasady rachunkowości', () => {
  it('plan kont po zespołach, metody amortyzacji, pola do uzupełnienia', () => {
    const html = accountingPolicyHtml({
      company: { name: 'A&B sp. z o.o.', nip: '5260250274' },
      year: 2026,
      fiscalFrom: '2026-01-01',
      fiscalTo: '2026-12-31',
      accounts: [
        { number: '010', name: 'Środki trwałe', type: 'aktywne' },
        { number: '201', name: 'Rozrachunki z odbiorcami', type: 'aktywno-pasywne', settlement: true },
        { number: '400-NKUP', name: 'Amortyzacja NKUP', type: 'wynikowe', tax_flag: 'nkup' },
      ],
      assets: [{ kind: 'st', method: 'linear', rate: 20, book_method: 'linear', book_rate: 10 }],
    })
    expect(html).toContain('A&amp;B sp. z o.o.')
    expect(html).toContain('Zespół 0 – Aktywa trwałe')
    expect(html).toContain('rozrachunkowe')
    expect(html).toContain('NKUP')
    expect(html).toContain('liniowa 20% (bilansowo: liniowa 10%)')
    expect(html).toContain('do uzupełnienia przez kierownika jednostki')
    expect(html).not.toContain('układzie kalkulacyjnym')
  })
})
