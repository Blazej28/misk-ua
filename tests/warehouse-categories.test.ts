import { describe, expect, it } from 'vitest'
import { itWarehouseCategory, isItBusiness } from '@/lib/warehouse/classify-it'
import { categoryOrder, mergeCategoryLists, cleanCategoryName } from '@/lib/warehouse/categories-core'

describe('kategorie magazynu IT', () => {
  it('rozpoznaje firmę IT po PKD', () => {
    expect(isItBusiness('62.10.B')).toBe(true)
    expect(isItBusiness('47.11.Z')).toBe(false)
  })
  it.each([
    ['Laptop Dell Latitude 5440', 'Sprzęt komputerowy'],
    ['Monitor LG 27"', 'Sprzęt komputerowy'],
    ['Mysz Logitech MX Master', 'Akcesoria i peryferia'],
    ['Kabel HDMI 2m', 'Akcesoria i peryferia'],
    ['Licencja Microsoft 365 Business', 'Licencje i oprogramowanie'],
    ['Zakup punktów w serwisie SMSAPI', 'Licencje i oprogramowanie'],
    ['Usługi programistyczne', 'Usługi (nie towar)'],
    ['Akt notarialny - taksa notarialna', 'Usługi (nie towar)'],
    ['Czynsz najmu lokalu', 'Usługi (nie towar)'],
    ['Nakręcenie i montaż 2 rolek reklamowych', 'Marketing i reklama'],
    ['Publikacja artykułu na portalach 24zaglebie.pl', 'Marketing i reklama'],
    ['Pakiet 230 punktów w BiznesOferty.pl', 'Marketing i reklama'],
    ['Koperta c-5 hk biała', 'Materiały biurowe'],
    ['Pho Bo (Wolowina) (DUZA)', 'Catering i reprezentacja'],
    ['Krzesło biurowe', 'Wyposażenie biura'],
    ['Coś zupełnie innego', 'Inne'],
  ])('%s → %s', (name, cat) => {
    expect(itWarehouseCategory(name)).toBe(cat)
  })
})

describe('lista kategorii', () => {
  it('zachowuje kolejność listy i dopisuje użyte spoza niej', () => {
    expect(mergeCategoryLists(['B', 'A'], ['A', 'Z', 'C'])).toEqual(['B', 'A', 'C', 'Z'])
  })
  it('sortuje wg kolejności listy', () => {
    expect(['Z', 'A', 'B'].sort(categoryOrder(['B', 'A']))).toEqual(['B', 'A', 'Z'])
  })
  it('czyści nazwę', () => {
    expect(cleanCategoryName('  Sprzęt   IT ')).toBe('Sprzęt IT')
    expect(cleanCategoryName(5)).toBe('')
  })
})
