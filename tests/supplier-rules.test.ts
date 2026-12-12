import { describe, expect, it } from 'vitest'
import { buildSupplierRules, learningStats, ruleFor, supplierKey } from '@/lib/invoicing/supplier-rules'

describe('reguły dostawców (MiSKa uczy się z decyzji)', () => {
  it('klucz: NIP bez kresek i prefiksu, a bez NIP nazwa', () => {
    expect(supplierKey('PL 526-104-08-28', 'Orlen')).toBe('nip:5261040828')
    expect(supplierKey(null, '  ORLEN   S.A. ')).toBe('name:orlen s.a.')
    expect(supplierKey('', '')).toBeNull()
  })

  it('reguła powstaje z 2 ostatnich zgodnych decyzji', () => {
    const rules = buildSupplierRules([
      { sellerNip: '5261040828', sellerName: 'Orlen', categoryId: 'paliwo' },
      { sellerNip: '5261040828', sellerName: 'Orlen', categoryId: 'paliwo' },
      { sellerNip: '5261040828', sellerName: 'Orlen', categoryId: 'inne' },
    ])
    expect(ruleFor(rules, 'PL5261040828', 'ORLEN S.A.')).toBe('paliwo')
  })

  it('niezgodne ostatnie decyzje albo jedna decyzja = brak reguły', () => {
    const rules = buildSupplierRules([
      { sellerNip: '111', sellerName: 'Castorama', categoryId: 'budowa' },
      { sellerNip: '111', sellerName: 'Castorama', categoryId: 'biuro' },
      { sellerNip: null, sellerName: 'Sklep X', categoryId: 'biuro' },
    ])
    expect(ruleFor(rules, '111', 'Castorama')).toBeNull()
    expect(ruleFor(rules, null, 'Sklep X')).toBeNull()
  })

  it('trafność = propozycje bez poprawki', () => {
    const s = learningStats([
      { source: 'rule', outcome: 'proposed' },
      { source: 'ai', outcome: 'proposed' },
      { source: 'ai', outcome: 'proposed' },
      { source: 'ai', outcome: 'proposed' },
      { source: 'ai', outcome: 'corrected' },
      { source: 'rule', outcome: 'confirmed' },
      { source: null, outcome: 'manual' },
    ])
    expect(s).toMatchObject({ proposed: 4, proposedByRule: 1, corrected: 1, confirmed: 1, manual: 1, pctAccurate: 75 })
    expect(learningStats([]).pctAccurate).toBeNull()
  })
})
