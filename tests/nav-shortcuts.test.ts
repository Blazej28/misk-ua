import { describe, expect, it } from 'vitest'
import { sanitizeShortcuts } from '@/lib/nav-shortcuts-core'

describe('sanitizeShortcuts', () => {
  it('zawsze zwraca 4 miejsca', () => {
    expect(sanitizeShortcuts(null)).toEqual([null, null, null, null])
    expect(sanitizeShortcuts([{ href: '/invoices', title: 'Faktury' }])).toEqual([{ href: '/invoices', title: 'Faktury' }, null, null, null])
  })
  it('odrzuca adresy spoza aplikacji i ucina nadmiar', () => {
    const r = sanitizeShortcuts([{ href: 'https://zly.pl' }, { href: '//zly.pl' }, { href: '/ok' }, null, { href: '/piaty' }])
    expect(r).toEqual([null, null, { href: '/ok', title: '/ok' }, null])
  })
})
