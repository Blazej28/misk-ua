import { describe, expect, it } from 'vitest'
import { cleanLabel, isDestructiveLabel } from '@/lib/context-menu/collect'
import { hideFor, hidesFor, restoresFor } from '@/lib/context-menu/menu-items'

describe('prawy przycisk: ukrywanie pozycji lewego menu', () => {
  it('zakładka chowa się sama, ekran modułu – jako cały moduł', () => {
    expect(hideFor('/poczta?x=1')?.body(true)).toEqual({ tabs: { '/poczta': true } })
    expect(hideFor('/invoices/warehouse')?.body(true)).toEqual({ hidden: { warehouse: true } })
    expect(hideFor('/invoices/warehouse')?.body(false)).toEqual({ hidden: { warehouse: false } })
  })

  it('rdzenia programu nie da się ukryć', () => {
    for (const h of ['/invoices?tab=purchases', '/invoices/bank', '/documents', '/client'])
      expect(hideFor(h), h).toBeNull()
  })

  it('kilka ekranów jednego modułu to jedna pozycja', () => {
    expect(hidesFor(['/invoices/warehouse', '/invoices/warehouse?tab=2', '/invoices'])).toHaveLength(1)
  })

  it('„Pokaż ukryte” ma tylko istniejące zakładki i moduły', () => {
    expect(restoresFor(['/poczta', '/nie-ma'], ['warehouse']).map(x => x.key)).toEqual(['/poczta', 'warehouse'])
    expect(restoresFor()).toEqual([])
  })
})

describe('prawy przycisk: nazwy z przycisków', () => {
  it('skraca i porządkuje tekst', () => {
    expect(cleanLabel('  Oznacz\n jako   zapłaconą ')).toBe('Oznacz jako zapłaconą')
    expect(cleanLabel('a'.repeat(80))).toHaveLength(60)
    expect(cleanLabel(null)).toBe('')
  })

  it('usuwanie trafia na koniec na czerwono', () => {
    expect(isDestructiveLabel('Usuń z listy')).toBe(true)
    expect(isDestructiveLabel('Anuluj fakturę')).toBe(true)
    expect(isDestructiveLabel('Usunięte dokumenty')).toBe(false)
    expect(isDestructiveLabel('Zapłacono')).toBe(false)
  })
})
