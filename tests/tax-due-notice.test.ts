import { describe, expect, it } from 'vitest'
import { isTaxUrgent, settledNotices, taxDueFirst, taxDueRecipients } from '@/lib/tax/due-notice'

describe('powiadomienie o podatku do zapłaty', () => {
  it('dostaje każdy właściciel i osoba z finansami, raz; księgowa i kadry nie', () => {
    expect(
      taxDueRecipients([
        { user_id: 'wlasciciel-1', role: 'company_owner', permissions: null },
        { user_id: 'wlasciciel-2', role: 'company_owner', permissions: null },
        { user_id: 'wlasciciel-1', role: 'accountant', permissions: ['finance'] },
        { user_id: 'admin', role: 'company_admin', permissions: ['finance', 'invoices'] },
        { user_id: 'ksiegowa', role: 'accountant', permissions: ['finance'] },
        { user_id: 'kadry', role: 'hr', permissions: ['hr'] },
        { user_id: null, role: 'company_owner', permissions: null },
      ]),
    ).toEqual(['wlasciciel-1', 'wlasciciel-2', 'admin'])
  })

  it('pilne: termin minął, dziś albo jutro', () => {
    expect(isTaxUrgent(['2026-12-28'], '2026-12-28')).toBe(true)
    expect(isTaxUrgent(['2026-12-29'], '2026-12-28')).toBe(true)
    expect(isTaxUrgent(['2026-12-20', null], '2026-12-28')).toBe(true)
    expect(isTaxUrgent(['2026-12-31', null], '2026-12-28')).toBe(false)
  })

  it('gaśnie dopiero, gdy żadna pozycja z powiadomienia nie czeka na zapłatę', () => {
    const n = (id: string, ids?: string[]) => ({ id, metadata: ids ? { obligation_ids: ids } : null })
    expect(settledNotices([n('a', ['vat']), n('b', ['vat', 'cit']), n('c')], new Set(['cit']))).toEqual(['a'])
  })

  it('w dzwonku nieprzeczytany podatek jest pierwszy', () => {
    const list = [
      { id: 1, type: 'system', status: 'unread' },
      { id: 2, type: 'tax_due', status: 'read' },
      { id: 3, type: 'tax_due', status: 'unread' },
    ]
    expect(taxDueFirst(list).map(x => x.id)).toEqual([3, 1, 2])
  })
})
